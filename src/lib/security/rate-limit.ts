export interface RateResult { allowed: boolean; remaining: number; retryAfterSec: number }
export interface RateLimiter { hit(key: string, limit: number, windowSec: number): Promise<RateResult> }

/** Fixed-window counter in memory (single instance / tests). */
export class MemoryRateLimiter implements RateLimiter {
  private m = new Map<string, { n: number; resetAt: number }>();
  private now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }
  async hit(key: string, limit: number, windowSec: number): Promise<RateResult> {
    const t = this.now();
    let e = this.m.get(key);
    if (!e || e.resetAt <= t) { e = { n: 0, resetAt: t + windowSec * 1000 }; this.m.set(key, e); }
    e.n++;
    return { allowed: e.n <= limit, remaining: Math.max(0, limit - e.n), retryAfterSec: Math.ceil((e.resetAt - t) / 1000) };
  }
}

/** Minimal surface of ioredis that we use. */
export interface RedisLike { incr(k: string): Promise<number>; expire(k: string, s: number): Promise<number>; ttl(k: string): Promise<number> }

export class RedisRateLimiter implements RateLimiter {
  private r: RedisLike;
  private prefix: string;
  constructor(r: RedisLike, prefix = "rl:") { this.r = r; this.prefix = prefix; }
  async hit(key: string, limit: number, windowSec: number): Promise<RateResult> {
    const k = this.prefix + key;
    const n = await this.r.incr(k);
    if (n === 1) await this.r.expire(k, windowSec);
    const ttl = await this.r.ttl(k);
    return { allowed: n <= limit, remaining: Math.max(0, limit - n), retryAfterSec: ttl > 0 ? ttl : windowSec };
  }
}
