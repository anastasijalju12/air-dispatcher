/**
 * Simple greedy automatic player. Used by tests, by the load-test bots and for
 * balancing numbers. It never touches malicious tasks.
 */
import { createRng, estimateMs, MAX_ROUND_MS, RoundState, type Move, type Round } from './rules';

export interface BotOptions {
  /** Minimum delay between a task appearing and the bot reacting to it (ms). */
  reactionMs?: number;
  /** Extra random reaction delay, 0..jitterMs (ms). */
  jitterMs?: number;
  /** Simulation step (ms). */
  stepMs?: number;
  /** Seed for the reaction jitter. */
  seed?: number;
  /** Stop making moves after this time (ms), e.g. to submit a round early. */
  stopAtMs?: number;
}

export interface BotResult {
  moves: Move[];
  state: RoundState;
}

/**
 * Plays greedily until a bug explodes: the most urgent waiting bug that a free agent
 * can still solve in time goes to the fastest such agent.
 */
export function playGreedy(round: Round, options: BotOptions = {}): BotResult {
  const reactionMs = options.reactionMs ?? 300;
  const jitterMs = options.jitterMs ?? 300;
  const stepMs = options.stepMs ?? 100;
  const stopAt = Math.min(options.stopAtMs ?? MAX_ROUND_MS, MAX_ROUND_MS);
  const rng = createRng(options.seed ?? 1);
  const state = new RoundState(round);
  // Per-task moment the bot "notices" it.
  const noticeAt = round.tasks.map((task) => task.spawnAt + reactionMs + Math.floor(rng() * jitterMs));

  for (let t = 0; t < stopAt && !state.isOver(t); t += stepMs) {
    for (;;) {
      const free = state.freeAgents(t);
      if (!free.length) break;
      let best: { a: number; k: number; cost: number; deadline: number } | null = null;
      for (const task of round.tasks) {
        if (task.spawnAt > t) break;
        if (task.kind !== 'bug' || t < noticeAt[task.id] || state.taskStatus(task.id, t) !== 'waiting') continue;
        for (const a of free) {
          const cost = estimateMs(round.team[a], task, round.settings);
          if (t + cost > task.expiresAt) continue;
          if (!best || task.expiresAt < best.deadline || (task.expiresAt === best.deadline && cost < best.cost)) {
            best = { a, k: task.id, cost, deadline: task.expiresAt };
          }
        }
      }
      if (!best) break;
      const res = state.apply({ a: best.a, k: best.k, t });
      if (!res.ok) break;
    }
  }
  return { moves: state.moves.slice(), state };
}
