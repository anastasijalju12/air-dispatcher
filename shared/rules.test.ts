import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_IDS,
  BLOCK_MS,
  CLASS_IDS,
  CLASSES,
  DEFAULT_GAME_SETTINGS,
  generateRound,
  generateTeam,
  RoundState,
  solveMs,
  verifyRound,
  walkMs,
  type Round,
} from './rules';
import { playGreedy } from './bot';

const S = DEFAULT_GAME_SETTINGS;

/** Finds a seed whose round satisfies a predicate. */
function findRound(pred: (r: Round) => boolean): Round {
  for (let seed = 1; seed < 5000; seed++) {
    const r = generateRound(seed, S);
    if (pred(r)) return r;
  }
  throw new Error('no matching seed');
}

test('formula example: walk 5, solve 2, distance 15, complexity 8 -> 3 s and 4 s', () => {
  assert.equal(walkMs(15, 5), 3000);
  assert.equal(solveMs(8, 2), 4000);
  assert.equal(walkMs(15, CLASSES.light.walk), 3000);
  assert.equal(solveMs(8, CLASSES.light.solve), 4000);
});

test('the same seed gives the same round', () => {
  for (const seed of [0, 1, 42, 123456789, 0xffffffff]) {
    assert.deepEqual(generateRound(seed, S), generateRound(seed, S));
  }
  assert.notDeepEqual(generateRound(1, S).tasks, generateRound(2, S).tasks);
});

test('team always has three different agents and all three classes', () => {
  for (let seed = 0; seed < 2000; seed++) {
    const team = generateTeam(seed);
    assert.equal(team.length, 3);
    assert.equal(new Set(team.map((m) => m.id)).size, 3);
    assert.deepEqual(team.map((m) => m.cls).sort(), [...CLASS_IDS].sort());
    for (const m of team) assert.ok(AGENT_IDS.includes(m.id));
  }
});

test('round has the configured counts, valid ranges and no overlapping cells', () => {
  for (let seed = 0; seed < 300; seed++) {
    const settings = { problemCount: 6 + (seed % 15), spawnIntervalMs: 3000, maliciousCount: seed % 6 };
    const r = generateRound(seed, settings);
    assert.equal(r.tasks.filter((t) => t.kind === 'bug').length, settings.problemCount);
    assert.equal(r.tasks.filter((t) => t.kind === 'malicious').length, settings.maliciousCount);
    const cells = new Set(r.tasks.map((t) => `${t.col},${t.row}`));
    assert.equal(cells.size, r.tasks.length, 'tasks must not share a cell');
    for (const t of r.tasks) {
      assert.ok(t.distance >= 3 && t.distance <= 20);
      assert.ok(t.complexity >= 1 && t.complexity <= 10);
    }
    for (let i = 1; i < r.tasks.length; i++) assert.ok(r.tasks[i].spawnAt >= r.tasks[i - 1].spawnAt);
  }
});

test('agent phases (walking, solving, returning, idle) follow the times', () => {
  const r = findRound((r) => r.tasks[0].kind === 'bug');
  const s = new RoundState(r);
  const task = r.tasks[0];
  const a = 0;
  const cls = CLASSES[r.team[a].cls];
  const t0 = task.spawnAt + 100;
  const res = s.apply({ a, k: task.id, t: t0 });
  assert.ok(res.ok);
  const walk = walkMs(task.distance, cls.walk);
  const solve = solveMs(task.complexity, cls.solve);
  assert.equal(s.agentPhase(a, t0 - 1).kind, 'idle');
  assert.equal(s.agentPhase(a, t0).kind, 'walking');
  assert.equal(s.agentPhase(a, t0 + walk - 1).kind, 'walking');
  assert.equal(s.agentPhase(a, t0 + walk).kind, 'solving');
  assert.equal(s.agentPhase(a, t0 + walk + solve - 1).kind, 'solving');
  assert.equal(s.agentPhase(a, t0 + walk + solve).kind, 'returning');
  assert.equal(s.agentPhase(a, t0 + 2 * walk + solve - 1).kind, 'returning');
  assert.equal(s.agentPhase(a, t0 + 2 * walk + solve).kind, 'idle');
  assert.equal(s.taskStatus(task.id, t0 + walk + solve), 'solved');
  assert.equal(s.isAgentFree(a, t0 + 2 * walk + solve - 1), false);
  assert.equal(s.isAgentFree(a, t0 + 2 * walk + solve), true);
});

test('greedy bot round is accepted and the time equals the last solve', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const r = generateRound(seed, S);
    const { moves, state } = playGreedy(r, { seed });
    const v = verifyRound(seed, S, moves);
    assert.ok(v.ok, v.ok ? '' : v.error);
    assert.equal(v.summary.timeMs, state.summary().timeMs);
    assert.equal(v.summary.maliciousTrapped, 0);
  }
});

test('a round with an unsolved problem is rejected', () => {
  const r = generateRound(7, S);
  const { moves } = playGreedy(r);
  const v = verifyRound(7, S, moves.slice(0, -1));
  assert.equal(v.ok, false);
  if (!v.ok) assert.match(v.error, /not finished/);
});

test('a move with a busy agent is rejected', () => {
  const r = findRound((r) => r.tasks[0].kind === 'bug' && r.tasks[1].kind === 'bug');
  const t = r.tasks[1].spawnAt;
  const v = verifyRound(r.seed, S, [
    { a: 0, k: 0, t },
    { a: 0, k: 1, t: t + 10 },
  ]);
  assert.equal(v.ok, false);
  if (!v.ok) assert.match(v.error, /busy/);
});

test('moves on a task that has not appeared yet or is already taken are rejected', () => {
  const r = findRound((r) => r.tasks[0].kind === 'bug');
  const early = verifyRound(r.seed, S, [{ a: 0, k: 0, t: r.tasks[0].spawnAt - 1 }]);
  assert.equal(early.ok, false);
  const s = new RoundState(r);
  assert.ok(s.apply({ a: 0, k: 0, t: r.tasks[0].spawnAt }).ok);
  const again = s.apply({ a: 1, k: 0, t: r.tasks[0].spawnAt + 5 });
  assert.equal(again.ok, false);
  if (!again.ok) assert.equal(again.error.code, 'taken');
});

test('assigning a malicious task blocks the agent; a move during the block is rejected', () => {
  const r = findRound((r) => r.tasks.some((t) => t.kind === 'malicious'));
  const bad = r.tasks.find((t) => t.kind === 'malicious')!;
  const nextBug = r.tasks.find((t) => t.kind === 'bug' && t.spawnAt >= bad.spawnAt) ?? r.tasks.find((t) => t.kind === 'bug')!;
  const s = new RoundState(r);
  const t = bad.spawnAt + 50;
  assert.ok(s.apply({ a: 2, k: bad.id, t }).ok);
  assert.equal(s.agentPhase(2, t + 1).kind, 'blocked');
  assert.equal(s.taskStatus(bad.id, t + 1), 'trapped');
  const tryAt = Math.max(t + BLOCK_MS - 1, nextBug.spawnAt);
  if (tryAt < t + BLOCK_MS) {
    const res = s.apply({ a: 2, k: nextBug.id, t: tryAt });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.error.code, 'agent-blocked');
  }
  assert.equal(s.isAgentFree(2, t + BLOCK_MS), true);
  assert.equal(s.agentPhase(2, t + BLOCK_MS).kind, 'idle');
  // Through verifyRound as well.
  const v = verifyRound(r.seed, S, [{ a: 2, k: bad.id, t }, { a: 2, k: bad.id, t: t + 1 }]);
  assert.equal(v.ok, false);
});

test('an ignored malicious task expires without penalty and does not count as a problem', () => {
  const r = findRound((r) => r.tasks.some((t) => t.kind === 'malicious'));
  const bad = r.tasks.find((t) => t.kind === 'malicious')!;
  const s = new RoundState(r);
  assert.equal(s.taskStatus(bad.id, bad.spawnAt), 'waiting');
  assert.equal(s.taskStatus(bad.id, bad.expiresAt!), 'expired');
  const late = s.apply({ a: 0, k: bad.id, t: bad.expiresAt! });
  assert.equal(late.ok, false);
  const { moves } = playGreedy(r);
  const v = verifyRound(r.seed, S, moves);
  assert.ok(v.ok);
  if (v.ok) assert.equal(v.summary.solvedBy.reduce((a, b) => a + b, 0), r.bugCount);
});

test('balance: greedy bot finishes the default round in a booth-friendly time', () => {
  const times: number[] = [];
  for (let seed = 1; seed <= 200; seed++) {
    const r = generateRound(seed, S);
    times.push(playGreedy(r, { seed }).state.summary().timeMs);
  }
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  assert.ok(avg > 30_000 && avg < 120_000, `average bot time ${avg} ms`);
});
