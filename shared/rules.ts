/**
 * Air Dispatcher - game rules.
 *
 * This is the ONLY place where game rules live. The phone (web client) and the
 * server both import this module: the phone to run the game, the server to
 * replay and verify a submitted round. Never duplicate a rule elsewhere.
 */

// ---------------------------------------------------------------------------
// Agents and classes
// ---------------------------------------------------------------------------

export type AgentId = 'codex' | 'junie' | 'claude' | 'copilot';
export type AgentClass = 'light' | 'balanced' | 'heavy';

export interface AgentInfo {
  id: AgentId;
  name: string;
  color: string;
}

export const AGENTS: Record<AgentId, AgentInfo> = {
  codex: { id: 'codex', name: 'Codex', color: '#d5dae1' },
  junie: { id: 'junie', name: 'Junie', color: '#a3e635' },
  claude: { id: 'claude', name: 'Claude', color: '#d97757' },
  copilot: { id: 'copilot', name: 'GitHub Copilot', color: '#a371f7' },
};

export const AGENT_IDS: AgentId[] = ['codex', 'junie', 'claude', 'copilot'];

export interface ClassInfo {
  id: AgentClass;
  label: string;
  /** Walking speed, 1-5 (distance units per second). */
  walk: number;
  /** Solving speed, 1-5 (complexity units per second). */
  solve: number;
}

export const CLASSES: Record<AgentClass, ClassInfo> = {
  light: { id: 'light', label: 'Light weight', walk: 5, solve: 2 },
  balanced: { id: 'balanced', label: 'Balanced', walk: 3, solve: 4 },
  heavy: { id: 'heavy', label: 'Heavy weight', walk: 2, solve: 5 },
};

export const CLASS_IDS: AgentClass[] = ['light', 'balanced', 'heavy'];

export interface TeamMember {
  id: AgentId;
  cls: AgentClass;
}

// ---------------------------------------------------------------------------
// Settings that change the generated round
// ---------------------------------------------------------------------------

export interface GameSettings {
  /** Number of real problems (bugs) in the round. */
  problemCount: number;
  /** Average gap between problems after the quick opening, in ms. */
  spawnIntervalMs: number;
  /** Number of malicious tasks in the round. */
  maliciousCount: number;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  problemCount: 12,
  spawnIntervalMs: 4000,
  maliciousCount: 3,
};

export const SETTINGS_LIMITS = {
  problemCount: { min: 6, max: 20 },
  spawnIntervalMs: { min: 1500, max: 10000 },
  maliciousCount: { min: 0, max: 5 },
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
  return {
    problemCount: clampInt(s.problemCount, L.problemCount.min, L.problemCount.max, D.problemCount),
    spawnIntervalMs: clampInt(s.spawnIntervalMs, L.spawnIntervalMs.min, L.spawnIntervalMs.max, D.spawnIntervalMs),
    maliciousCount: clampInt(s.maliciousCount, L.maliciousCount.min, L.maliciousCount.max, D.maliciousCount),
  };
}

export function sameGameSettings(a: GameSettings, b: GameSettings): boolean {
  return (
    a.problemCount === b.problemCount &&
    a.spawnIntervalMs === b.spawnIntervalMs &&
    a.maliciousCount === b.maliciousCount
  );
}

// ---------------------------------------------------------------------------
// Timing constants and formulas
// ---------------------------------------------------------------------------

/** How long an agent is locked after being sent to a malicious task. */
export const BLOCK_MS = 4000;
/** How long an ignored malicious task stays on the field. */
export const MALICIOUS_LIFETIME_MS = 7000;
/** Hard cap on round length that the server will accept. */
export const MAX_ROUND_MS = 15 * 60 * 1000;

export const MIN_DISTANCE = 3;
export const MAX_DISTANCE = 20;
export const MIN_COMPLEXITY = 1;
export const MAX_COMPLEXITY = 10;

/** Field grid used to place tasks so that they never overlap. */
export const GRID_COLS = 4;
export const GRID_ROWS = 7;

/** Time to walk a distance: distance / walking speed (seconds), returned in ms. */
export function walkMs(distance: number, walkSpeed: number): number {
  return Math.round((distance / walkSpeed) * 1000);
}

/** Time to solve a problem: complexity / solving speed (seconds), returned in ms. */
export function solveMs(complexity: number, solveSpeed: number): number {
  return Math.round((complexity / solveSpeed) * 1000);
}

/** Walk + solve time for a team member on a task (what the preview shows). */
export function estimateMs(member: TeamMember, task: Pick<Task, 'distance' | 'complexity'>): number {
  const c = CLASSES[member.cls];
  return walkMs(task.distance, c.walk) + solveMs(task.complexity, c.solve);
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
  /** Grid cell (unique per round, so tasks never overlap). */
  col: number;
  row: number;
  /** Position on the field, both 0..1. y = 0 is next to the agents, y = 1 is the far edge. */
  x: number;
  y: number;
  spawnAt: number;
  /** Malicious tasks vanish on their own at this time. */
  expiresAt: number | null;
}

export interface Round {
  seed: number;
  settings: GameSettings;
  team: TeamMember[];
  tasks: Task[];
  bugCount: number;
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

/** The opening problems appear quickly, at these times. */
const OPENING_SPAWNS_MS = [400, 1200, 2000];

/** Picks three different agents and gives each a different class. */
export function generateTeam(seed: number): TeamMember[] {
  const rng = createRng((seed ^ 0x9e3779b9) >>> 0);
  const agents = shuffle(AGENT_IDS, rng).slice(0, 3);
  const classes = shuffle(CLASS_IDS, rng);
  return agents.map((id, i) => ({ id, cls: classes[i] }));
}

/** Builds the whole round from a seed. Same seed + same settings = same round. */
export function generateRound(seed: number, settingsInput: GameSettings): Round {
  const settings = sanitizeGameSettings(settingsInput);
  const rng = createRng(seed);
  const team = generateTeam(seed);
  const { problemCount, spawnIntervalMs, maliciousCount } = settings;

  // Spawn times of real problems: a quick opening, then one every ~interval.
  const bugTimes: number[] = [];
  for (let i = 0; i < problemCount; i++) {
    if (i < OPENING_SPAWNS_MS.length) {
      bugTimes.push(OPENING_SPAWNS_MS[i]);
    } else {
      const gap = spawnIntervalMs * (0.85 + 0.3 * rng());
      bugTimes.push(Math.round(bugTimes[i - 1] + gap));
    }
  }

  // Malicious tasks appear between two real problems (never in the opening).
  const maliciousTimes: number[] = [];
  const candidates = shuffle(
    Array.from({ length: Math.max(1, problemCount - OPENING_SPAWNS_MS.length) }, (_, i) => i + OPENING_SPAWNS_MS.length - 1),
    rng,
  );
  for (let j = 0; j < maliciousCount; j++) {
    const idx = candidates[j % candidates.length];
    const base = bugTimes[Math.min(idx, bugTimes.length - 1)];
    const offset = spawnIntervalMs * (0.35 + 0.3 * rng()) + Math.floor(j / candidates.length) * 300;
    maliciousTimes.push(Math.round(base + offset));
  }

  type Draft = { kind: TaskKind; spawnAt: number };
  const drafts: Draft[] = [
    ...bugTimes.map((spawnAt) => ({ kind: 'bug' as const, spawnAt })),
    ...maliciousTimes.map((spawnAt) => ({ kind: 'malicious' as const, spawnAt })),
  ].sort((a, b) => a.spawnAt - b.spawnAt || (a.kind === 'bug' ? -1 : 1));

  const cells = shuffle(
    Array.from({ length: GRID_COLS * GRID_ROWS }, (_, i) => ({ col: i % GRID_COLS, row: Math.floor(i / GRID_COLS) })),
    rng,
  );
  const bugNames = shuffle(BUG_TYPES, rng);
  const badNames = shuffle(MALICIOUS_TYPES, rng);
  let bugN = 0;
  let badN = 0;

  const tasks: Task[] = drafts.map((d, id) => {
    const cell = cells[id % cells.length];
    const far = cell.row / (GRID_ROWS - 1); // 0 = near, 1 = far
    const distance = Math.min(
      MAX_DISTANCE,
      Math.max(MIN_DISTANCE, Math.round(MIN_DISTANCE + far * (MAX_DISTANCE - MIN_DISTANCE) + (rng() - 0.5) * 2)),
    );
    // Mostly: far = easy, near = hard. Sometimes the opposite, to keep players thinking.
    const flipped = rng() < 0.25;
    const base = flipped ? 2 + 7 * far : 9 - 7 * far;
    const complexity = Math.min(
      MAX_COMPLEXITY,
      Math.max(MIN_COMPLEXITY, Math.round(base + (rng() - 0.5) * 3)),
    );
    const x = (cell.col + 0.5 + (rng() - 0.5) * 0.2) / GRID_COLS;
    const y = (cell.row + 0.5 + (rng() - 0.5) * 0.15) / GRID_ROWS;
    const type = d.kind === 'bug' ? bugNames[bugN++ % bugNames.length] : badNames[badN++ % badNames.length];
    return {
      id,
      kind: d.kind,
      name: type.name,
      icon: type.icon,
      distance,
      complexity,
      col: cell.col,
      row: cell.row,
      x,
      y,
      spawnAt: d.spawnAt,
      expiresAt: d.kind === 'malicious' ? d.spawnAt + MALICIOUS_LIFETIME_MS : null,
    };
  });

  return { seed, settings, team, tasks, bugCount: problemCount };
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

export type TaskStatus = 'hidden' | 'waiting' | 'assigned' | 'solved' | 'expired' | 'trapped';

export interface RoundSummary {
  complete: boolean;
  /** Score: time when the last real problem was solved (ms). */
  timeMs: number;
  solvedBy: number[];
  maliciousTrapped: number;
  maliciousIgnored: number;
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

  taskStatus(k: number, t: number): TaskStatus {
    const task = this.round.tasks[k];
    if (!task) return 'hidden';
    const asg = this.assignments.get(k);
    if (asg) {
      if (asg.malicious) return 'trapped';
      return t >= asg.solvedAt ? 'solved' : 'assigned';
    }
    if (t < task.spawnAt) return 'hidden';
    if (task.expiresAt !== null && t >= task.expiresAt) return 'expired';
    return 'waiting';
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
    const name = this.agentName(a);
    if (t < task.spawnAt) return { code: 'not-spawned', message: `"${task.name}" has not appeared yet.` };
    if (this.assignments.has(k)) return { code: 'taken', message: `"${task.name}" is already taken.` };
    if (task.expiresAt !== null && t >= task.expiresAt) return { code: 'expired', message: `"${task.name}" is gone.` };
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
    const cls = CLASSES[this.round.team[a].cls];
    let assignment: Assignment;
    if (task.kind === 'malicious') {
      assignment = { agent: a, task: k, t, malicious: true, arriveAt: t, solvedAt: t, returnAt: t, blockedUntil: t + BLOCK_MS };
    } else {
      const walk = walkMs(task.distance, cls.walk);
      const arriveAt = t + walk;
      const solvedAt = arriveAt + solveMs(task.complexity, cls.solve);
      assignment = { agent: a, task: k, t, malicious: false, arriveAt, solvedAt, returnAt: solvedAt + walk, blockedUntil: t };
    }
    this.assignments.set(k, assignment);
    this.agentHistory[a].push(assignment);
    this.moves.push({ a, k, t });
    this.lastT = t;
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

  /** True once every real problem has an agent assigned. */
  allBugsAssigned(): boolean {
    let n = 0;
    for (const asg of this.assignments.values()) if (!asg.malicious) n++;
    return n === this.round.bugCount;
  }

  summary(): RoundSummary {
    let timeMs = 0;
    const solvedBy = this.round.team.map(() => 0);
    let maliciousTrapped = 0;
    for (const asg of this.assignments.values()) {
      if (asg.malicious) {
        maliciousTrapped++;
      } else {
        solvedBy[asg.agent]++;
        timeMs = Math.max(timeMs, asg.solvedAt);
      }
    }
    const complete = this.allBugsAssigned();
    let maliciousIgnored = 0;
    for (const task of this.round.tasks) {
      if (task.kind === 'malicious' && !this.assignments.has(task.id) && task.spawnAt <= timeMs) maliciousIgnored++;
    }
    return { complete, timeMs, solvedBy, maliciousTrapped, maliciousIgnored };
  }
}

// ---------------------------------------------------------------------------
// Verification (used by the server)
// ---------------------------------------------------------------------------

export type VerifyResult = { ok: true; summary: RoundSummary; round: Round } | { ok: false; error: string };

/** Replays all moves under the same rules and computes the time. */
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
  const summary = state.summary();
  if (!summary.complete) {
    const solved = summary.solvedBy.reduce((s, n) => s + n, 0);
    return { ok: false, error: `Round not finished: only ${solved} of ${round.bugCount} bugs were solved.` };
  }
  return { ok: true, summary, round };
}
