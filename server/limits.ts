/**
 * Abuse protection, kept in memory (a restart clears it, which is fine for a booth):
 *  - AdminLockout: locks an IP after too many wrong admin PINs, plus a global cap
 *    against an attacker who keeps changing IP addresses.
 *  - ScoreLimiter: token bucket per IP for new score submissions.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

export type Clock = () => number;

/** Compares two PINs in constant time (no early exit that leaks how many characters matched). */
export function pinMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export function normalizeIp(ip: string | undefined): string {
  if (!ip) return 'unknown';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

export function isLoopback(ip: string): boolean {
  return ip === '127.0.0.1' || ip === '::1' || ip.startsWith('127.');
}

export interface LockoutOptions {
  /** Wrong PINs per IP before that IP is locked. */
  maxFailures: number;
  /** How long a lock lasts (ms). */
  lockMs: number;
  /** Failures older than this are forgotten (ms). */
  windowMs: number;
  /** Wrong PINs from all IPs together before every non-trusted IP is locked. */
  globalMaxFailures: number;
}

export const DEFAULT_LOCKOUT: LockoutOptions = {
  maxFailures: 5,
  lockMs: 5 * 60 * 1000,
  windowMs: 15 * 60 * 1000,
  globalMaxFailures: 30,
};

export type LockStatus = { locked: false; attemptsLeft: number } | { locked: true; retryInMs: number };

export class AdminLockout {
  private readonly failures = new Map<string, number[]>();
  private readonly lockedUntil = new Map<string, number>();
  private globalFailures: number[] = [];
  private globalLockedUntil = 0;

  constructor(
    private readonly opts: LockoutOptions = DEFAULT_LOCKOUT,
    private readonly now: Clock = Date.now,
  ) {}

  /** Is this IP allowed to try a PIN right now? */
  check(ip: string): LockStatus {
    const t = this.now();
    const until = Math.max(this.lockedUntil.get(ip) ?? 0, this.globalLockedUntil);
    if (t < until) return { locked: true, retryInMs: until - t };
    const recent = this.recent(ip, t);
    return { locked: false, attemptsLeft: this.opts.maxFailures - recent.length };
  }

  /** Records a wrong PIN and returns the new status. */
  fail(ip: string): LockStatus {
    const t = this.now();
    const recent = this.recent(ip, t);
    recent.push(t);
    this.failures.set(ip, recent);
    if (recent.length >= this.opts.maxFailures) {
      this.lockedUntil.set(ip, t + this.opts.lockMs);
      this.failures.delete(ip);
    }
    this.globalFailures = this.globalFailures.filter((f) => t - f < this.opts.windowMs);
    this.globalFailures.push(t);
    if (this.globalFailures.length >= this.opts.globalMaxFailures) {
      this.globalLockedUntil = t + this.opts.lockMs;
      this.globalFailures = [];
    }
    this.prune(t);
    return this.check(ip);
  }

  /** A correct PIN clears this IP's failures. */
  succeed(ip: string): void {
    this.failures.delete(ip);
  }

  private recent(ip: string, t: number): number[] {
    return (this.failures.get(ip) ?? []).filter((f) => t - f < this.opts.windowMs);
  }

  private prune(t: number): void {
    if (this.failures.size + this.lockedUntil.size < 1000) return;
    for (const [ip, list] of this.failures) if (!list.some((f) => t - f < this.opts.windowMs)) this.failures.delete(ip);
    for (const [ip, until] of this.lockedUntil) if (until <= t) this.lockedUntil.delete(ip);
  }
}

export interface ScoreLimitOptions {
  /** Submissions an IP can send back to back (e.g. a phone flushing its offline queue). */
  burst: number;
  /** One more submission is allowed every this many ms. A round takes at least ~30 s. */
  refillMs: number;
}

export const DEFAULT_SCORE_LIMIT: ScoreLimitOptions = { burst: 3, refillMs: 20_000 };

export class ScoreLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();

  constructor(
    private readonly opts: ScoreLimitOptions = DEFAULT_SCORE_LIMIT,
    private readonly now: Clock = Date.now,
  ) {}

  /** Takes one token. Returns 0 when allowed, otherwise ms until the next token. */
  take(ip: string): number {
    const t = this.now();
    const b = this.buckets.get(ip) ?? { tokens: this.opts.burst, at: t };
    const refilled = Math.min(this.opts.burst, b.tokens + (t - b.at) / this.opts.refillMs);
    if (refilled < 1) {
      this.buckets.set(ip, { tokens: refilled, at: t });
      return Math.ceil((1 - refilled) * this.opts.refillMs);
    }
    this.buckets.set(ip, { tokens: refilled - 1, at: t });
    if (this.buckets.size > 5000) {
      for (const [key, v] of this.buckets) if (t - v.at > this.opts.refillMs * this.opts.burst) this.buckets.delete(key);
    }
    return 0;
  }
}
