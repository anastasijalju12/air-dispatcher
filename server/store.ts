/**
 * Event-sourced server state. There is no database: every change is appended
 * as one JSON line to data/events.jsonl, and on start the state is rebuilt by
 * replaying that file. "New day" archives the log instead of deleting it.
 *
 * State changes ONLY through `append(event)`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import type { AdminSettings, ScoreEntry } from '../shared/contract';
import { nicknameKey, SCORE_MODE } from '../shared/contract';
import { compareScores, DEFAULT_GAME_SETTINGS, sanitizeGameSettings, type GameSettings } from '../shared/rules';

export interface ServerSettings extends AdminSettings {
  dailySeed: number | null;
}

export type StoreEvent =
  | { type: 'score'; at: number; entry: ScoreEntry }
  | { type: 'settings'; at: number; settings: ServerSettings }
  | { type: 'remove'; at: number; roundId: string }
  | { type: 'newDay'; at: number };

export const DEFAULT_SETTINGS: ServerSettings = {
  ...DEFAULT_GAME_SETTINGS,
  eventName: 'JetBrains Student Hackathon',
  prize: 'JetBrains swag pack',
  dailyChallenge: false,
  dailySeed: null,
};

export function newSeed(): number {
  return randomInt(0, 2 ** 32 - 1);
}

export function cleanSettings(input: Partial<ServerSettings>, base: ServerSettings): ServerSettings {
  const text = (v: unknown, fallback: string, max: number) =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback;
  // Missing (or old, unknown) game fields keep the current value.
  const pick = <K extends keyof GameSettings>(k: K) => (typeof input[k] === 'number' ? input[k] : base[k]);
  const game = sanitizeGameSettings({
    fuseMs: pick('fuseMs'),
    startIntervalMs: pick('startIntervalMs'),
    minIntervalMs: pick('minIntervalMs'),
    rampPercent: pick('rampPercent'),
    maliciousPercent: pick('maliciousPercent'),
    solveSpreadPercent: pick('solveSpreadPercent'),
  });
  const dailyChallenge = typeof input.dailyChallenge === 'boolean' ? input.dailyChallenge : base.dailyChallenge;
  let dailySeed = input.dailySeed !== undefined ? input.dailySeed : base.dailySeed;
  if (dailyChallenge && (dailySeed === null || dailySeed === undefined)) dailySeed = newSeed();
  return {
    ...game,
    eventName: text(input.eventName, base.eventName, 60),
    prize: text(input.prize, base.prize, 80),
    dailyChallenge,
    dailySeed: dailySeed ?? null,
  };
}

export class EventStore {
  readonly dir: string;
  readonly file: string;
  settings: ServerSettings = { ...DEFAULT_SETTINGS };
  /** All accepted rounds of the current day, by roundId, in arrival order. */
  readonly scores = new Map<string, ScoreEntry>();
  readonly removed = new Set<string>();
  /** Lines in the log that could not be parsed (e.g. cut off by a crash). */
  skippedLines = 0;

  constructor(dir: string) {
    this.dir = dir;
    this.file = path.join(dir, 'events.jsonl');
    fs.mkdirSync(path.join(dir, 'archive'), { recursive: true });
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.file)) {
      this.append({ type: 'settings', at: Date.now(), settings: { ...DEFAULT_SETTINGS } });
      return;
    }
    const lines = fs.readFileSync(this.file, 'utf8').split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        this.apply(JSON.parse(line) as StoreEvent);
      } catch {
        this.skippedLines++;
      }
    }
  }

  private apply(ev: StoreEvent): void {
    switch (ev.type) {
      case 'score':
        if (!this.scores.has(ev.entry.roundId)) this.scores.set(ev.entry.roundId, ev.entry);
        break;
      case 'settings':
        this.settings = cleanSettings(ev.settings, DEFAULT_SETTINGS);
        break;
      case 'remove':
        this.removed.add(ev.roundId);
        break;
      case 'newDay':
        this.scores.clear();
        this.removed.clear();
        break;
    }
  }

  /** The only way to change server state: write the event to disk, then apply it. */
  append(ev: StoreEvent): void {
    fs.appendFileSync(this.file, JSON.stringify(ev) + '\n', 'utf8');
    this.apply(ev);
  }

  /** Archives the current log and starts an empty day (settings are kept, daily seed renewed). */
  newDay(): void {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    if (fs.existsSync(this.file)) fs.renameSync(this.file, path.join(this.dir, 'archive', `events-${stamp}.jsonl`));
    const settings = { ...this.settings, dailySeed: this.settings.dailyChallenge ? newSeed() : null };
    this.append({ type: 'newDay', at: Date.now() });
    this.append({ type: 'settings', at: Date.now(), settings });
  }

  hasRound(roundId: string): boolean {
    return this.scores.has(roundId);
  }

  /**
   * Accepted, not removed rounds of the current game mode, in arrival order.
   * Results from the old fixed-round game stay in the log but are not shown.
   */
  activeScores(): ScoreEntry[] {
    return [...this.scores.values()].filter((e) => e.mode === SCORE_MODE && !this.removed.has(e.roundId));
  }

  /** Best round per nickname (case-insensitive): most bugs first, then the earliest last solve. */
  leaderboard(): ScoreEntry[] {
    const best = new Map<string, ScoreEntry>();
    for (const e of this.activeScores()) {
      const key = nicknameKey(e.nickname);
      const cur = best.get(key);
      if (!cur || compareScores(e, cur) < 0) best.set(key, e);
    }
    return [...best.values()].sort((a, b) => compareScores(a, b) || a.at - b.at);
  }

  recent(n: number): ScoreEntry[] {
    return this.activeScores().slice(-n).reverse();
  }

  stats() {
    const active = this.activeScores();
    const totalSolved = active.reduce((s, e) => s + e.solved, 0);
    return {
      rounds: active.length,
      players: new Set(active.map((e) => nicknameKey(e.nickname))).size,
      totalTimeMs: active.reduce((s, e) => s + e.durationMs, 0),
      avgSolved: active.length ? Math.round((totalSolved / active.length) * 10) / 10 : 0,
      bestSolved: active.length ? Math.max(...active.map((e) => e.solved)) : null,
    };
  }
}
