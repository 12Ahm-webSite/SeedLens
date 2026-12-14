import type {
  AnalyzeSuccessResponse,
  EndPortalFindQuery,
  EndPortalFindResult,
  EndPortalSearchProgress,
  WishlistQuery,
  WishlistMatchResult,
} from '@/types/seedlens';
import { analyzeSeedWasm, findDreamSeedWasm, findEndPortalWasm } from '@/lib/wasmEngine';

export interface AnalyzeSeedParams {
  seed: string;
  version?: string;
  edition?: 'java' | 'bedrock';
  scanAllStrongholds?: boolean;
  silentTelemetry?: boolean;
}

const isStaticOnly = process.env.NEXT_PUBLIC_STATIC_EXPORT === '1';

export function reportWasmTelemetry(payload: Record<string, unknown>): void {
  if (isStaticOnly || typeof window === 'undefined') return;
  fetch('/api/analytics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
}

export async function analyzeSeed({
  seed,
  version = '1.20.6',
  edition = 'java',
  scanAllStrongholds = false,
  silentTelemetry = false,
}: AnalyzeSeedParams): Promise<AnalyzeSuccessResponse> {
  if (typeof window !== 'undefined') {
    try {
      const t0 = performance.now();
      const res = await analyzeSeedWasm(seed, version, edition, { scanAllStrongholds });
      if (!silentTelemetry) {
        reportWasmTelemetry({
          action: 'track_analyze',
          seed: res.seed_string || seed,
          version,
          edition: 'java',
          latencyMs: Math.max(1, Math.round(performance.now() - t0)),
        });
      }
      return res;
    } catch (wasmErr) {
      if (isStaticOnly) {
        throw wasmErr;
      }
      // Fallback to Node API only if running with backend server and WASM failed to initialize
    }
  }

  const response = await fetch('/api/analyze', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      seed,
      version,
      edition,
      scanAllStrongholds,
    }),
  });

  const data = await response.json();

  if (!response.ok) {
    const errorMessage = data?.error || 'Failed to analyze seed. Please try again.';
    throw new Error(errorMessage);
  }

  return data as AnalyzeSuccessResponse;
}

export async function findDreamSeed(
  query: WishlistQuery,
  options?: { silentTelemetry?: boolean }
): Promise<WishlistMatchResult> {
  if (typeof window !== 'undefined') {
    try {
      const res = await findDreamSeedWasm(query);
      if (res?.seed && !options?.silentTelemetry) {
        reportWasmTelemetry({
          action: 'track_find',
          preset: res.matchedPreset || 'custom',
          version: res.version || query.version || '1.21.4',
          matchedSeed: res.seed,
          latencyMs: res.searchTimeMs || 35,
        });
      }
      return res;
    } catch (wasmErr) {
      if (isStaticOnly) {
        throw wasmErr;
      }
    }
  }

  const response = await fetch('/api/find-seed', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(query),
  });

  const data = await response.json();

  if (!response.ok) {
    const errorMessage =
      data?.error || 'Failed to discover matching seed. Please adjust criteria.';
    throw new Error(errorMessage);
  }

  return data as WishlistMatchResult;
}

export async function findEndPortalSeed(
  query: EndPortalFindQuery,
  onProgress?: (progress: EndPortalSearchProgress) => void,
  signal?: AbortSignal
): Promise<EndPortalFindResult> {
  const res = await findEndPortalWasm(query, onProgress, signal);
  if (res.found && res.seed) {
    reportWasmTelemetry({
      action: 'track_find',
      preset: res.is_activated ? 'end_portal_12_eye' : 'end_portal_finder',
      version: res.version,
      matchedSeed: res.seed,
      latencyMs: res.search_time_ms,
    });
  }
  return res;
}
