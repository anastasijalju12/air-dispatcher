import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type App } from './app';
import { checkNickname } from './moderation';
import { listLanAddresses } from './network';
import { runBots } from './bots';
import { EventStore } from './store';
import { AdminLockout, DEFAULT_LOCKOUT, DEFAULT_SCORE_LIMIT, pinMatches, ScoreLimiter } from './limits';
import { API_VERSION, type AdminState, type PublicConfig, type ScoreRequest, type ScoreResponse, type ScreenData } from '../shared/contract';
import { generateRound, sanitizeGameSettings, type Move } from '../shared/rules';
import { playGreedy } from '../shared/bot';

const PIN = '2031';
let dataDir: string;
let app: App;
let base: string;

async function start(): Promise<void> {
  app = createApp({ dataDir, staticDir: path.join(dataDir, 'no-web'), adminPin: PIN, publicUrl: 'http://127.0.0.1:1' });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
}

async function stop(): Promise<void> {
  await new Promise<void>((resolve) => app.server.close(() => resolve()));
}

async function config(): Promise<PublicConfig> {
  return (await (await fetch(`${base}/api/config`)).json()) as PublicConfig;
}

async function post<T>(url: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T }> {
  const res = await fetch(`${base}${url}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, data: (await res.json()) as T };
}

let roundCounter = 0;
async function makeRequest(nickname: string, mutate?: (moves: Move[]) => Move[]): Promise<ScoreRequest> {
  const cfg = await config();
  const settings = sanitizeGameSettings(cfg);
  const seed = 1000 + roundCounter++;
  const { moves, state } = playGreedy(generateRound(seed, settings), { seed });
  return {
    apiVersion: API_VERSION,
    roundId: `test-round-${seed}-${Date.now()}`,
    nickname,
    seed,
    settings,
    dailyChallenge: cfg.dailyChallenge,
    moves: mutate ? mutate(moves) : moves,
    clientSolved: state.summary().solved,
    clientTimeMs: state.summary().timeMs,
  };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'air-dispatcher-'));
  await start();
});

after(async () => {
  await stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('config has defaults and the API version', async () => {
  const cfg = await config();
  assert.equal(cfg.apiVersion, API_VERSION);
  assert.equal(cfg.fuseMs, 20000);
  assert.equal(cfg.maliciousPercent, 18);
});

test('a greedy bot round is accepted and the server computes the score', async () => {
  const req = await makeRequest('Ana');
  const { status, data } = await post<ScoreResponse>('/api/score', { ...req, clientSolved: 999, clientTimeMs: 1 });
  assert.equal(status, 200);
  assert.ok(data.ok);
  if (data.ok) {
    assert.ok(data.solved > 5 && data.solved < 999, 'server must not trust clientSolved');
    assert.ok(data.timeMs > 1000, 'server must not trust clientTimeMs');
    assert.ok(data.durationMs >= data.timeMs);
    assert.equal(data.rank, 1);
    assert.equal(data.personalBest, true);
  }
});

test('a move after the explosion is rejected', async () => {
  const req = await makeRequest('Late', (m) => [...m, { ...m[m.length - 1], k: m[m.length - 1].k + 5, t: 14 * 60 * 1000 }]);
  const { status, data } = await post<ScoreResponse>('/api/score', req);
  assert.equal(status, 422);
  assert.equal(data.ok, false);
  if (!data.ok) assert.match(data.error, /over/);
});

test('leaderboard ranks by bugs solved, then by the earlier last solve', async () => {
  // The same seed played to the end and stopped early: the full run solves more.
  const cfg = await config();
  const settings = sanitizeGameSettings(cfg);
  const seed = 4242;
  const round = generateRound(seed, settings);
  const make = (nickname: string, stopAtMs?: number): ScoreRequest => {
    const { moves, state } = playGreedy(round, { seed, stopAtMs });
    return {
      apiVersion: API_VERSION, roundId: `rank-${nickname}-${Date.now()}`, nickname, seed, settings, dailyChallenge: false,
      moves, clientSolved: state.summary().solved, clientTimeMs: state.summary().timeMs,
    };
  };
  const short = await post<ScoreResponse>('/api/score', make('Shorty', 25_000));
  const long = await post<ScoreResponse>('/api/score', make('Longrun'));
  assert.ok(short.data.ok && long.data.ok);
  if (short.data.ok && long.data.ok) assert.ok(long.data.solved > short.data.solved);
  const screen = (await (await fetch(`${base}/api/screen`)).json()) as ScreenData;
  const names = screen.leaderboard.map((e) => e.nickname);
  assert.ok(names.indexOf('Longrun') < names.indexOf('Shorty'));
});

test('shifted move times (cheating) are rejected', async () => {
  const req = await makeRequest('Cheater', (m) => m.map((x) => ({ ...x, t: Math.max(0, x.t - 1500) })));
  const { data } = await post<ScoreResponse>('/api/score', req);
  assert.equal(data.ok, false);
});

test('the same result sent twice is counted once', async () => {
  const req = await makeRequest('Twice');
  const before = (await (await fetch(`${base}/api/screen`)).json()) as ScreenData;
  const a = await post<ScoreResponse>('/api/score', req);
  const b = await post<ScoreResponse>('/api/score', req);
  assert.ok(a.data.ok && b.data.ok);
  if (b.data.ok) assert.equal(b.data.duplicate, true);
  const afterData = (await (await fetch(`${base}/api/screen`)).json()) as ScreenData;
  assert.equal(afterData.stats.rounds, before.stats.rounds + 1);
});

test('old API version and changed settings are rejected with clear messages', async () => {
  const req = await makeRequest('Oldie');
  const old = await post<ScoreResponse>('/api/score', { ...req, apiVersion: API_VERSION - 1 });
  assert.equal(old.status, 409);
  if (!old.data.ok) assert.equal(old.data.code, 'old-version');
  const changed = await post<ScoreResponse>('/api/score', { ...req, settings: { ...req.settings, fuseMs: req.settings.fuseMs + 1000 } });
  assert.equal(changed.status, 409);
  if (!changed.data.ok) assert.equal(changed.data.code, 'settings-changed');
});

test('bad nicknames are rejected', async () => {
  assert.equal(checkNickname('a').ok, false);
  assert.equal(checkNickname('x'.repeat(17)).ok, false);
  assert.equal(checkNickname('fuck3r').ok, false);
  assert.equal(checkNickname('Kurac').ok, false);
  assert.equal(checkNickname('Ana').ok, true);
  assert.equal(checkNickname('Đorđe 99').ok, true);
  const req = await makeRequest('sh1t');
  const { status } = await post<ScoreResponse>('/api/score', req);
  assert.equal(status, 422);
});

test('leaderboard keeps the best result per nickname, ignoring case', async () => {
  await post('/api/score', await makeRequest('Marko'));
  await post('/api/score', await makeRequest('MARKO'));
  await post('/api/score', await makeRequest('marko'));
  const screen = (await (await fetch(`${base}/api/screen`)).json()) as ScreenData;
  assert.equal(screen.leaderboard.filter((e) => e.nickname.toLowerCase() === 'marko').length, 1);
});

test('admin needs the PIN; settings, remove and new day work', async () => {
  const denied = await post('/api/admin', { cmd: 'state' }, { 'x-admin-pin': '0000' });
  assert.equal(denied.status, 401);
  const h = { 'x-admin-pin': PIN };
  const st = await post<AdminState>('/api/admin', { cmd: 'state' }, h);
  assert.equal(st.status, 200);
  const victim = st.data.scores[0];
  const removed = await post<AdminState>('/api/admin', { cmd: 'remove', roundId: victim.roundId }, h);
  assert.ok(!removed.data.scores.some((s) => s.roundId === victim.roundId));
  const set = await post<AdminState>('/api/admin', { cmd: 'settings', settings: { fuseMs: 15000, solveSpreadPercent: 180, prize: 'Mug', dailyChallenge: true } }, h);
  assert.equal(set.data.settings.fuseMs, 15000);
  assert.equal(set.data.settings.solveSpreadPercent, 180);
  assert.equal((await config()).solveSpreadPercent, 180, 'phones get the new spread');
  assert.equal(set.data.settings.prize, 'Mug');
  assert.ok(set.data.settings.dailySeed !== null);
  const cfg = await config();
  assert.equal(cfg.dailyChallenge, true);
  assert.equal(cfg.dailySeed, set.data.settings.dailySeed);
  // Daily challenge: a different seed is not accepted.
  const req = await makeRequest('Daily');
  const wrongSeed = await post<ScoreResponse>('/api/score', req);
  assert.equal(wrongSeed.status, 409);
  const s = await post<AdminState>('/api/admin', { cmd: 'settings', settings: { fuseMs: 20000, solveSpreadPercent: 100, dailyChallenge: false } }, h);
  assert.equal(s.data.settings.dailyChallenge, false);
});

test('assigning a malicious task is replayed on the server (blocked agent move is rejected)', async () => {
  const cfg = await config();
  const settings = sanitizeGameSettings(cfg);
  let seed = 1;
  let round = generateRound(seed, settings);
  // A malicious task that shows up before the first bug's fuse runs out.
  const early = (r: typeof round) => r.tasks.find((t) => t.kind === 'malicious' && t.spawnAt < settings.fuseMs - 2000);
  while (!early(round)) round = generateRound(++seed, settings);
  const bad = early(round)!;
  const bug = round.tasks.find((t) => t.kind === 'bug' && t.spawnAt <= bad.spawnAt + 1000)!;
  const t = Math.max(bad.spawnAt, bug.spawnAt) + 10;
  const req: ScoreRequest = {
    apiVersion: API_VERSION, roundId: `mal-${Date.now()}`, nickname: 'Trapped', seed, settings,
    dailyChallenge: false, moves: [{ a: 0, k: bad.id, t }, { a: 0, k: bug.id, t: t + 100 }], clientSolved: 0, clientTimeMs: 0,
  };
  const { data } = await post<ScoreResponse>('/api/score', req);
  assert.equal(data.ok, false);
  if (!data.ok) assert.match(data.error, /blocked/);
});

test('results from the old fixed-round game in the log are kept but not shown', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'air-dispatcher-old-'));
  try {
    const oldEntry = { roundId: 'old-round-1', nickname: 'Oldtimer', timeMs: 40000, team: [{ id: 'claude', cls: 'heavy' }], at: 1, maliciousTrapped: 0, maliciousIgnored: 1 };
    fs.writeFileSync(path.join(dir, 'events.jsonl'), JSON.stringify({ type: 'score', at: 1, entry: oldEntry }) + '\n');
    const store = new EventStore(dir);
    assert.equal(store.scores.size, 1, 'the old result is still in the log');
    assert.equal(store.leaderboard().length, 0);
    assert.equal(store.stats().rounds, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('leaderboard survives a server restart', async () => {
  const before = (await (await fetch(`${base}/api/screen`)).json()) as ScreenData;
  assert.ok(before.leaderboard.length > 0);
  await stop();
  await start();
  const afterData = (await (await fetch(`${base}/api/screen`)).json()) as ScreenData;
  assert.deepEqual(afterData.leaderboard, before.leaderboard);
  assert.deepEqual(afterData.stats, before.stats);
});

test('new day archives the log and empties the leaderboard', async () => {
  const res = await post<AdminState>('/api/admin', { cmd: 'newDay' }, { 'x-admin-pin': PIN });
  assert.equal(res.data.scores.length, 0);
  assert.ok(fs.readdirSync(path.join(dataDir, 'archive')).length >= 1);
  assert.equal(res.data.settings.fuseMs, 20000, 'settings survive a new day');
});

test('50 concurrent bots: honest accepted, every 5th (cheater) rejected', async () => {
  const r = await runBots(50, base);
  assert.equal(r.honestAccepted, 40);
  assert.equal(r.cheatersRejected, 10);
  assert.equal(r.cheatersAccepted, 0);
  assert.deepEqual(r.errors, []);
});

test('LAN address picker skips virtual adapters', () => {
  const mk = (address: string, internal = false) => ({ address, netmask: '255.255.255.0', family: 'IPv4' as const, mac: '00:00:00:00:00:00', internal, cidr: null });
  const list = listLanAddresses({
    'vEthernet (WSL)': [mk('172.22.0.1')],
    'vEthernet (Default Switch)': [mk('172.30.0.1')],
    'Docker': [mk('172.17.0.1')],
    'VirtualBox Host-Only Network': [mk('192.168.56.1')],
    'Loopback Pseudo-Interface 1': [mk('127.0.0.1', true)],
    'Wi-Fi': [mk('192.168.1.23')],
  });
  assert.equal(list[0].address, '192.168.1.23');
  assert.equal(list.length, 1);
});

test('LAN address picker prefers Wi-Fi over a VirtualBox host-only adapter renamed to "Ethernet"', () => {
  const mk = (address: string) => ({ address, netmask: '255.255.255.0', family: 'IPv4' as const, mac: '00:00:00:00:00:00', internal: false, cidr: null });
  const list = listLanAddresses({
    Ethernet: [mk('192.168.56.1')],
    'Wi-Fi': [mk('192.168.15.116')],
  });
  assert.equal(list[0].address, '192.168.15.116');
});

// --- Abuse protection -------------------------------------------------------------

test('admin lockout: 5 wrong PINs lock the IP, even the right PIN is refused until it expires', () => {
  let now = 1_000_000;
  const lock = new AdminLockout(DEFAULT_LOCKOUT, () => now);
  for (let i = 0; i < 4; i++) assert.equal(lock.fail('10.0.0.5').locked, false);
  const fifth = lock.fail('10.0.0.5');
  assert.equal(fifth.locked, true);
  assert.equal(lock.check('10.0.0.5').locked, true);
  assert.equal(lock.check('10.0.0.6').locked, false, 'other devices are not affected');
  now += DEFAULT_LOCKOUT.lockMs;
  assert.equal(lock.check('10.0.0.5').locked, false, 'lock expires');
});

test('admin lockout: many wrong PINs from changing IPs lock everyone (global cap)', () => {
  const lock = new AdminLockout(DEFAULT_LOCKOUT, () => 5_000_000);
  for (let i = 0; i < DEFAULT_LOCKOUT.globalMaxFailures; i++) lock.fail(`10.0.1.${i}`);
  assert.equal(lock.check('10.0.9.9').locked, true);
});

test('score limiter: burst of 3, then one more every 20 s', () => {
  let now = 0;
  const lim = new ScoreLimiter(DEFAULT_SCORE_LIMIT, () => now);
  assert.equal(lim.take('a'), 0);
  assert.equal(lim.take('a'), 0);
  assert.equal(lim.take('a'), 0);
  assert.ok(lim.take('a') > 0);
  assert.equal(lim.take('b'), 0, 'other devices have their own limit');
  now += DEFAULT_SCORE_LIMIT.refillMs;
  assert.equal(lim.take('a'), 0);
  assert.ok(lim.take('a') > 0);
});

test('PIN comparison is exact', () => {
  assert.equal(pinMatches('2031', '2031'), true);
  assert.equal(pinMatches('2030', '2031'), false);
  assert.equal(pinMatches('20311', '2031'), false);
  assert.equal(pinMatches(undefined, '2031'), false);
});

test('over HTTP: wrong PINs lock the admin and extra results are rate limited (untrusted client)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'air-dispatcher-limits-'));
  const strict = createApp({ dataDir: dir, staticDir: dir, adminPin: '482913', publicUrl: 'http://127.0.0.1:1', trustLoopback: false });
  await new Promise<void>((resolve) => strict.server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(strict.server.address() as AddressInfo).port}`;
  const send = async (path_: string, body: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${url}${path_}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: res.status, data: (await res.json()) as ScoreResponse };
  };
  try {
    const first = await send('/api/admin', { cmd: 'state' }, { 'x-admin-pin': '000000' });
    assert.equal(first.status, 401);
    if (!first.data.ok) assert.match(first.data.error, /4 attempts left/);
    for (let i = 0; i < 4; i++) await send('/api/admin', { cmd: 'state' }, { 'x-admin-pin': '000000' });
    const locked = await send('/api/admin', { cmd: 'state' }, { 'x-admin-pin': '482913' });
    assert.equal(locked.status, 429, 'right PIN is refused while locked');
    if (!locked.data.ok) assert.equal(locked.data.code, 'rate-limited');

    const cfg = (await (await fetch(`${url}/api/config`)).json()) as PublicConfig;
    const settings = sanitizeGameSettings(cfg);
    const make = (seed: number): ScoreRequest => ({
      apiVersion: API_VERSION, roundId: `limit-${seed}-${Date.now()}`, nickname: 'Spammer', seed, settings,
      dailyChallenge: false, moves: playGreedy(generateRound(seed, settings), { seed }).moves, clientSolved: 0, clientTimeMs: 0,
    });
    const reqs = [1, 2, 3, 4].map(make);
    for (const r of reqs.slice(0, 3)) assert.equal((await send('/api/score', r)).status, 200);
    const fourth = await send('/api/score', reqs[3]);
    assert.equal(fourth.status, 429);
    if (!fourth.data.ok) assert.equal(fourth.data.code, 'rate-limited');
    const again = await send('/api/score', reqs[0]);
    assert.equal(again.status, 200, 'resending an accepted round is never rate limited');
    if (again.data.ok) assert.equal(again.data.duplicate, true);
  } finally {
    await new Promise<void>((resolve) => strict.server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
