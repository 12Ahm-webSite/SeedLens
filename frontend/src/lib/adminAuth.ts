import crypto from 'crypto';
import { isRedisConfigured, redisGet, redisSet } from './redis';

const REDIS_PIN_KEY = 'seedlens:admin_pin';
export const ADMIN_MIN_PIN_LENGTH = 4;

export interface AdminConfigValidation {
  configured: boolean;
  source: 'env' | 'redis' | 'none';
  error?: string;
}

export interface AdminVerifyResult {
  authenticated: boolean;
  misconfigured: boolean;
  source: 'env' | 'redis' | 'none';
  error?: string;
}

// Convert Arabic-Indic and Eastern Arabic numerals to ASCII digits (0-9) and trim
export function normalizePin(input: unknown): string {
  if (input === null || input === undefined) return '';
  const str = String(input).trim();
  return str
    .replace(/[٠۰]/g, '0')
    .replace(/[١۱]/g, '1')
    .replace(/[٢۲]/g, '2')
    .replace(/[٣۳]/g, '3')
    .replace(/[٤۴]/g, '4')
    .replace(/[٥۵]/g, '5')
    .replace(/[٦۶]/g, '6')
    .replace(/[٧۷]/g, '7')
    .replace(/[٨۸]/g, '8')
    .replace(/[٩۹]/g, '9');
}

function constantTimeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function resolveAuthoritativePin(): Promise<{
  pin: string | null;
  source: 'env' | 'redis' | 'none';
  error?: string;
}> {
  // 1. Environment variable is the highest-authority configuration.
  //    Redis is NEVER allowed to override an explicit ADMIN_PIN env configuration.
  const rawEnvPin = process.env.ADMIN_PIN;
  if (rawEnvPin !== undefined && rawEnvPin.trim() !== '') {
    const normalizedEnv = normalizePin(rawEnvPin);
    if (normalizedEnv.length < ADMIN_MIN_PIN_LENGTH) {
      return {
        pin: null,
        source: 'env',
        error: `Invalid server admin PIN configuration (minimum ${ADMIN_MIN_PIN_LENGTH} characters required).`,
      };
    }
    return { pin: normalizedEnv, source: 'env' };
  }

  // 2. If ADMIN_PIN is absent in env, allow Redis-backed PIN only when configured.
  if (isRedisConfigured()) {
    const redisPin = await redisGet(REDIS_PIN_KEY);
    if (redisPin && redisPin.trim() !== '') {
      const normalizedRedis = normalizePin(redisPin);
      if (normalizedRedis.length >= ADMIN_MIN_PIN_LENGTH) {
        return { pin: normalizedRedis, source: 'redis' };
      }
      return {
        pin: null,
        source: 'redis',
        error: 'Stored Redis admin PIN configuration is invalid.',
      };
    }
  }

  // 3. No hardcoded or file-based fallback: fail closed.
  return {
    pin: null,
    source: 'none',
    error: 'Admin authentication is not configured on this server (set ADMIN_PIN environment variable).',
  };
}

export async function validateAdminAuthConfig(): Promise<AdminConfigValidation> {
  const resolved = await resolveAuthoritativePin();
  return {
    configured: resolved.pin !== null,
    source: resolved.source,
    ...(resolved.error ? { error: resolved.error } : {}),
  };
}

export async function getAdminPin(): Promise<string | null> {
  const resolved = await resolveAuthoritativePin();
  return resolved.pin;
}

export async function setAdminPin(
  newPin: string
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const normalized = normalizePin(newPin);
  if (!normalized || normalized.length < ADMIN_MIN_PIN_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `PIN must be at least ${ADMIN_MIN_PIN_LENGTH} characters.`,
    };
  }

  // Never allow runtime changes to silently diverge from authoritative env ADMIN_PIN
  if (process.env.ADMIN_PIN !== undefined && process.env.ADMIN_PIN.trim() !== '') {
    return {
      ok: false,
      status: 409,
      error:
        'ADMIN_PIN is locked via server environment configuration. Rotate ADMIN_PIN directly in your hosting environment variables.',
    };
  }

  if (!isRedisConfigured()) {
    return {
      ok: false,
      status: 503,
      error: 'Dynamic PIN updates require Redis storage or server ADMIN_PIN environment configuration.',
    };
  }

  const ok = await redisSet(REDIS_PIN_KEY, normalized);
  return ok
    ? { ok: true }
    : { ok: false, status: 500, error: 'Failed to persist updated admin PIN in Redis.' };
}

export async function verifyAdminPinDetailed(candidatePin: unknown): Promise<AdminVerifyResult> {
  const resolved = await resolveAuthoritativePin();
  if (!resolved.pin) {
    return {
      authenticated: false,
      misconfigured: true,
      source: resolved.source,
      error: resolved.error,
    };
  }

  const normalizedCandidate = normalizePin(candidatePin);
  if (!normalizedCandidate || normalizedCandidate.length < ADMIN_MIN_PIN_LENGTH) {
    return {
      authenticated: false,
      misconfigured: false,
      source: resolved.source,
    };
  }

  return {
    authenticated: constantTimeCompare(resolved.pin, normalizedCandidate),
    misconfigured: false,
    source: resolved.source,
  };
}

export async function verifyAdminPin(candidatePin: unknown): Promise<boolean> {
  const res = await verifyAdminPinDetailed(candidatePin);
  return res.authenticated;
}
