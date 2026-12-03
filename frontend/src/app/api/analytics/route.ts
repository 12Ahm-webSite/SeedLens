import { NextResponse } from 'next/server';
import { getAnalytics, recordAnalyze, recordFind, recordVisit, resetAnalytics } from '@/lib/analytics';
import {
  ADMIN_MIN_PIN_LENGTH,
  normalizePin,
  setAdminPin,
  verifyAdminPinDetailed,
} from '@/lib/adminAuth';
import {
  checkAdminAuthRateLimit,
  clearAdminAuthFailures,
  consumePublicRateLimit,
  recordAdminAuthFailure,
} from '@/lib/rateLimit';
import { parseClientContext, resolveGeoFromHeaders } from '@/lib/geo';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const MAX_BODY_BYTES = 8192;

function hasQueryPin(req: Request): boolean {
  try {
    const url = new URL(req.url);
    return url.searchParams.has('pin') || url.searchParams.has('admin_pin');
  } catch {
    return false;
  }
}

async function authorizeAdminRequest(
  req: Request,
  bodyPinFallback?: unknown
): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  if (hasQueryPin(req)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Authentication PINs in URL query parameters are prohibited. Send x-admin-pin header.',
          authenticated: false,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      ),
    };
  }

  const rlStatus = await checkAdminAuthRateLimit(req.headers, 'admin_auth');
  if (!rlStatus.allowed) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Too many failed authentication attempts. Retry in ${rlStatus.retryAfterSeconds}s.`,
          authenticated: false,
          retryAfterSeconds: rlStatus.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            'Retry-After': String(rlStatus.retryAfterSeconds),
          },
        }
      ),
    };
  }

  const headerPin = req.headers.get('x-admin-pin');
  const candidate = headerPin !== null ? headerPin : bodyPinFallback;
  const auth = await verifyAdminPinDetailed(candidate);

  if (auth.misconfigured) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: auth.error || 'Admin authentication is not configured on the server.',
          authenticated: false,
          misconfigured: true,
        },
        { status: 503, headers: NO_STORE_HEADERS }
      ),
    };
  }

  if (!auth.authenticated) {
    const postFailure = await recordAdminAuthFailure(req.headers, 'admin_auth');
    if (!postFailure.allowed) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: `Too many failed authentication attempts. Retry in ${postFailure.retryAfterSeconds}s.`,
            authenticated: false,
            retryAfterSeconds: postFailure.retryAfterSeconds,
          },
          {
            status: 429,
            headers: {
              ...NO_STORE_HEADERS,
              'Retry-After': String(postFailure.retryAfterSeconds),
            },
          }
        ),
      };
    }

    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Unauthorized: Invalid Admin PIN.',
          authenticated: false,
          remainingAttempts: postFailure.remaining,
        },
        { status: 401, headers: NO_STORE_HEADERS }
      ),
    };
  }

  await clearAdminAuthFailures(req.headers, 'admin_auth');
  return { ok: true };
}

function sanitizeShortText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string' && typeof val !== 'number') return '';
  return String(val).replace(/[\r\n\t]/g, ' ').trim().slice(0, maxLen);
}

export async function GET(req: Request) {
  try {
    const auth = await authorizeAdminRequest(req);
    if (!auth.ok) return auth.response;

    const data = await getAnalytics();
    return NextResponse.json(
      { authenticated: true, data },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    console.error('[Analytics API] GET error:', msg);
    return NextResponse.json(
      { error: 'Internal server error fetching analytics.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: Request) {
  try {
    if (hasQueryPin(req)) {
      return NextResponse.json(
        { error: 'Authentication PINs in URL query parameters are prohibited.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const rawText = await req.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: 'Request payload too large.' },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }

    let body: Record<string, unknown> = {};
    if (rawText.trim()) {
      try {
        const parsed = JSON.parse(rawText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return NextResponse.json(
            { error: 'Request body must be a JSON object.' },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
        body = parsed as Record<string, unknown>;
      } catch {
        return NextResponse.json(
          { error: 'Invalid JSON request body.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
    }

    const action = typeof body.action === 'string' ? body.action.trim() : '';

    if (action === 'verify') {
      const auth = await authorizeAdminRequest(req, body.pin);
      if (!auth.ok) return auth.response;
      return NextResponse.json({ valid: true, authenticated: true }, { headers: NO_STORE_HEADERS });
    }

    if (action === 'change_pin') {
      const auth = await authorizeAdminRequest(req, body.currentPin ?? body.pin);
      if (!auth.ok) return auth.response;

      const normalizedNew = normalizePin(body.newPin);
      if (!normalizedNew || normalizedNew.length < ADMIN_MIN_PIN_LENGTH) {
        return NextResponse.json(
          { error: `New PIN must be at least ${ADMIN_MIN_PIN_LENGTH} characters.` },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const updateResult = await setAdminPin(normalizedNew);
      if (!updateResult.ok) {
        return NextResponse.json(
          { error: updateResult.error || 'Failed to update admin PIN.' },
          { status: updateResult.status || 500, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        { success: true, message: 'Admin PIN updated successfully.' },
        { headers: NO_STORE_HEADERS }
      );
    }

    if (action === 'reset') {
      const auth = await authorizeAdminRequest(req, body.pin);
      if (!auth.ok) return auth.response;

      const freshData = await resetAnalytics();
      return NextResponse.json(
        { success: true, data: freshData },
        { headers: NO_STORE_HEADERS }
      );
    }

    if (action === 'track_visit' || action === 'track_analyze' || action === 'track_find') {
      const rl = await consumePublicRateLimit(req.headers, {
        scope: 'public_track',
        maxRequests: 45,
        windowSeconds: 60,
      });
      if (!rl.allowed) {
        return NextResponse.json(
          { error: 'Rate limit exceeded for telemetry events.' },
          {
            status: 429,
            headers: {
              ...NO_STORE_HEADERS,
              'Retry-After': String(rl.retryAfterSeconds),
            },
          }
        );
      }
    }

    if (action === 'track_visit') {
      const geo = await resolveGeoFromHeaders(req.headers);
      const referrer = sanitizeShortText(body.referrer, 256);
      const visitorHash = sanitizeShortText(body.visitorHash, 64) || geo.ipHash;
      const edition = body.edition === 'bedrock' ? 'bedrock' : 'java';
      const ctx = parseClientContext(req.headers, referrer);

      await recordVisit(visitorHash, {
        edition,
        country: geo.country,
        city: geo.city,
        isBot: ctx.isBot,
        device: ctx.device,
        browser: ctx.browser,
        source: ctx.source,
      });
      return NextResponse.json({ success: true });
    }

    if (action === 'track_analyze') {
      const geo = await resolveGeoFromHeaders(req.headers);
      const ctx = parseClientContext(req.headers);
      const loc = geo.city ? `${geo.country} · ${geo.city}` : geo.country;
      const seed = sanitizeShortText(body.seed, 64);
      const version = sanitizeShortText(body.version, 24) || '1.20.6';
      const edition = body.edition === 'bedrock' ? 'bedrock' : 'java';
      const latencyMs =
        typeof body.latencyMs === 'number' && Number.isFinite(body.latencyMs) && body.latencyMs > 0
          ? Math.min(60000, Math.round(body.latencyMs))
          : 12;

      await recordAnalyze(
        seed,
        version,
        edition,
        latencyMs,
        loc,
        `${ctx.device} · ${ctx.browser}`
      );
      return NextResponse.json({ success: true });
    }

    if (action === 'track_find') {
      const geo = await resolveGeoFromHeaders(req.headers);
      const ctx = parseClientContext(req.headers);
      const loc = geo.city ? `${geo.country} · ${geo.city}` : geo.country;
      const preset = sanitizeShortText(body.preset, 48) || 'custom';
      const version = sanitizeShortText(body.version, 24) || '1.21.4';
      const matchedSeed = sanitizeShortText(body.matchedSeed, 64);
      const latencyMs =
        typeof body.latencyMs === 'number' && Number.isFinite(body.latencyMs) && body.latencyMs > 0
          ? Math.min(60000, Math.round(body.latencyMs))
          : 35;

      await recordFind(
        preset,
        version,
        matchedSeed,
        latencyMs,
        loc,
        `${ctx.device} · ${ctx.browser}`
      );
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    console.error('[Analytics API] POST error:', msg);
    return NextResponse.json({ error: 'Failed to process analytics request.' }, { status: 500 });
  }
}
