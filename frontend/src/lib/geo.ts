import crypto from 'crypto';

export interface GeoInfo {
  country: string;
  city?: string;
  ipHash?: string;
}

const geoCache = new Map<string, { country: string; city?: string }>();

export function extractClientIp(headers: Headers): string {
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return (
    headers.get('x-real-ip')?.trim() ||
    headers.get('cf-connecting-ip')?.trim() ||
    ''
  );
}

export function hashIp(ip: string): string {
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

export function isPrivateIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '').trim().toLowerCase();
  if (!clean) return true;
  if (clean === '::1' || clean === 'localhost' || clean.startsWith('127.')) return true;
  if (clean.startsWith('10.') || clean.startsWith('192.168.')) return true;
  if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)) return true;
  return false;
}

function safeDecodeCity(raw: string | null): string | undefined {
  if (!raw) return undefined;
  try {
    const decoded = decodeURIComponent(raw).trim();
    return decoded ? decoded.slice(0, 40) : undefined;
  } catch {
    const trimmed = raw.trim();
    return trimmed ? trimmed.slice(0, 40) : undefined;
  }
}

export async function resolveGeoFromHeaders(headers: Headers): Promise<GeoInfo> {
  const rawCountry = (
    headers.get('x-vercel-ip-country') ||
    headers.get('cf-ipcountry') ||
    ''
  )
    .trim()
    .toUpperCase();

  const headerCity = safeDecodeCity(headers.get('x-vercel-ip-city'));
  const ip = extractClientIp(headers);
  const ipHash = ip ? hashIp(ip) : undefined;

  if (/^[A-Z]{2}$/.test(rawCountry) && rawCountry !== 'XX' && rawCountry !== 'T1') {
    return { country: rawCountry, city: headerCity, ipHash };
  }

  if (!ip || isPrivateIp(ip)) {
    return { country: 'LOCAL', city: 'Localhost', ipHash };
  }

  if (ipHash && geoCache.has(ipHash)) {
    return { ...geoCache.get(ipHash)!, ipHash };
  }

  // Fallback for non-Vercel hosts with a public IP
  try {
    const res = await fetch(
      `https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country_code,city`,
      { cache: 'no-store', signal: AbortSignal.timeout(1200) }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        success?: boolean;
        country_code?: string;
        city?: string;
      };
      if (json.success && json.country_code && /^[A-Z]{2}$/i.test(json.country_code)) {
        const resolved = {
          country: json.country_code.toUpperCase(),
          city: json.city ? json.city.trim().slice(0, 40) : undefined,
        };
        if (ipHash) {
          if (geoCache.size > 500) geoCache.clear();
          geoCache.set(ipHash, resolved);
        }
        return { ...resolved, ipHash };
      }
    }
  } catch {
    // Non-blocking fallback
  }

  return { country: 'UNKNOWN', city: headerCity, ipHash };
}
