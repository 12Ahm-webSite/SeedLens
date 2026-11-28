import { NextResponse } from 'next/server';
import { getAnalytics, recordAnalyze, recordFind, recordVisit, resetAnalytics } from '@/lib/analytics';
import { verifyAdminPin, setAdminPin, normalizePin } from '@/lib/adminAuth';
import { parseClientContext, resolveGeoFromHeaders } from '@/lib/geo';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const pin = searchParams.get('pin') || req.headers.get('x-admin-pin');

    if (!(await verifyAdminPin(pin))) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return NextResponse.json(
        { error: 'Unauthorized: Invalid Admin PIN', authenticated: false },
        { status: 401 }
      );
    }

    const data = await getAnalytics();
    return NextResponse.json({
      authenticated: true,
      data,
    });
  } catch (err) {
    console.error('Error fetching analytics:', err);
    return NextResponse.json(
      { error: 'Internal server error fetching analytics' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const {
      action,
      visitorHash,
      edition,
      pin,
      currentPin,
      newPin,
      referrer,
      seed,
      version,
      preset,
      matchedSeed,
      latencyMs,
    } = body as {
      action?: string;
      visitorHash?: string;
      edition?: string;
      pin?: string;
      currentPin?: string;
      newPin?: string;
      referrer?: string;
      seed?: string;
      version?: string;
      preset?: string;
      matchedSeed?: string;
      latencyMs?: number;
    };

    if (action === 'verify') {
      const isValid = await verifyAdminPin(pin);
      if (!isValid) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      return NextResponse.json({ valid: isValid });
    }

    if (action === 'track_visit') {
      const geo = await resolveGeoFromHeaders(req.headers);
      const ctx = parseClientContext(req.headers, referrer);
      await recordVisit(visitorHash || geo.ipHash, {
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
      await recordAnalyze(
        String(seed || ''),
        String(version || '1.20.6'),
        edition === 'bedrock' ? 'bedrock' : 'java',
        typeof latencyMs === 'number' && latencyMs > 0 ? Math.round(latencyMs) : 12,
        loc,
        `${ctx.device} · ${ctx.browser}`
      );
      return NextResponse.json({ success: true });
    }

    if (action === 'track_find') {
      const geo = await resolveGeoFromHeaders(req.headers);
      const ctx = parseClientContext(req.headers);
      const loc = geo.city ? `${geo.country} · ${geo.city}` : geo.country;
      await recordFind(
        String(preset || 'custom'),
        String(version || '1.21.4'),
        String(matchedSeed || ''),
        typeof latencyMs === 'number' && latencyMs > 0 ? Math.round(latencyMs) : 35,
        loc,
        `${ctx.device} · ${ctx.browser}`
      );
      return NextResponse.json({ success: true });
    }

    if (action === 'change_pin') {
      const pinToCheck = currentPin || pin;
      if (!(await verifyAdminPin(pinToCheck))) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        return NextResponse.json(
          { error: 'رمز المرور الحالي غير صحيح (Current PIN is incorrect)' },
          { status: 401 }
        );
      }

      const normalizedNew = normalizePin(newPin);
      if (!normalizedNew || normalizedNew.length < 4) {
        return NextResponse.json(
          { error: 'يجب أن يتكون رمز المرور الجديد من 4 خانات على الأقل (Minimum 4 digits)' },
          { status: 400 }
        );
      }

      const saved = await setAdminPin(normalizedNew);
      if (!saved) {
        return NextResponse.json(
          { error: 'فشل حفظ رمز المرور الجديد في النظام' },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        message: 'تم تحديث رمز المرور الإداري بنجاح',
      });
    }

    if (action === 'reset') {
      if (!(await verifyAdminPin(pin))) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        return NextResponse.json({ error: 'Unauthorized PIN for reset' }, { status: 401 });
      }
      const freshData = await resetAnalytics();
      return NextResponse.json({ success: true, data: freshData });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    console.error('Analytics track error:', err);
    return NextResponse.json({ error: 'Failed to record tracking' }, { status: 500 });
  }
}
