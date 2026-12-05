/**
 * Simple greedy automatic player. Used by tests, by the load-test bots and for
 * balancing numbers. It never touches malicious tasks.
 */
import { createRng, estimateMs, RoundState, type Move, type Round } from './rules';

export interface BotOptions {
  /** Minimum delay between a task appearing and the bot reacting to it (ms). */
  reactionMs?: number;
  /** Extra random reaction delay, 0..jitterMs (ms). */
  jitterMs?: number;
  /** Simulation step (ms). */
  stepMs?: number;
  /** Seed for the reaction jitter. */
  seed?: number;
}

export interface BotResult {
  moves: Move[];
  state: RoundState;
}

/** Plays a whole round greedily: always the (free agent, waiting bug) pair with the smallest walk + solve time. */
export function playGreedy(round: Round, options: BotOptions = {}): BotResult {
  const reactionMs = options.reactionMs ?? 300;
  const jitterMs = options.jitterMs ?? 300;
  const stepMs = options.stepMs ?? 100;
  const rng = createRng(options.seed ?? 1);
  const state = new RoundState(round);
  // Per-task moment the bot "notices" it.
  const noticeAt = round.tasks.map((task) => task.spawnAt + reactionMs + Math.floor(rng() * jitterMs));

  for (let t = 0; t <= 10 * 60 * 1000 && !state.allBugsAssigned(); t += stepMs) {
    for (;;) {
      let best: { a: number; k: number; cost: number } | null = null;
      for (const a of state.freeAgents(t)) {
        for (const task of round.tasks) {
          if (task.kind !== 'bug' || t < noticeAt[task.id] || state.taskStatus(task.id, t) !== 'waiting') continue;
          const cost = estimateMs(round.team[a], task);
          if (!best || cost < best.cost) best = { a, k: task.id, cost };
        }
      }
      if (!best) break;
      const res = state.apply({ a: best.a, k: best.k, t });
      if (!res.ok) break;
    }
  }
  return { moves: state.moves.slice(), state };
}
