import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_IDS,
  AGENTS,
  BLOCK_MS,
  bugIntervalMs,
  compareScores,
  DEFAULT_GAME_SETTINGS,
  estimateMs,
  generateRound,
  generateTeam,
  MAX_ROUND_MS,
  pickQuality,
  reviewRound,
  RoundState,
  solveMs,
  solveSpeed,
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
  assert.equal(walkMs(16, AGENTS.junie.walk), 2000);
  assert.equal(solveMs(8, AGENTS.claude.solve), 1000);
});

test('the same seed gives the same round', () => {
  for (const seed of [0, 1, 42, 123456789, 0xffffffff]) {
    assert.deepEqual(generateRound(seed, S), generateRound(seed, S));
  }
  assert.notDeepEqual(generateRound(1, S).tasks, generateRound(2, S).tasks);
});


test('team always has three different agents', () => {
  for (let seed = 0; seed < 2000; seed++) {
    const team = generateTeam(seed);
    assert.equal(team.length, 3);
    assert.equal(new Set(team.map((m) => m.id)).size, 3);
    for (const m of team) assert.ok(AGENT_IDS.includes(m.id));
  }
});

test('agents differ clearly: from a fast walker to a fast solver', () => {
  const walks = AGENT_IDS.map((id) => AGENTS[id].walk);
  const solves = AGENT_IDS.map((id) => AGENTS[id].solve);
  assert.ok(Math.max(...walks) / Math.min(...walks) >= 4);
  assert.ok(Math.max(...solves) / Math.min(...solves) >= 4);
});

test('endless round: tasks until the time cap, gaps shrink to the minimum, valid ranges, no overlapping cells', () => {
  for (let seed = 0; seed < 40; seed++) {
    const r = generateRound(seed, S);
    const last = r.tasks.at(-1)!;
    assert.ok(last.spawnAt < MAX_ROUND_MS && last.spawnAt > MAX_ROUND_MS - 10_000, 'tasks go on until the cap');
    for (let i = 1; i < r.tasks.length; i++) assert.ok(r.tasks[i].spawnAt >= r.tasks[i - 1].spawnAt);
    for (const t of r.tasks) {
      assert.ok(t.distance >= 3 && t.distance <= 20);
      assert.ok(t.complexity >= 1 && t.complexity <= 10);
      assert.equal(t.expiresAt, t.spawnAt + (t.kind === 'bug' ? S.fuseMs : 7000));
    }
    // Two tasks that can be on the field at the same time never share a cell.
    const lastInCell = new Map<string, number>();
    for (const t of r.tasks.slice(0, 200)) {
      const key = `${t.col},${t.row}`;
      const prev = lastInCell.get(key);
      if (prev !== undefined) assert.ok(r.tasks[prev].expiresAt <= t.spawnAt, `cell ${key} reused too early`);
      lastInCell.set(key, t.id);
    }
  }
  assert.equal(bugIntervalMs(S, 0), S.startIntervalMs);
  assert.ok(bugIntervalMs(S, 10) < S.startIntervalMs);
  assert.equal(bugIntervalMs(S, 500), S.minIntervalMs);
});

test('agent phases (walking, solving, returning, idle) follow the times', () => {
  const r = findRound((r) => r.tasks[0].kind === 'bug');
  const s = new RoundState(r);
  const task = r.tasks[0];
  const a = 0;
  const info = AGENTS[r.team[a].id];
  const t0 = task.spawnAt + 100;
  const res = s.apply({ a, k: task.id, t: t0 });
  assert.ok(res.ok);
  const walk = walkMs(task.distance, info.walk);
  const solve = solveMs(task.complexity, info.solve);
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

test('a bug that is not solved before its fuse runs out explodes and ends the round', () => {
  const r = generateRound(3, S);
  const s = new RoundState(r);
  const first = r.tasks.find((t) => t.kind === 'bug')!;
  assert.equal(s.endAt(), first.expiresAt);
  assert.equal(s.taskStatus(first.id, first.expiresAt - 1), 'waiting');
  assert.equal(s.taskStatus(first.id, first.expiresAt), 'exploded');
  assert.equal(s.isOver(first.expiresAt), true);
  const sum = s.summary();
  assert.equal(sum.solved, 0);
  assert.equal(sum.durationMs, first.expiresAt);
  assert.equal(sum.explodedTask, first.id);
  // No moves after the explosion.
  const later = r.tasks.find((t) => t.kind === 'bug' && t.spawnAt > first.expiresAt)!;
  const res = s.apply({ a: 0, k: later.id, t: later.spawnAt });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.error.code, 'game-over');
});

test('sending an agent that arrives too late does not save the bug', () => {
  const r = generateRound(5, S);
  const s = new RoundState(r);
  const bug = r.tasks.find((t) => t.kind === 'bug')!;
  const slowest = r.team.map((m, i) => ({ i, ms: estimateMs(m, bug, S) })).sort((x, y) => y.ms - x.ms)[0];
  const t = bug.expiresAt - slowest.ms + 1; // finishes 1 ms after the fuse
  assert.ok(s.apply({ a: slowest.i, k: bug.id, t }).ok);
  assert.equal(s.isSaved(bug.id), false);
  assert.equal(s.endAt(), bug.expiresAt);
  assert.equal(s.taskStatus(bug.id, bug.expiresAt), 'exploded');
});

test('greedy bot rounds verify on the server side with the same score', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const r = generateRound(seed, S);
    const { moves, state } = playGreedy(r, { seed });
    const v = verifyRound(seed, S, moves);
    assert.ok(v.ok, v.ok ? '' : v.error);
    assert.deepEqual(v.summary, state.summary());
    assert.equal(v.summary.maliciousTrapped, 0);
    assert.ok(v.summary.solved > 0);
    assert.ok(v.summary.timeMs <= v.summary.durationMs);
  }
});

test('a round sent early scores only what was solved before the next explosion', () => {
  const r = generateRound(9, S);
  const full = playGreedy(r, { seed: 9 }).state.summary();
  const early = playGreedy(r, { seed: 9, stopAtMs: 30_000 });
  const v = verifyRound(9, S, early.moves);
  assert.ok(v.ok);
  if (v.ok) {
    assert.ok(v.summary.solved < full.solved);
    assert.ok(v.summary.durationMs < full.durationMs);
  }
});

test('ranking: more bugs first, then the earlier last solve', () => {
  assert.ok(compareScores({ solved: 10, timeMs: 90_000 }, { solved: 9, timeMs: 40_000 }) < 0);
  assert.ok(compareScores({ solved: 10, timeMs: 50_000 }, { solved: 10, timeMs: 60_000 }) < 0);
  assert.equal(compareScores({ solved: 10, timeMs: 50_000 }, { solved: 10, timeMs: 50_000 }), 0);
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

/** A round where a malicious task shows up while the greedy bot is still alive. */
function roundWithEarlyMalicious(): { r: Round; bad: Round['tasks'][number] } {
  for (let seed = 1; seed < 5000; seed++) {
    const r = generateRound(seed, S);
    const bad = r.tasks.find((t) => t.kind === 'malicious');
    if (bad && bad.spawnAt < 30_000) return { r, bad };
  }
  throw new Error('no matching seed');
}

test('assigning a malicious task blocks the agent; a move during the block is rejected', () => {
  const { r, bad } = roundWithEarlyMalicious();
  const s = new RoundState(r);
  // Keep the round alive: play the bot's moves up to the malicious task.
  const { moves } = playGreedy(r, { seed: 1, stopAtMs: bad.spawnAt + 50 });
  for (const m of moves) assert.ok(s.apply(m).ok);
  const t = Math.max(bad.spawnAt + 50, moves.at(-1)?.t ?? 0);
  const a = s.freeAgents(t)[0];
  if (a === undefined) return; // all busy on this seed: covered by the server test
  assert.ok(s.apply({ a, k: bad.id, t }).ok);
  assert.equal(s.agentPhase(a, t + 1).kind, 'blocked');
  assert.equal(s.taskStatus(bad.id, t + 1), 'trapped');
  const res = s.check({ a, k: bad.id, t: t + 1 });
  assert.ok(res);
  assert.equal(s.isAgentFree(a, t + BLOCK_MS - 1), false);
  assert.equal(s.isAgentFree(a, t + BLOCK_MS), true);
});

test('an ignored malicious task expires without penalty and is counted as refused', () => {
  const { r, bad } = roundWithEarlyMalicious();
  const s = new RoundState(r);
  assert.equal(s.taskStatus(bad.id, bad.spawnAt), 'waiting');
  assert.equal(s.taskStatus(bad.id, bad.expiresAt), 'expired');
  const { moves, state } = playGreedy(r, { seed: 2 });
  const v = verifyRound(r.seed, S, moves);
  assert.ok(v.ok);
  if (v.ok && state.summary().durationMs >= bad.expiresAt) assert.ok(v.summary.maliciousIgnored >= 1);
});

test('balance: a good greedy player survives a booth-friendly time', () => {
  const durations: number[] = [];
  for (let seed = 1; seed <= 60; seed++) durations.push(playGreedy(generateRound(seed, S), { seed }).state.summary().durationMs);
  const avg = durations.reduce((a, b) => a + b, 0) / durations.length;
  assert.ok(avg > 60_000 && avg < 180_000, `average bot survival ${avg} ms`);
});

test('pick feedback: the fastest free agent is the best pick, a slower one reports the loss', () => {
  const round = findRound((r) => r.tasks[0].kind === 'bug');
  const state = new RoundState(round);
  const task = round.tasks[0];
  const t = task.spawnAt;
  const times = round.team.map((m) => estimateMs(m, task, S));
  const best = times.indexOf(Math.min(...times));
  const worst = times.indexOf(Math.max(...times));
  const qBest = pickQuality(state, best, task.id, t)!;
  assert.equal(qBest.isBest, true);
  assert.equal(qBest.lossMs, 0);
  assert.equal(qBest.options, 3);
  assert.equal(qBest.late, false);
  const qWorst = pickQuality(state, worst, task.id, t)!;
  if (times[worst] - times[best] > 250) {
    assert.equal(qWorst.isBest, false);
    assert.equal(qWorst.lossMs, times[worst] - times[best]);
  }
  const qLate = pickQuality(state, worst, task.id, task.expiresAt - times[worst] + 1)!;
  assert.equal(qLate.late, true);
});

test('round review counts best picks, trapped and refused malicious tasks', () => {
  const round = generateRound(7, S);
  const { moves, state: played } = playGreedy(round);
  const review = reviewRound(round, moves);
  assert.equal(review.trapped, 0);
  assert.equal(review.trappedLossMs, 0);
  assert.ok(review.bestPicks <= review.choices);
  assert.equal(review.refused, played.summary().maliciousIgnored);
  const { r, bad } = roundWithEarlyMalicious();
  const state = new RoundState(r);
  assert.ok(state.apply({ a: 0, k: bad.id, t: bad.spawnAt }).ok);
  const rv = reviewRound(r, state.moves);
  assert.equal(rv.trapped, 1);
  assert.equal(rv.trappedLossMs, BLOCK_MS);
});

test('solve spread: 100% keeps the speeds, more spreads them apart, 0% makes them equal', () => {
  for (const id of AGENT_IDS) assert.equal(solveSpeed(id, { solveSpreadPercent: 100 }), AGENTS[id].solve);
  const wide = { solveSpreadPercent: 200 };
  assert.ok(solveSpeed('claude', wide) > AGENTS.claude.solve);
  assert.ok(solveSpeed('junie', wide) < AGENTS.junie.solve);
  const flat = AGENT_IDS.map((id) => solveSpeed(id, { solveSpreadPercent: 0 }));
  assert.equal(new Set(flat).size, 1);
  // The setting changes solve times in the round, and the server replay agrees.
  const settings = { ...S, solveSpreadPercent: 250 };
  const r = generateRound(11, settings);
  const { moves, state } = playGreedy(r, { seed: 11 });
  const v = verifyRound(11, settings, moves);
  assert.ok(v.ok);
  if (v.ok) assert.deepEqual(v.summary, state.summary());
  const bug = r.tasks.find((t) => t.kind === 'bug')!;
  const claude = { id: 'claude' as const };
  assert.ok(estimateMs(claude, bug, settings) < estimateMs(claude, bug, S));
});
