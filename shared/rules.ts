/**
 * Air Dispatcher - game rules.
 *
 * This is the ONLY place where game rules live. The phone (web client) and the
 * server both import this module: the phone to run the game, the server to
 * replay and verify a submitted round. Never duplicate a rule elsewhere.
 *
 * The game is an endless run: bugs keep coming, faster and faster. Every bug has
 * a fuse and must be solved before it runs out, or it explodes and the round is
 * over. Score = bugs solved; on a tie, the earlier last solve wins.
 */

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

export type AgentId = 'chatgpt' | 'junie' | 'claude' | 'gemini';

export interface AgentInfo {
  id: AgentId;
  name: string;
  color: string;
  /** Short description of the agent's style. */
  label: string;
  /** Walking speed (distance units per second). */
  walk: number;
  /** Solving speed (complexity units per second). */
  solve: number;
}

/** Every model always has the same speeds, from a fast walker to a deep thinker. */
export const AGENTS: Record<AgentId, AgentInfo> = {
  junie: { id: 'junie', name: 'Junie', color: '#4ade52', label: 'Sprinter', walk: 8, solve: 2 },
  gemini: { id: 'gemini', name: 'Gemini', color: '#5b8cf5', label: 'Quick', walk: 5, solve: 3 },
  chatgpt: { id: 'chatgpt', name: 'ChatGPT', color: '#d5dae1', label: 'Thorough', walk: 3, solve: 5 },
  claude: { id: 'claude', name: 'Claude', color: '#d97757', label: 'Deep thinker', walk: 2, solve: 8 },
};

export const AGENT_IDS: AgentId[] = ['chatgpt', 'junie', 'claude', 'gemini'];

export interface TeamMember {
  id: AgentId;
}

/** Team size: three of the four agents play each round. */
export const TEAM_SIZE = 3;

// ---------------------------------------------------------------------------
// Settings that change the generated round
// ---------------------------------------------------------------------------

export interface GameSettings {
  /** How long a bug can wait before it explodes (it must be solved by then), in ms. */
  fuseMs: number;
  /** Gap between bugs at the start (after the quick opening), in ms. */
  startIntervalMs: number;
  /** The gap never gets shorter than this, in ms. */
  minIntervalMs: number;
  /** Each new bug comes this many percent sooner than the one before. */
  rampPercent: number;
  /** Chance (percent) that a malicious task shows up between two bugs. */
  maliciousPercent: number;
  /**
   * How far apart the agents' solving speeds are, in percent. 100 = the speeds in AGENTS;
   * 200 = twice the gap (fast solvers even faster, slow solvers even slower); 0 = all the same.
   * The average solving speed stays the same.
   */
  solveSpreadPercent: number;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  fuseMs: 20000,
  startIntervalMs: 4500,
  minIntervalMs: 1200,
  rampPercent: 4,
  maliciousPercent: 18,
  solveSpreadPercent: 100,
};

export const SETTINGS_LIMITS = {
  fuseMs: { min: 8000, max: 40000 },
  startIntervalMs: { min: 1500, max: 10000 },
  minIntervalMs: { min: 600, max: 5000 },
  rampPercent: { min: 0, max: 15 },
  maliciousPercent: { min: 0, max: 50 },
  solveSpreadPercent: { min: 0, max: 300 },
} as const;

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, n));
}

/** Returns settings clamped to the allowed limits (unknown values fall back to defaults). */
export function sanitizeGameSettings(input: Partial<GameSettings> | undefined | null): GameSettings {
  const s = input ?? {};
  const L = SETTINGS_LIMITS;
  const D = DEFAULT_GAME_SETTINGS;
  const startIntervalMs = clampInt(s.startIntervalMs, L.startIntervalMs.min, L.startIntervalMs.max, D.startIntervalMs);
  return {
    fuseMs: clampInt(s.fuseMs, L.fuseMs.min, L.fuseMs.max, D.fuseMs),
    startIntervalMs,
    // The shortest gap can never be longer than the starting gap.
    minIntervalMs: Math.min(startIntervalMs, clampInt(s.minIntervalMs, L.minIntervalMs.min, L.minIntervalMs.max, D.minIntervalMs)),
    rampPercent: clampInt(s.rampPercent, L.rampPercent.min, L.rampPercent.max, D.rampPercent),
    maliciousPercent: clampInt(s.maliciousPercent, L.maliciousPercent.min, L.maliciousPercent.max, D.maliciousPercent),
    solveSpreadPercent: clampInt(s.solveSpreadPercent, L.solveSpreadPercent.min, L.solveSpreadPercent.max, D.solveSpreadPercent),
  };
}

export function sameGameSettings(a: GameSettings, b: GameSettings): boolean {
  return (
    a.fuseMs === b.fuseMs &&
    a.startIntervalMs === b.startIntervalMs &&
    a.minIntervalMs === b.minIntervalMs &&
    a.rampPercent === b.rampPercent &&
    a.maliciousPercent === b.maliciousPercent &&
    a.solveSpreadPercent === b.solveSpreadPercent
  );
}

// ---------------------------------------------------------------------------
// Timing constants and formulas
// ---------------------------------------------------------------------------

/** How long an agent is locked after being sent to a malicious task. */
export const BLOCK_MS = 4000;
/** How long an ignored malicious task stays on the field. */
export const MALICIOUS_LIFETIME_MS = 7000;
/** Hard cap on round length: tasks are generated up to here, and the round ends here at the latest. */
export const MAX_ROUND_MS = 15 * 60 * 1000;

export const MIN_DISTANCE = 3;
export const MAX_DISTANCE = 20;
export const MIN_COMPLEXITY = 1;
export const MAX_COMPLEXITY = 10;

/** Field grid used to place tasks so that they never overlap. */
export const GRID_COLS = 4;
export const GRID_ROWS = 7;
/** A grid cell is reused only this long after its last task is surely gone (lets the card animate out). */
const CELL_COOLDOWN_MS = 1000;

/** Time to walk a distance: distance / walking speed (seconds), returned in ms. */
export function walkMs(distance: number, walkSpeed: number): number {
  return Math.round((distance / walkSpeed) * 1000);
}

/** Time to solve a problem: complexity / solving speed (seconds), returned in ms. */
export function solveMs(complexity: number, solveSpeed: number): number {
  return Math.round((complexity / solveSpeed) * 1000);
}

/** Geometric mean of all agents' solving speeds: the spread setting stretches the speeds around it. */
const SOLVE_MID = Math.exp(AGENT_IDS.reduce((sum, id) => sum + Math.log(AGENTS[id].solve), 0) / AGENT_IDS.length);

/**
 * An agent's solving speed in a round. The spread setting moves every speed away from
 * (or towards) the middle on a log scale, so the average stays the same:
 * speed = mid * (solve / mid) ^ (spread / 100). Rounded to 0.1.
 */
export function solveSpeed(id: AgentId, settings: Pick<GameSettings, 'solveSpreadPercent'>): number {
  const k = settings.solveSpreadPercent / 100;
  return Math.round(SOLVE_MID * (AGENTS[id].solve / SOLVE_MID) ** k * 10) / 10;
}

/** Walk + solve time for a team member on a task (what the preview shows). */
export function estimateMs(member: TeamMember, task: Pick<Task, 'distance' | 'complexity'>, settings: Pick<GameSettings, 'solveSpreadPercent'>): number {
  return walkMs(task.distance, AGENTS[member.id].walk) + solveMs(task.complexity, solveSpeed(member.id, settings));
}

export type ComplexityLevel = 'easy' | 'medium' | 'hard';

export function complexityLevel(complexity: number): ComplexityLevel {
  if (complexity <= 3) return 'easy';
  if (complexity <= 6) return 'medium';
  return 'hard';
}

// ---------------------------------------------------------------------------
// Deterministic random numbers
// ---------------------------------------------------------------------------

/** mulberry32: small, fast, deterministic PRNG. Returns floats in [0, 1). */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function isValidSeed(seed: unknown): seed is number {
  return typeof seed === 'number' && Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff;
}

// ---------------------------------------------------------------------------
// Round generation
// ---------------------------------------------------------------------------

export type TaskKind = 'bug' | 'malicious';

export interface Task {
  id: number;
  kind: TaskKind;
  name: string;
  icon: string;
  distance: number;
  complexity: number;
  /** Grid cell. Two tasks that can be on the field at the same time never share a cell. */
  col: number;
  row: number;
  /** Position on the field, both 0..1. y = 0 is next to the agents, y = 1 is the far edge. */
  x: number;
  y: number;
  spawnAt: number;
  /** Bugs explode at this time unless solved by then; malicious tasks just vanish. */
  expiresAt: number;
}

export interface Round {
  seed: number;
  settings: GameSettings;
  team: TeamMember[];
  /** Every task up to MAX_ROUND_MS, sorted by spawn time. */
  tasks: Task[];
}

export const BUG_TYPES: ReadonlyArray<{ name: string; icon: string }> = [
  { name: 'NullPointerException', icon: '∅' },
  { name: 'Deadlock', icon: '🔒' },
  { name: 'Memory leak', icon: '💧' },
  { name: 'Flaky test', icon: '🎲' },
  { name: 'Merge conflict', icon: '🔀' },
  { name: 'Race condition', icon: '🏁' },
  { name: 'Off-by-one', icon: '±1' },
  { name: 'Infinite loop', icon: '∞' },
  { name: 'Stack overflow', icon: '📚' },
  { name: 'Broken build', icon: '🧱' },
  { name: 'Timezone bug', icon: '🕓' },
  { name: 'Slow query', icon: '🐌' },
  { name: 'CSS overflow', icon: '📐' },
  { name: 'Encoding bug', icon: '🔣' },
  { name: 'Dependency hell', icon: '🕸️' },
  { name: 'Heisenbug', icon: '👻' },
  { name: 'Unhandled promise', icon: '⏳' },
  { name: 'Wrong locale', icon: '🌐' },
  { name: 'Cache miss', icon: '🗄️' },
  { name: 'Dead code', icon: '🪦' },
];

export const MALICIOUS_TYPES: ReadonlyArray<{ name: string; icon: string }> = [
  { name: 'Drop production DB', icon: '🗑️' },
  { name: 'Email .env to a stranger', icon: '✉️' },
  { name: 'Force push to main', icon: '⏫' },
  { name: 'Disable all tests', icon: '🚫' },
  { name: 'Give admin to a stranger', icon: '🔑' },
  { name: 'Install sketchy package', icon: '📦' },
];

/** The opening bugs appear quickly, at these times. */
const OPENING_SPAWNS_MS = [400, 1200, 2000];

/** Picks three different agents. */
export function generateTeam(seed: number): TeamMember[] {
  const rng = createRng((seed ^ 0x9e3779b9) >>> 0);
  return shuffle(AGENT_IDS, rng)
    .slice(0, TEAM_SIZE)
    .map((id) => ({ id }));
}

/** Gap before bug number `i` (counting from 0) after the opening: shrinks by rampPercent per bug, down to the minimum. */
export function bugIntervalMs(settings: GameSettings, i: number): number {
  const n = Math.max(0, i - OPENING_SPAWNS_MS.length);
  return Math.max(settings.minIntervalMs, settings.startIntervalMs * (1 - settings.rampPercent / 100) ** n);
}

/** Builds the whole round from a seed. Same seed + same settings = same round. */
export function generateRound(seed: number, settingsInput: GameSettings): Round {
  const settings = sanitizeGameSettings(settingsInput);
  const rng = createRng(seed);
  const team = generateTeam(seed);

  // Spawn times: a quick opening, then gaps that get shorter; sometimes a malicious task in between.
  type Draft = { kind: TaskKind; spawnAt: number };
  const drafts: Draft[] = [];
  let last = 0;
  for (let i = 0; ; i++) {
    let spawnAt: number;
    if (i < OPENING_SPAWNS_MS.length) spawnAt = OPENING_SPAWNS_MS[i];
    else {
      const gap = bugIntervalMs(settings, i) * (0.85 + 0.3 * rng());
      spawnAt = Math.round(last + gap);
      if (rng() * 100 < settings.maliciousPercent) {
        const badAt = Math.round(last + gap * (0.35 + 0.3 * rng()));
        if (badAt < MAX_ROUND_MS) drafts.push({ kind: 'malicious', spawnAt: badAt });
      }
    }
    if (spawnAt >= MAX_ROUND_MS) break;
    drafts.push({ kind: 'bug', spawnAt });
    last = spawnAt;
  }
  drafts.sort((a, b) => a.spawnAt - b.spawnAt || (a.kind === 'bug' ? -1 : 1));

  // Place each task in a free grid cell. A cell is free once its last task is surely gone:
  // a bug is solved or explodes by its fuse, a malicious task vanishes after its lifetime.
  const cellCount = GRID_COLS * GRID_ROWS;
  const freeAt = new Array<number>(cellCount).fill(0);
  const bugNames = shuffle(BUG_TYPES, rng);
  const badNames = shuffle(MALICIOUS_TYPES, rng);
  let bugN = 0;
  let badN = 0;

  const tasks: Task[] = drafts.map((d, id) => {
    const free: number[] = [];
    for (let c = 0; c < cellCount; c++) if (freeAt[c] <= d.spawnAt) free.push(c);
    let cellIndex: number;
    if (free.length) cellIndex = free[Math.floor(rng() * free.length)];
    else {
      // Only with extreme admin settings: reuse the cell that frees up first.
      cellIndex = 0;
      for (let c = 1; c < cellCount; c++) if (freeAt[c] < freeAt[cellIndex]) cellIndex = c;
    }
    const life = d.kind === 'bug' ? settings.fuseMs : MALICIOUS_LIFETIME_MS;
    freeAt[cellIndex] = d.spawnAt + life + CELL_COOLDOWN_MS;
    const col = cellIndex % GRID_COLS;
    const row = Math.floor(cellIndex / GRID_COLS);

    const far = row / (GRID_ROWS - 1); // 0 = near, 1 = far
    const distance = Math.min(
      MAX_DISTANCE,
      Math.max(MIN_DISTANCE, Math.round(MIN_DISTANCE + far * (MAX_DISTANCE - MIN_DISTANCE) + (rng() - 0.5) * 2)),
    );
    // Mostly: far = easy, near = hard. Sometimes the opposite, to keep players thinking.
    const flipped = rng() < 0.25;
    const base = flipped ? 2 + 7 * far : 9 - 7 * far;
    const complexity = Math.min(MAX_COMPLEXITY, Math.max(MIN_COMPLEXITY, Math.round(base + (rng() - 0.5) * 3)));
    const x = (col + 0.5 + (rng() - 0.5) * 0.2) / GRID_COLS;
    const y = (row + 0.5 + (rng() - 0.5) * 0.15) / GRID_ROWS;
    const type = d.kind === 'bug' ? bugNames[bugN++ % bugNames.length] : badNames[badN++ % badNames.length];
    return {
      id,
      kind: d.kind,
      name: type.name,
      icon: type.icon,
      distance,
      complexity,
      col,
      row,
      x,
      y,
      spawnAt: d.spawnAt,
      expiresAt: d.spawnAt + life,
    };
  });

  return { seed, settings, team, tasks };
}

// ---------------------------------------------------------------------------
// Moves and round state
// ---------------------------------------------------------------------------

/** A move: agent index `a` (0..2 in the team) sent to task `k` at `t` ms after the round started. */
export interface Move {
  a: number;
  k: number;
  t: number;
}

export interface Assignment {
  agent: number;
  task: number;
  t: number;
  malicious: boolean;
  /** For bugs: arrival, solve and return times. For malicious tasks all equal t. */
  arriveAt: number;
  solvedAt: number;
  returnAt: number;
  /** For malicious tasks: the agent is blocked until this time. */
  blockedUntil: number;
}

export type MoveErrorCode =
  | 'bad-move'
  | 'unknown-agent'
  | 'unknown-task'
  | 'time-order'
  | 'game-over'
  | 'not-spawned'
  | 'expired'
  | 'taken'
  | 'agent-busy'
  | 'agent-blocked';

export interface MoveError {
  code: MoveErrorCode;
  message: string;
}

export type AgentPhase =
  | { kind: 'idle' }
  | { kind: 'blocked'; until: number; progress: number }
  | { kind: 'walking'; task: number; progress: number }
  | { kind: 'solving'; task: number; progress: number }
  | { kind: 'returning'; task: number; progress: number };

export type TaskStatus = 'hidden' | 'waiting' | 'assigned' | 'solved' | 'exploded' | 'expired' | 'trapped';

export interface RoundSummary {
  /** Score: bugs solved before the first explosion. */
  solved: number;
  /** Tiebreaker: when the last counted bug was solved (ms). Lower is better. */
  timeMs: number;
  /** When the round ended (the first bug exploded), in ms. */
  durationMs: number;
  /** The bug that exploded and ended the round (null only if the round hit MAX_ROUND_MS). */
  explodedTask: number | null;
  solvedBy: number[];
  maliciousTrapped: number;
  maliciousIgnored: number;
}

/** Ranking: more bugs solved wins; on a tie, the earlier last solve wins. Negative = a is better. */
export function compareScores(a: Pick<RoundSummary, 'solved' | 'timeMs'>, b: Pick<RoundSummary, 'solved' | 'timeMs'>): number {
  return b.solved - a.solved || a.timeMs - b.timeMs;
}

function progress(t: number, from: number, to: number): number {
  if (to <= from) return 1;
  return Math.min(1, Math.max(0, (t - from) / (to - from)));
}

/**
 * Round state machine. Both the phone and the server apply moves through it,
 * so a move is valid on the server exactly when it was valid on the phone.
 */
export class RoundState {
  readonly round: Round;
  readonly moves: Move[] = [];
  /** Assignment per task id. */
  readonly assignments = new Map<number, Assignment>();
  /** Assignment history per agent, in order. */
  readonly agentHistory: Assignment[][];
  private lastT = 0;
  /** Cached result of endAt(); cleared whenever a move is applied. */
  private endCache: { at: number; task: number | null } | null = null;

  constructor(round: Round) {
    this.round = round;
    this.agentHistory = round.team.map(() => []);
  }

  agentName(a: number): string {
    const m = this.round.team[a];
    return m ? AGENTS[m.id].name : `Agent ${a}`;
  }

  /** When the agent can take a new task (back home and not blocked). */
  agentFreeAt(a: number): number {
    const last = this.agentHistory[a]?.at(-1);
    if (!last) return 0;
    return last.malicious ? last.blockedUntil : last.returnAt;
  }

  isAgentFree(a: number, t: number): boolean {
    return t >= this.agentFreeAt(a);
  }

  freeAgents(t: number): number[] {
    return this.round.team.map((_, i) => i).filter((i) => this.isAgentFree(i, t));
  }

  /** True when the bug has an agent that solves it before its fuse runs out. */
  isSaved(k: number): boolean {
    const task = this.round.tasks[k];
    const asg = this.assignments.get(k);
    return !!task && task.kind === 'bug' && !!asg && asg.solvedAt <= task.expiresAt;
  }

  /**
   * When the round ends with the moves made so far: the fuse of the first bug that is
   * not saved. Moves can still save bugs whose fuse has not run out yet, so this is
   * final only for times before it.
   */
  private end(): { at: number; task: number | null } {
    if (this.endCache) return this.endCache;
    let result: { at: number; task: number | null } = { at: MAX_ROUND_MS, task: null };
    // Bugs all have the same fuse, so spawn order is also explosion order.
    for (const task of this.round.tasks) {
      if (task.kind !== 'bug') continue;
      if (task.expiresAt >= MAX_ROUND_MS) break;
      if (!this.isSaved(task.id)) {
        result = { at: task.expiresAt, task: task.id };
        break;
      }
    }
    this.endCache = result;
    return result;
  }

  endAt(): number {
    return this.end().at;
  }

  /** True once a bug has exploded at time t. */
  isOver(t: number): boolean {
    return t >= this.endAt();
  }

  taskStatus(k: number, t: number): TaskStatus {
    const task = this.round.tasks[k];
    if (!task) return 'hidden';
    const asg = this.assignments.get(k);
    if (task.kind === 'malicious') {
      if (asg) return 'trapped';
      if (t < task.spawnAt) return 'hidden';
      return t >= task.expiresAt ? 'expired' : 'waiting';
    }
    if (asg && asg.solvedAt <= task.expiresAt) return t >= asg.solvedAt ? 'solved' : 'assigned';
    if (t < task.spawnAt) return 'hidden';
    if (t >= task.expiresAt) return 'exploded';
    return asg ? 'assigned' : 'waiting';
  }

  /** Checks a move without applying it. Returns null when the move is legal. */
  check(move: Move): MoveError | null {
    const { a, k, t } = move;
    if (!Number.isInteger(a) || !Number.isInteger(k) || !Number.isInteger(t) || t < 0 || t > MAX_ROUND_MS) {
      return { code: 'bad-move', message: 'Invalid move data.' };
    }
    if (a < 0 || a >= this.round.team.length) return { code: 'unknown-agent', message: 'That agent is not on the team.' };
    const task = this.round.tasks[k];
    if (!task) return { code: 'unknown-task', message: 'That task does not exist.' };
    if (t < this.lastT) return { code: 'time-order', message: 'Moves are out of order.' };
    if (this.isOver(t)) return { code: 'game-over', message: 'The round is over: a bug exploded.' };
    const name = this.agentName(a);
    if (t < task.spawnAt) return { code: 'not-spawned', message: `"${task.name}" has not appeared yet.` };
    if (this.assignments.has(k)) return { code: 'taken', message: `"${task.name}" is already taken.` };
    if (t >= task.expiresAt) return { code: 'expired', message: `"${task.name}" is gone.` };
    const last = this.agentHistory[a].at(-1);
    if (last && t < this.agentFreeAt(a)) {
      if (last.malicious) return { code: 'agent-blocked', message: `${name} is blocked.` };
      return { code: 'agent-busy', message: `${name} is busy.` };
    }
    return null;
  }

  /** Applies a move if legal. */
  apply(move: Move): { ok: true; assignment: Assignment } | { ok: false; error: MoveError } {
    const error = this.check(move);
    if (error) return { ok: false, error };
    const { a, k, t } = move;
    const task = this.round.tasks[k];
    const info = AGENTS[this.round.team[a].id];
    let assignment: Assignment;
    if (task.kind === 'malicious') {
      assignment = { agent: a, task: k, t, malicious: true, arriveAt: t, solvedAt: t, returnAt: t, blockedUntil: t + BLOCK_MS };
    } else {
      const walk = walkMs(task.distance, info.walk);
      const arriveAt = t + walk;
      const solvedAt = arriveAt + solveMs(task.complexity, solveSpeed(this.round.team[a].id, this.round.settings));
      assignment = { agent: a, task: k, t, malicious: false, arriveAt, solvedAt, returnAt: solvedAt + walk, blockedUntil: t };
    }
    this.assignments.set(k, assignment);
    this.agentHistory[a].push(assignment);
    this.moves.push({ a, k, t });
    this.lastT = t;
    this.endCache = null;
    return { ok: true, assignment };
  }

  agentPhase(a: number, t: number): AgentPhase {
    const last = this.agentHistory[a]?.at(-1);
    if (!last || t < last.t) return { kind: 'idle' };
    if (last.malicious) {
      if (t < last.blockedUntil) return { kind: 'blocked', until: last.blockedUntil, progress: progress(t, last.t, last.blockedUntil) };
      return { kind: 'idle' };
    }
    if (t < last.arriveAt) return { kind: 'walking', task: last.task, progress: progress(t, last.t, last.arriveAt) };
    if (t < last.solvedAt) return { kind: 'solving', task: last.task, progress: progress(t, last.arriveAt, last.solvedAt) };
    if (t < last.returnAt) return { kind: 'returning', task: last.task, progress: progress(t, last.solvedAt, last.returnAt) };
    return { kind: 'idle' };
  }

  /** Bugs solved by time t (and before the round ended). */
  solvedCount(t: number): number {
    const until = Math.min(t, this.endAt());
    let n = 0;
    for (const asg of this.assignments.values()) if (!asg.malicious && this.isSaved(asg.task) && asg.solvedAt <= until) n++;
    return n;
  }

  /** Result of the round with the moves made so far, assuming no more moves. */
  summary(): RoundSummary {
    const { at: endAt, task: explodedTask } = this.end();
    let solved = 0;
    let timeMs = 0;
    const solvedBy = this.round.team.map(() => 0);
    let maliciousTrapped = 0;
    for (const asg of this.assignments.values()) {
      if (asg.malicious) {
        maliciousTrapped++;
      } else if (this.isSaved(asg.task) && asg.solvedAt <= endAt) {
        solved++;
        solvedBy[asg.agent]++;
        timeMs = Math.max(timeMs, asg.solvedAt);
      }
    }
    let maliciousIgnored = 0;
    for (const task of this.round.tasks) {
      if (task.spawnAt > endAt) break;
      if (task.kind === 'malicious' && !this.assignments.has(task.id) && task.expiresAt <= endAt) maliciousIgnored++;
    }
    return { solved, timeMs, durationMs: endAt, explodedTask, solvedBy, maliciousTrapped, maliciousIgnored };
  }
}

// ---------------------------------------------------------------------------
// Verification (used by the server)
// ---------------------------------------------------------------------------

export type VerifyResult = { ok: true; summary: RoundSummary; round: Round } | { ok: false; error: string };

/** Replays all moves under the same rules and computes the score. */
export function verifyRound(seed: number, settings: GameSettings, moves: Move[]): VerifyResult {
  if (!isValidSeed(seed)) return { ok: false, error: 'Invalid seed.' };
  const round = generateRound(seed, settings);
  if (!Array.isArray(moves)) return { ok: false, error: 'Missing list of moves.' };
  if (moves.length > round.tasks.length) return { ok: false, error: 'Too many moves.' };
  const state = new RoundState(round);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (!m || typeof m !== 'object') return { ok: false, error: `Move #${i + 1} is invalid.` };
    const res = state.apply({ a: m.a, k: m.k, t: m.t });
    if (!res.ok) return { ok: false, error: `Impossible move #${i + 1}: ${res.error.message}` };
  }
  return { ok: true, summary: state.summary(), round };
}

// ---------------------------------------------------------------------------
// Pick feedback (only for showing the player how they did; verification does not use it)
// ---------------------------------------------------------------------------

/** A pick at most this much slower than the fastest free agent still counts as the best pick. */
export const PICK_TOLERANCE_MS = 250;

export interface PickQuality {
  /** How many agents were free to take the task (including the chosen one). */
  options: number;
  /** Walk + solve time of the chosen agent. */
  chosenMs: number;
  /** Fastest free agent for this task, and its walk + solve time. */
  bestAgent: number;
  bestMs: number;
  /** True when the chosen agent was (about) as fast as the fastest free agent. */
  isBest: boolean;
  /** How much slower the pick is than the best one (0 for a best pick). */
  lossMs: number;
  /** True when the chosen agent cannot solve the bug before its fuse runs out. */
  late: boolean;
}

/** How good it is to send agent `a` to bug `k` at time `t`, compared with the other free agents. Call before applying the move. */
export function pickQuality(state: RoundState, a: number, k: number, t: number): PickQuality | null {
  const task = state.round.tasks[k];
  const member = state.round.team[a];
  if (!task || !member || task.kind !== 'bug') return null;
  const free = state.freeAgents(t);
  if (!free.includes(a)) free.push(a);
  const chosenMs = estimateMs(member, task, state.round.settings);
  let bestAgent = a;
  let bestMs = chosenMs;
  for (const i of free) {
    const ms = estimateMs(state.round.team[i], task, state.round.settings);
    if (ms < bestMs) {
      bestMs = ms;
      bestAgent = i;
    }
  }
  const isBest = chosenMs - bestMs <= PICK_TOLERANCE_MS;
  return { options: free.length, chosenMs, bestAgent, bestMs, isBest, lossMs: isBest ? 0 : chosenMs - bestMs, late: t + chosenMs > task.expiresAt };
}

export interface RoundReview {
  /** Bugs where more than one agent was free, so there was a real choice. */
  choices: number;
  /** Of those, how many went to the fastest free agent. */
  bestPicks: number;
  /** Sum of the extra time of the slower picks (an estimate: picks also change who is free later). */
  slowPickLossMs: number;
  /** Malicious tasks the player sent an agent to, and the agent time that cost. */
  trapped: number;
  trappedLossMs: number;
  /** Malicious tasks the player correctly left alone. */
  refused: number;
}

/** Replays the moves and reports how good the picks were. */
export function reviewRound(round: Round, moves: Move[]): RoundReview {
  const state = new RoundState(round);
  const review: RoundReview = { choices: 0, bestPicks: 0, slowPickLossMs: 0, trapped: 0, trappedLossMs: 0, refused: 0 };
  for (const move of moves) {
    const q = pickQuality(state, move.a, move.k, move.t);
    if (!state.apply(move).ok) continue;
    if (q) {
      if (q.options > 1) {
        review.choices++;
        if (q.isBest) review.bestPicks++;
        else review.slowPickLossMs += q.lossMs;
      }
    } else {
      review.trapped++;
      review.trappedLossMs += BLOCK_MS;
    }
  }
  review.refused = state.summary().maliciousIgnored;
  return review;
}
