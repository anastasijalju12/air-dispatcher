/**
 * The ONLY module on the client that talks to the network.
 * Also owns the offline queue: results are stored in localStorage first and
 * sent when the connection to the booth server is available.
 */
import {
  ADMIN_PIN_HEADER,
  API_VERSION,
  type AdminCommand,
  type AdminResponse,
  type PublicConfig,
  type ScoreAccepted,
  type ScoreRequest,
  type ScoreResponse,
  type ScreenData,
} from '../../shared/contract';
import { DEFAULT_GAME_SETTINGS } from '../../shared/rules';

const CONFIG_KEY = 'air-dispatcher.config';
const QUEUE_KEY = 'air-dispatcher.queue';
const TIMEOUT_MS = 6000;

export const DEFAULT_CONFIG: PublicConfig = {
  apiVersion: API_VERSION,
  ...DEFAULT_GAME_SETTINGS,
  eventName: 'JetBrains Student Hackathon',
  prize: 'JetBrains swag pack',
  dailyChallenge: false,
  dailySeed: null,
};

class NetworkError extends Error {}

async function request<T>(url: string, init: RequestInit = {}): Promise<{ status: number; data: T }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal, cache: 'no-store' });
    let data: T;
    try {
      data = (await res.json()) as T;
    } catch {
      throw new NetworkError(`Unexpected response (${res.status}).`);
    }
    if (res.status >= 500) throw new NetworkError(`Server error (${res.status}).`);
    return { status: res.status, data };
  } catch (err) {
    if (err instanceof NetworkError) throw err;
    throw new NetworkError((err as Error).message || 'No connection.');
  } finally {
    clearTimeout(timer);
  }
}

function postJson<T>(url: string, body: unknown, headers: Record<string, string> = {}) {
  return request<T>(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked (private mode): nothing else we can do */
  }
}

// --- Config ---------------------------------------------------------------

/** Current config from the server; falls back to the last known one, then to defaults. */
export async function loadConfig(): Promise<{ config: PublicConfig; online: boolean }> {
  try {
    const { data } = await request<PublicConfig>('/api/config');
    if (data && data.apiVersion === API_VERSION) {
      writeStorage(CONFIG_KEY, data);
      return { config: data, online: true };
    }
    return { config: { ...DEFAULT_CONFIG, ...readStorage<Partial<PublicConfig>>(CONFIG_KEY, {}) }, online: true };
  } catch {
    return { config: { ...DEFAULT_CONFIG, ...readStorage<Partial<PublicConfig>>(CONFIG_KEY, {}) }, online: false };
  }
}

// --- Static media -------------------------------------------------------------

/** Downloads a static file (a sound) as raw bytes. No timeout: big music files may take a while on a busy hotspot. */
export async function loadBinary(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new NetworkError(`Could not load ${url} (${res.status}).`);
  return res.arrayBuffer();
}

// --- Screen data ------------------------------------------------------------

export async function loadScreen(): Promise<ScreenData> {
  const { data } = await request<ScreenData>('/api/screen');
  return data;
}

// --- Admin -------------------------------------------------------------------

export async function adminCommand(pin: string, cmd: AdminCommand): Promise<AdminResponse> {
  try {
    const { data } = await postJson<AdminResponse>('/api/admin', cmd, { [ADMIN_PIN_HEADER]: pin });
    return data;
  } catch (err) {
    return { ok: false, code: 'server', error: `No connection to the server. ${(err as Error).message}` };
  }
}

// --- Scores and the offline queue -------------------------------------------

export type SubmitOutcome =
  | { status: 'accepted'; result: ScoreAccepted }
  | { status: 'rejected'; error: string }
  /** Kept on the phone and retried later: no connection, or the booth asked to slow down. */
  | { status: 'queued'; reason: 'offline' | 'rate-limited' };

function readQueue(): ScoreRequest[] {
  return readStorage<ScoreRequest[]>(QUEUE_KEY, []);
}

function writeQueue(queue: ScoreRequest[]): void {
  writeStorage(QUEUE_KEY, queue);
}

export function pendingCount(): number {
  return readQueue().length;
}

async function sendOne(req: ScoreRequest): Promise<SubmitOutcome> {
  try {
    const { data } = await postJson<ScoreResponse>('/api/score', req);
    if (data.ok) return { status: 'accepted', result: data };
    if (data.code === 'rate-limited') return { status: 'queued', reason: 'rate-limited' };
    return { status: 'rejected', error: data.error };
  } catch {
    return { status: 'queued', reason: 'offline' };
  }
}

type Listener = (roundId: string, outcome: SubmitOutcome) => void;
const listeners = new Set<Listener>();
let flushing: Promise<void> | null = null;

/** Tries to send everything in the queue. Accepted and rejected rounds leave the queue. */
export function flushQueue(): Promise<void> {
  if (flushing) return flushing;
  const run = async () => {
    // Yield first, so `flushing` is set before the finally below can clear it.
    await Promise.resolve();
    try {
      for (const req of readQueue()) {
        const outcome = await sendOne(req);
        if (outcome.status === 'queued') break; // still offline: try again later
        writeQueue(readQueue().filter((r) => r.roundId !== req.roundId));
        for (const l of listeners) l(req.roundId, outcome);
      }
    } finally {
      flushing = null;
    }
  };
  flushing = run();
  return flushing;
}

/** Saves the round first (so it survives a closed tab), then tries to send it right away. */
export async function submitScore(req: ScoreRequest): Promise<SubmitOutcome> {
  writeQueue([...readQueue().filter((r) => r.roundId !== req.roundId), req]);
  if (flushing) await flushing;
  const outcome = await sendOne(req);
  if (outcome.status !== 'queued') writeQueue(readQueue().filter((r) => r.roundId !== req.roundId));
  return outcome;
}

/** Calls back whenever a queued round gets sent later. */
export function onQueuedResult(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let syncStarted = false;

/** Retries the queue periodically and when the connection comes back. */
export function startQueueSync(): void {
  if (syncStarted) return;
  syncStarted = true;
  const tryFlush = () => {
    if (pendingCount() > 0) void flushQueue();
  };
  window.addEventListener('online', tryFlush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') tryFlush();
  });
  setInterval(tryFlush, 8000);
  tryFlush();
}
