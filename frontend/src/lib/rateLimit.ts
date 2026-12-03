import { extractClientIp, hashIp } from './geo';
import { isRedisConfigured, redisDel, redisGet, redisIncrWithExpiry } from './redis';

export const ADMIN_AUTH_MAX_ATTEMPTS = 5;
export const ADMIN_AUTH_WINDOW_SECONDS = 15 * 60; // 15 minutes
const MEMORY_MAX_KEYS = 2000;

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();

export interface RateLimitStatus {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  backend: 'redis' | 'memory';
}

function getClientKey(headers: Headers, scope: string): string {
  const ip = extractClientIp(headers);
  const ipDigest = ip ? hashIp(`seedlens-rl:${ip}`) : 'anonymous';
  return `seedlens:rl:${scope}:${ipDigest}`;
}

function pruneMemoryBuckets(now: number): void {
  if (memoryBuckets.size < MEMORY_MAX_KEYS) return;
  for (const [k, v] of memoryBuckets.entries()) {
    if (v.resetAt <= now) {
      memoryBuckets.delete(k);
    }
  }
  if (memoryBuckets.size >= MEMORY_MAX_KEYS) {
    const oldest = memoryBuckets.keys().next().value;
    if (oldest) memoryBuckets.delete(oldest);
  }
}

export async function checkAdminAuthRateLimit(
  headers: Headers,
  scope = 'admin_auth'
): Promise<RateLimitStatus> {
  const key = getClientKey(headers, scope);
  const now = Date.now();

  if (isRedisConfigured()) {
    const rawCount = await redisGet(key);
    const count = rawCount !== null ? Number.parseInt(rawCount, 10) : 0;
    if (Number.isFinite(count) && count >= ADMIN_AUTH_MAX_ATTEMPTS) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: ADMIN_AUTH_WINDOW_SECONDS,
        backend: 'redis',
      };
    }
    if (rawCount !== null || isRedisConfigured()) {
      const mem = memoryBuckets.get(key);
      if (mem && mem.resetAt > now && mem.count >= ADMIN_AUTH_MAX_ATTEMPTS) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((mem.resetAt - now) / 1000)),
          backend: 'memory',
        };
      }
      return {
        allowed: true,
        remaining: Math.max(0, ADMIN_AUTH_MAX_ATTEMPTS - (Number.isFinite(count) ? count : 0)),
        retryAfterSeconds: 0,
        backend: 'redis',
      };
    }
  }

  const entry = memoryBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    if (entry) memoryBuckets.delete(key);
    return {
      allowed: true,
      remaining: ADMIN_AUTH_MAX_ATTEMPTS,
      retryAfterSeconds: 0,
      backend: 'memory',
    };
  }

  const allowed = entry.count < ADMIN_AUTH_MAX_ATTEMPTS;
  return {
    allowed,
    remaining: Math.max(0, ADMIN_AUTH_MAX_ATTEMPTS - entry.count),
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    backend: 'memory',
  };
}

export async function recordAdminAuthFailure(
  headers: Headers,
  scope = 'admin_auth'
): Promise<RateLimitStatus> {
  const key = getClientKey(headers, scope);
  const now = Date.now();

  // Always update in-memory fallback as well (handles Redis outages seamlessly)
  pruneMemoryBuckets(now);
  const currentMem = memoryBuckets.get(key);
  const nextMem: MemoryBucket =
    !currentMem || currentMem.resetAt <= now
      ? { count: 1, resetAt: now + ADMIN_AUTH_WINDOW_SECONDS * 1000 }
      : { count: currentMem.count + 1, resetAt: currentMem.resetAt };
  memoryBuckets.set(key, nextMem);

  if (isRedisConfigured()) {
    const res = await redisIncrWithExpiry(key, ADMIN_AUTH_WINDOW_SECONDS);
    if (res) {
      const allowed = res.count < ADMIN_AUTH_MAX_ATTEMPTS;
      return {
        allowed,
        remaining: Math.max(0, ADMIN_AUTH_MAX_ATTEMPTS - res.count),
        retryAfterSeconds: allowed ? 0 : Math.max(1, res.ttl || ADMIN_AUTH_WINDOW_SECONDS),
        backend: 'redis',
      };
    }
  }

  const allowed = nextMem.count < ADMIN_AUTH_MAX_ATTEMPTS;
  return {
    allowed,
    remaining: Math.max(0, ADMIN_AUTH_MAX_ATTEMPTS - nextMem.count),
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((nextMem.resetAt - now) / 1000)),
    backend: 'memory',
  };
}

export async function clearAdminAuthFailures(
  headers: Headers,
  scope = 'admin_auth'
): Promise<void> {
  const key = getClientKey(headers, scope);
  memoryBuckets.delete(key);
  if (isRedisConfigured()) {
    await redisDel(key);
  }
}

export function __resetMemoryRateLimiterForTests(): void {
  memoryBuckets.clear();
}

export interface PublicRateLimitOptions {
  scope: 'public_track' | 'public_analyze' | 'public_find';
  maxRequests: number;
  windowSeconds: number;
}

/**
 * Consumes 1 request token for a public endpoint per hashed client IP.
 * Short-circuits in memory if already exceeded so bot floods cannot burn Upstash Redis quota.
 */
export async function consumePublicRateLimit(
  headers: Headers,
  { scope, maxRequests, windowSeconds }: PublicRateLimitOptions
): Promise<RateLimitStatus> {
  const key = getClientKey(headers, scope);
  const now = Date.now();

  const existingMem = memoryBuckets.get(key);
  if (existingMem && existingMem.resetAt > now && existingMem.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existingMem.resetAt - now) / 1000)),
      backend: 'memory',
    };
  }

  pruneMemoryBuckets(now);
  const nextMem: MemoryBucket =
    !existingMem || existingMem.resetAt <= now
      ? { count: 1, resetAt: now + windowSeconds * 1000 }
      : { count: existingMem.count + 1, resetAt: existingMem.resetAt };
  memoryBuckets.set(key, nextMem);

  if (isRedisConfigured()) {
    const res = await redisIncrWithExpiry(key, windowSeconds);
    if (res) {
      const allowed = res.count <= maxRequests;
      if (!allowed) {
        memoryBuckets.set(key, {
          count: Math.max(nextMem.count, res.count),
          resetAt: now + Math.max(1, res.ttl || windowSeconds) * 1000,
        });
      }
      return {
        allowed,
        remaining: Math.max(0, maxRequests - res.count),
        retryAfterSeconds: allowed ? 0 : Math.max(1, res.ttl || windowSeconds),
        backend: 'redis',
      };
    }
  }

  const allowed = nextMem.count <= maxRequests;
  return {
    allowed,
    remaining: Math.max(0, maxRequests - nextMem.count),
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((nextMem.resetAt - now) / 1000)),
    backend: 'memory',
  };
}
