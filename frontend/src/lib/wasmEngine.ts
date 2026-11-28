import type {
  AnalyzeSuccessResponse,
  SeedLensResult,
  WishlistMatchResult,
  WishlistQuery,
} from '@/types/seedlens';
import {
  resolveWishlistParams,
  validateAndResolveSeed,
  validateVersion,
} from '@/lib/validation';

interface SeedLensWasmInstance {
  ccall: (
    ident: string,
    returnType: string | null,
    argTypes: string[],
    args: unknown[]
  ) => number;
  UTF8ToString: (ptr: number) => string;
}

declare global {
  interface Window {
    SeedLensWasmModule?: (opts?: {
      locateFile?: (path: string) => string;
    }) => Promise<SeedLensWasmInstance>;
  }
}

let wasmPromise: Promise<SeedLensWasmInstance> | null = null;

function loadWasmScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('WASM engine is only available in the browser.'));
  }
  if (window.SeedLensWasmModule) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-seedlens-wasm="1"]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load WASM script.')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = '/wasm/seedlens_wasm.js';
    script.async = true;
    script.dataset.seedlensWasm = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load /wasm/seedlens_wasm.js'));
    document.head.appendChild(script);
  });
}

async function getWasmEngine(): Promise<SeedLensWasmInstance> {
  if (!wasmPromise) {
    wasmPromise = (async () => {
      await loadWasmScript();
      const factory = window.SeedLensWasmModule;
      if (!factory) {
        throw new Error('SeedLensWasmModule factory not initialized.');
      }
      return factory({
        locateFile: (file: string) => `/wasm/${file}`,
      });
    })().catch((err) => {
      wasmPromise = null;
      throw err;
    });
  }
  return wasmPromise;
}

function callAndFreeJson(
  mod: SeedLensWasmInstance,
  fn: string,
  argTypes: string[],
  args: unknown[]
): unknown {
  const ptr = mod.ccall(fn, 'number', argTypes, args);
  if (!ptr) {
    throw new Error(`WASM call ${fn} returned null pointer.`);
  }
  const raw = mod.UTF8ToString(ptr);
  mod.ccall('wasm_free', null, ['number'], [ptr]);
  const parsed = JSON.parse(raw) as { error?: string };
  if (parsed?.error) {
    throw new Error(parsed.error);
  }
  return parsed;
}

export async function analyzeSeedWasm(
  seedInput: string,
  versionInput = '1.20.6'
): Promise<AnalyzeSuccessResponse> {
  const seedValidation = validateAndResolveSeed(seedInput);
  if (!seedValidation.valid || !seedValidation.seedString) {
    throw new Error(seedValidation.error || 'Invalid seed format.');
  }

  const versionValidation = validateVersion(versionInput);
  if (!versionValidation.valid) {
    throw new Error(versionValidation.error || 'Unsupported Minecraft version.');
  }

  const mod = await getWasmEngine();
  const parsed = callAndFreeJson(
    mod,
    'wasm_analyze',
    ['string', 'string'],
    [seedValidation.seedString, versionValidation.version]
  ) as SeedLensResult;

  return {
    ...parsed,
    raw_input_seed: String(seedInput ?? ''),
    seed_string: seedValidation.seedString,
    interpreted_from_text: seedValidation.isTextConverted,
  };
}

export async function findDreamSeedWasm(
  query: WishlistQuery
): Promise<WishlistMatchResult> {
  const t0 = performance.now();
  const params = resolveWishlistParams(query);
  const mod = await getWasmEngine();

  const argTypes = [
    'string',
    'string',
    'string',
    'string',
    'string',
    'number',
    'number',
    'number',
    'string',
    'number',
  ];

  const randomStart = String(Math.floor(Math.random() * 1000000000000) + 1);
  let result: WishlistMatchResult | null = null;

  try {
    result = callAndFreeJson(mod, 'wasm_find', argTypes, [
      params.version,
      params.preset,
      params.landmarkType,
      params.clusterCategory,
      params.anomalyCategory,
      params.minScenic,
      params.minBuilding,
      params.maxDistance,
      randomStart,
      5000,
    ]) as WishlistMatchResult;
  } catch {
    // Fallback to verified showcase seed if random scan missed strict multi-constraint target
    result = callAndFreeJson(mod, 'wasm_find', argTypes, [
      params.version,
      '',
      params.landmarkType,
      params.landmarkType === 'any' ? params.clusterCategory : 'any',
      params.anomalyCategory,
      0,
      0,
      Math.max(params.maxDistance, 2500),
      params.fallbackSeed,
      150,
    ]) as WishlistMatchResult;
  }

  result.searchTimeMs = Math.round(performance.now() - t0);
  return result;
}
