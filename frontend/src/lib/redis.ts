/**
 * Minimal Upstash / Vercel KV REST client using native fetch (zero extra dependencies).
 * Falls back cleanly to null/false when Redis env vars are absent or unreachable.
 */

function getRedisConfig(): { url: string; token: string } | null {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  ).replace(/\/+$/, '');
  const token =
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    '';

  if (!url || !token) return null;
  return { url, token };
}

export function isRedisConfigured(): boolean {
  return getRedisConfig() !== null;
}

export async function redisGet(key: string): Promise<string | null> {
  const cfg = getRedisConfig();
  if (!cfg) return null;

  try {
    const res = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: unknown };
    return typeof json?.result === 'string' ? json.result : null;
  } catch {
    return null;
  }
}

export async function redisSet(key: string, value: string): Promise<boolean> {
  const cfg = getRedisConfig();
  if (!cfg) return false;

  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['SET', key, value]),
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function redisDel(key: string): Promise<boolean> {
  const cfg = getRedisConfig();
  if (!cfg) return false;

  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['DEL', key]),
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Atomically increments a counter in Redis and ensures an expiration TTL is set.
 * Returns null if Redis is unconfigured or unreachable so callers can fail safely.
 */
export async function redisIncrWithExpiry(
  key: string,
  ttlSeconds: number
): Promise<{ count: number; ttl: number } | null> {
  const cfg = getRedisConfig();
  if (!cfg) return null;

  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', key],
        ['TTL', key],
      ]),
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const results = (await res.json()) as { result?: number }[];
    const count = Number(results?.[0]?.result ?? 0);
    let ttl = Number(results?.[1]?.result ?? -1);

    if (ttl < 0) {
      await fetch(cfg.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(['EXPIRE', key, String(ttlSeconds)]),
        cache: 'no-store',
        signal: AbortSignal.timeout(3500),
      });
      ttl = ttlSeconds;
    }

    return { count, ttl };
  } catch {
    return null;
  }
}

export async function redisHIncrBy(
  hashKey: string,
  increments: Record<string, number>
): Promise<boolean> {
  const cfg = getRedisConfig();
  if (!cfg) return false;

  const entries = Object.entries(increments).filter(([, delta]) => Number.isFinite(delta) && delta !== 0);
  if (entries.length === 0) return true;

  try {
    const commands = entries.map(([field, delta]) => ['HINCRBY', hashKey, field, String(Math.trunc(delta))]);
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function redisHGetAll(hashKey: string): Promise<Record<string, number> | null> {
  const cfg = getRedisConfig();
  if (!cfg) return null;

  try {
    const res = await fetch(`${cfg.url}/hgetall/${encodeURIComponent(hashKey)}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: unknown };
    const arr = json?.result;
    if (!Array.isArray(arr) || arr.length === 0) return null;

    const out: Record<string, number> = {};
    for (let i = 0; i + 1 < arr.length; i += 2) {
      const k = String(arr[i]);
      const v = Number.parseInt(String(arr[i + 1]), 10);
      if (Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return null;
  }
}

export async function redisLPushTrim(
  listKey: string,
  itemJson: string,
  maxItems: number
): Promise<boolean> {
  const cfg = getRedisConfig();
  if (!cfg || maxItems <= 0) return false;

  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['LPUSH', listKey, itemJson],
        ['LTRIM', listKey, '0', String(maxItems - 1)],
      ]),
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function redisLRange(
  listKey: string,
  maxItems: number
): Promise<string[] | null> {
  const cfg = getRedisConfig();
  if (!cfg || maxItems <= 0) return null;

  try {
    const res = await fetch(
      `${cfg.url}/lrange/${encodeURIComponent(listKey)}/0/${maxItems - 1}`,
      {
        headers: { Authorization: `Bearer ${cfg.token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(3500),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: unknown };
    if (!Array.isArray(json?.result)) return null;
    return json.result.map((v) => String(v));
  } catch {
    return null;
  }
}
