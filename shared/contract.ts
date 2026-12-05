/**
 * API contract between the phone, the big screen, the admin page and the server.
 * Changing anything here requires human approval (see AGENTS.md) and a bump of API_VERSION.
 */
import type { AgentId, GameSettings, Move } from './rules';

export const API_VERSION = 6;

export const ADMIN_PIN_HEADER = 'x-admin-pin';

export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 16;

export type ErrorCode =
  | 'bad-request'
  | 'old-version'
  | 'settings-changed'
  | 'nickname'
  | 'invalid-round'
  | 'unauthorized'
  | 'rate-limited'
  | 'not-found'
  | 'server';

export interface ApiError {
  ok: false;
  code: ErrorCode;
  error: string;
}

export const OLD_VERSION_MESSAGE = 'Old game version. Refresh the page.';
export const SETTINGS_CHANGED_MESSAGE = 'The game settings changed during your round. Please play a new round.';

// --- GET /api/config -------------------------------------------------------

export interface PublicConfig extends GameSettings {
  apiVersion: number;
  eventName: string;
  prize: string;
  dailyChallenge: boolean;
  /** Seed everyone gets when the daily challenge is on. */
  dailySeed: number | null;
}

// --- POST /api/score -------------------------------------------------------

export interface ScoreRequest {
  apiVersion: number;
  /** Unique per round; the server never counts the same id twice. */
  roundId: string;
  nickname: string;
  seed: number;
  settings: GameSettings;
  dailyChallenge: boolean;
  moves: Move[];
  /** What the phone showed. Informational only: the server computes its own score. */
  clientSolved: number;
  clientTimeMs: number;
}

export interface ScoreAccepted {
  ok: true;
  /** Score computed by the server: bugs solved before the first explosion. */
  solved: number;
  /** Tiebreaker computed by the server: when the last counted bug was solved (ms). */
  timeMs: number;
  /** How long the round lasted (ms). */
  durationMs: number;
  /** Rank of this nickname on today's leaderboard (1 = first). */
  rank: number;
  /** Number of players (distinct nicknames) today. */
  players: number;
  /** True when this round is the nickname's best result today. */
  personalBest: boolean;
  /** True when the same roundId had already been accepted. */
  duplicate: boolean;
}

export type ScoreResponse = ScoreAccepted | ApiError;

// --- GET /api/screen -------------------------------------------------------

export interface TeamSlot {
  id: AgentId;
}

/** Scoring mode of a stored result. Results without it are from the old fixed-round game and are not shown. */
export const SCORE_MODE = 'endless';

export interface ScoreEntry {
  mode: typeof SCORE_MODE;
  roundId: string;
  nickname: string;
  /** Bugs solved: the score. */
  solved: number;
  /** Tiebreaker: when the last counted bug was solved (ms). */
  timeMs: number;
  /** How long the round lasted (ms). */
  durationMs: number;
  team: TeamSlot[];
  /** Unix ms when the server accepted it. */
  at: number;
  maliciousTrapped: number;
  maliciousIgnored: number;
}

export interface ScreenStats {
  rounds: number;
  players: number;
  /** Sum of all round lengths (total play time), ms. */
  totalTimeMs: number;
}

export interface ScreenData {
  ok: true;
  eventName: string;
  prize: string;
  playUrl: string;
  /** Best result per nickname (most bugs, then earliest last solve), top 10. */
  leaderboard: ScoreEntry[];
  /** Latest accepted rounds, newest first. */
  recent: ScoreEntry[];
  stats: ScreenStats;
}

// --- POST /api/admin -------------------------------------------------------

export interface AdminSettings extends GameSettings {
  eventName: string;
  prize: string;
  dailyChallenge: boolean;
}

export type AdminCommand =
  | { cmd: 'state' }
  | { cmd: 'settings'; settings: Partial<AdminSettings> }
  | { cmd: 'remove'; roundId: string }
  | { cmd: 'newDay' };

export interface AdminState {
  ok: true;
  settings: AdminSettings & { dailySeed: number | null };
  stats: { rounds: number; players: number; avgSolved: number; bestSolved: number | null };
  /** All accepted rounds today, newest first. */
  scores: ScoreEntry[];
  playUrl: string;
  screenUrl: string;
}

export type AdminResponse = AdminState | ApiError;

// --- Helpers shared by client and server ----------------------------------

export function normalizeNickname(nickname: string): string {
  return nickname.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Leaderboard key: nicknames are compared without case. */
export function nicknameKey(nickname: string): string {
  return normalizeNickname(nickname).toLocaleLowerCase('en');
}

export function isValidRoundId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(id);
}

/** Formats milliseconds as seconds with one decimal, e.g. 42.3 s. */
export function formatTime(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}
