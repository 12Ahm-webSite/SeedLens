import type {
  AnalyzeSuccessResponse,
  WishlistQuery,
  WishlistMatchResult,
} from '@/types/seedlens';
import { analyzeSeedWasm, findDreamSeedWasm } from '@/lib/wasmEngine';

export interface AnalyzeSeedParams {
  seed: string;
  version?: string;
}

const isStaticOnly = process.env.NEXT_PUBLIC_STATIC_EXPORT === '1';

export async function analyzeSeed({
  seed,
  version = '1.20.6',
}: AnalyzeSeedParams): Promise<AnalyzeSuccessResponse> {
  if (typeof window !== 'undefined') {
    try {
      return await analyzeSeedWasm(seed, version);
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
  query: WishlistQuery
): Promise<WishlistMatchResult> {
  if (typeof window !== 'undefined') {
    try {
      return await findDreamSeedWasm(query);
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
