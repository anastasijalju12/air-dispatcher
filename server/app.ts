/**
 * HTTP server: JSON API + static files of the built web client.
 * Built only on node:http (no framework, no WebSocket).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import {
  ADMIN_PIN_HEADER,
  API_VERSION,
  isValidRoundId,
  nicknameKey,
  OLD_VERSION_MESSAGE,
  SCORE_MODE,
  SETTINGS_CHANGED_MESSAGE,
  type AdminCommand,
  type AdminState,
  type ApiError,
  type ErrorCode,
  type PublicConfig,
  type ScoreAccepted,
  type ScoreEntry,
  type ScoreRequest,
  type ScreenData,
} from '../shared/contract';
import { isValidSeed, sameGameSettings, sanitizeGameSettings, verifyRound } from '../shared/rules';
import { checkNickname } from './moderation';
import {
  AdminLockout,
  DEFAULT_LOCKOUT,
  DEFAULT_SCORE_LIMIT,
  isLoopback,
  normalizeIp,
  pinMatches,
  ScoreLimiter,
  type Clock,
  type LockoutOptions,
  type ScoreLimitOptions,
} from './limits';
import { cleanSettings, EventStore } from './store';

export interface AppOptions {
  dataDir: string;
  /** Folder with the built web client (dist/web). */
  staticDir: string;
  adminPin: string;
  /** Base URL phones use, e.g. http://192.168.1.20:8080 */
  publicUrl: string;
  /** Base URL for the play page if different (vite dev server). */
  playBaseUrl?: string;
  /** Requests from this laptop itself (127.0.0.1) skip the rate limits. Default true. */
  trustLoopback?: boolean;
  lockout?: LockoutOptions;
  scoreLimit?: ScoreLimitOptions;
  now?: Clock;
}

export interface App {
  server: http.Server;
  store: EventStore;
  playUrl: string;
}

const MAX_BODY = 256 * 1024;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(data),
  });
  res.end(data);
}

function sendError(res: http.ServerResponse, status: number, code: ErrorCode, error: string): void {
  const body: ApiError = { ok: false, code, error };
  sendJson(res, status, body);
}

async function readJson(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'bad-request', 'Request is too large.');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
  } catch {
    throw new HttpError(400, 'bad-request', 'Request is not valid JSON.');
  }
}

export function createApp(options: AppOptions): App {
  const store = new EventStore(options.dataDir);
  const playUrl = `${(options.playBaseUrl ?? options.publicUrl).replace(/\/$/, '')}/play`;
  let qrSvg: string | null = null;
  const now = options.now ?? Date.now;
  const lockout = new AdminLockout(options.lockout ?? DEFAULT_LOCKOUT, now);
  const scoreLimiter = new ScoreLimiter(options.scoreLimit ?? DEFAULT_SCORE_LIMIT, now);
  const trusted = (ip: string) => (options.trustLoopback ?? true) && isLoopback(ip);
  const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60000));

  function publicConfig(): PublicConfig {
    const s = store.settings;
    return {
      apiVersion: API_VERSION,
      eventName: s.eventName,
      prize: s.prize,
      fuseMs: s.fuseMs,
      startIntervalMs: s.startIntervalMs,
      minIntervalMs: s.minIntervalMs,
      rampPercent: s.rampPercent,
      maliciousPercent: s.maliciousPercent,
      solveSpreadPercent: s.solveSpreadPercent,
      dailyChallenge: s.dailyChallenge,
      dailySeed: s.dailyChallenge ? s.dailySeed : null,
    };
  }

  function placement(entry: ScoreEntry, duplicate: boolean): ScoreAccepted {
    const board = store.leaderboard();
    const key = nicknameKey(entry.nickname);
    const index = board.findIndex((e) => nicknameKey(e.nickname) === key);
    return {
      ok: true,
      solved: entry.solved,
      timeMs: entry.timeMs,
      durationMs: entry.durationMs,
      rank: index + 1,
      players: board.length,
      personalBest: index >= 0 && board[index].roundId === entry.roundId,
      duplicate,
    };
  }

  function handleScore(body: unknown, ip: string): ScoreAccepted {
    const req = body as Partial<ScoreRequest> | null;
    if (!req || typeof req !== 'object') throw new HttpError(400, 'bad-request', 'Missing round data.');
    if (req.apiVersion !== API_VERSION) throw new HttpError(409, 'old-version', OLD_VERSION_MESSAGE);
    if (!isValidRoundId(req.roundId)) throw new HttpError(400, 'bad-request', 'Invalid round id.');

    // The same round is never counted twice: answer with the stored result.
    const existing = store.scores.get(req.roundId);
    if (existing) return placement(existing, true);

    // Anti-spam: a few results back to back are fine (offline queue), then one per ~20 s.
    if (!trusted(ip)) {
      const waitMs = scoreLimiter.take(ip);
      if (waitMs > 0) {
        throw new HttpError(429, 'rate-limited', `Too many results from this device. Trying again in ${Math.ceil(waitMs / 1000)} s.`);
      }
    }

    const nick = checkNickname(req.nickname);
    if (!nick.ok) throw new HttpError(422, 'nickname', nick.error);
    if (!isValidSeed(req.seed)) throw new HttpError(400, 'bad-request', 'Invalid seed.');
    if (!Array.isArray(req.moves)) throw new HttpError(400, 'bad-request', 'Missing list of moves.');

    // Settings must match the ones the server uses now.
    const current = store.settings;
    const sent = sanitizeGameSettings(req.settings);
    if (!req.settings || !sameGameSettings(sent, current) || !sameGameSettings(sent, req.settings)) {
      throw new HttpError(409, 'settings-changed', SETTINGS_CHANGED_MESSAGE);
    }
    if (Boolean(req.dailyChallenge) !== current.dailyChallenge) {
      throw new HttpError(409, 'settings-changed', SETTINGS_CHANGED_MESSAGE);
    }
    if (current.dailyChallenge && req.seed !== current.dailySeed) {
      throw new HttpError(409, 'settings-changed', SETTINGS_CHANGED_MESSAGE);
    }

    // Never trust the phone: replay every move and compute the score here.
    const result = verifyRound(req.seed, current, req.moves);
    if (!result.ok) throw new HttpError(422, 'invalid-round', `Result rejected. ${result.error}`);

    const entry: ScoreEntry = {
      mode: SCORE_MODE,
      roundId: req.roundId,
      nickname: nick.nickname,
      solved: result.summary.solved,
      timeMs: result.summary.timeMs,
      durationMs: result.summary.durationMs,
      team: result.round.team.map((m) => ({ id: m.id })),
      at: Date.now(),
      maliciousTrapped: result.summary.maliciousTrapped,
      maliciousIgnored: result.summary.maliciousIgnored,
    };
    store.append({ type: 'score', at: entry.at, entry });
    return placement(entry, false);
  }

  function screenData(): ScreenData {
    const s = store.settings;
    const stats = store.stats();
    return {
      ok: true,
      eventName: s.eventName,
      prize: s.prize,
      playUrl,
      leaderboard: store.leaderboard().slice(0, 10),
      recent: store.recent(6),
      stats: { rounds: stats.rounds, players: stats.players, totalTimeMs: stats.totalTimeMs },
    };
  }

  function adminState(): AdminState {
    const stats = store.stats();
    return {
      ok: true,
      settings: { ...store.settings },
      stats: { rounds: stats.rounds, players: stats.players, avgSolved: stats.avgSolved, bestSolved: stats.bestSolved },
      scores: store.activeScores().reverse(),
      playUrl,
      screenUrl: `${options.publicUrl.replace(/\/$/, '')}/screen`,
    };
  }

  function handleAdmin(req: http.IncomingMessage, body: unknown, ip: string): AdminState {
    const isTrusted = trusted(ip);
    if (!isTrusted) {
      const status = lockout.check(ip);
      if (status.locked) {
        throw new HttpError(429, 'rate-limited', `Too many wrong PINs. Try again in ${minutes(status.retryInMs)} min.`);
      }
    }
    if (!pinMatches(req.headers[ADMIN_PIN_HEADER], options.adminPin)) {
      if (isTrusted) throw new HttpError(401, 'unauthorized', 'Wrong PIN.');
      const status = lockout.fail(ip);
      if (status.locked) {
        throw new HttpError(429, 'rate-limited', `Too many wrong PINs. Admin is locked for ${minutes(status.retryInMs)} min.`);
      }
      throw new HttpError(401, 'unauthorized', `Wrong PIN. ${status.attemptsLeft} attempt${status.attemptsLeft === 1 ? '' : 's'} left.`);
    }
    if (!isTrusted) lockout.succeed(ip);
    const cmd = body as AdminCommand | null;
    if (!cmd || typeof cmd !== 'object') throw new HttpError(400, 'bad-request', 'Missing command.');
    switch (cmd.cmd) {
      case 'state':
        break;
      case 'settings': {
        const input = { ...(cmd.settings ?? {}) } as Record<string, unknown>;
        delete input.dailySeed; // the daily seed is chosen by the server
        const settings = cleanSettings(input, store.settings);
        store.append({ type: 'settings', at: Date.now(), settings });
        break;
      }
      case 'remove':
        if (!store.hasRound(cmd.roundId)) throw new HttpError(404, 'not-found', 'No such result.');
        store.append({ type: 'remove', at: Date.now(), roundId: cmd.roundId });
        break;
      case 'newDay':
        store.newDay();
        break;
      default:
        throw new HttpError(400, 'bad-request', 'Unknown command.');
    }
    return adminState();
  }

  function serveStatic(urlPath: string, res: http.ServerResponse): void {
    let rel = decodeURIComponent(urlPath);
    if (rel === '/' || rel === '') rel = '/index.html';
    else if (/^\/(play|screen|admin)\/?$/.test(rel)) rel = `/${rel.replace(/\//g, '')}/index.html`;
    const root = path.resolve(options.staticDir);
    const file = path.resolve(root, '.' + rel);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        if (!fs.existsSync(path.join(root, 'index.html'))) {
          res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('The web client is not built yet. Run "npm run build" (or "npm start").');
          return;
        }
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        'content-type': MIME[ext] ?? 'application/octet-stream',
        'cache-control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      res.end(data);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = `${req.method} ${url.pathname}`;
    const ip = normalizeIp(req.socket.remoteAddress);
    try {
      switch (route) {
        case 'GET /api/config':
          return sendJson(res, 200, publicConfig());
        case 'GET /api/screen':
          return sendJson(res, 200, screenData());
        case 'POST /api/score':
          return sendJson(res, 200, handleScore(await readJson(req), ip));
        case 'POST /api/admin':
          return sendJson(res, 200, handleAdmin(req, await readJson(req), ip));
        case 'GET /api/qr.svg': {
          qrSvg ??= await QRCode.toString(playUrl, {
            type: 'svg',
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark: '#0b0b12', light: '#ffffff' },
          });
          res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-cache' });
          return void res.end(qrSvg);
        }
        case 'GET /api/health':
          return sendJson(res, 200, { ok: true, apiVersion: API_VERSION });
      }
      if (url.pathname.startsWith('/api/')) return sendError(res, 404, 'not-found', 'Unknown API endpoint.');
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendError(res, 405, 'bad-request', 'Method not allowed.');
      serveStatic(url.pathname, res);
    } catch (err) {
      if (err instanceof HttpError) return sendError(res, err.status, err.code, err.message);
      console.error(err);
      sendError(res, 500, 'server', 'Server error.');
    }
  });

  return { server, store, playUrl };
}
