import type {
  AnalyzeSuccessResponse,
  SeedLensResult,
  WishlistMatchResult,
  WishlistQuery,
} from '@/types/seedlens';
import {
  generateRandomSeed64,
  resolveWishlistParams,
  validateAndResolveSeed,
  validateEdition,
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
  HEAPU8?: Uint8Array;
}

declare global {
  interface Window {
    SeedLensWasmModule?: (opts?: {
      locateFile?: (path: string) => string;
    }) => Promise<SeedLensWasmInstance>;
  }
}

let wasmPromise: Promise<SeedLensWasmInstance> | null = null;
let workerInstance: Worker | null = null;
let nextWorkerReqId = 1;
const pendingWorkerRequests = new Map<
  number,
  {
    resolve: (payload: { rawJson?: string; buffer?: ArrayBuffer; size?: number }) => void;
    reject: (err: Error) => void;
  }
>();

function rejectAllPendingWorker(reason: Error): void {
  for (const [, entry] of pendingWorkerRequests.entries()) {
    entry.reject(reason);
  }
  pendingWorkerRequests.clear();
}

function getWasmWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (!workerInstance) {
    try {
      const worker = new Worker('/wasm/seedlens_worker.js');
      worker.onmessage = (
        event: MessageEvent<{
          id: number;
          ok: boolean;
          rawJson?: string;
          buffer?: ArrayBuffer;
          size?: number;
          error?: string;
        }>
      ) => {
        const msg = event.data;
        if (!msg || typeof msg.id !== 'number') return;
        const pending = pendingWorkerRequests.get(msg.id);
        if (!pending) return;
        pendingWorkerRequests.delete(msg.id);
        if (msg.ok && (typeof msg.rawJson === 'string' || msg.buffer instanceof ArrayBuffer)) {
          pending.resolve({ rawJson: msg.rawJson, buffer: msg.buffer, size: msg.size });
        } else {
          pending.reject(new Error(msg.error || 'WASM execution failed inside Web Worker.'));
        }
      };
      worker.onerror = () => {
        workerInstance = null;
        rejectAllPendingWorker(new Error('WASM Web Worker encountered a fatal error.'));
      };
      workerInstance = worker;
    } catch {
      return null;
    }
  }
  return workerInstance;
}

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

async function getMainThreadWasmEngine(): Promise<SeedLensWasmInstance> {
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

async function callWasmJson(
  fn: 'wasm_analyze' | 'wasm_find' | 'wasm_sample_biome',
  argTypes: string[],
  args: unknown[]
): Promise<unknown> {
  const worker = getWasmWorker();
  let raw: string;

  if (worker) {
    const res = await new Promise<{ rawJson?: string }>((resolve, reject) => {
      const id = nextWorkerReqId++;
      pendingWorkerRequests.set(id, { resolve, reject });
      worker.postMessage({ id, fn, argTypes, args });
    });
    raw = res.rawJson || '';
  } else {
    const mod = await getMainThreadWasmEngine();
    const ptr = mod.ccall(fn, 'number', argTypes, args);
    if (!ptr) {
      throw new Error(`WASM call ${fn} returned null pointer.`);
    }
    raw = mod.UTF8ToString(ptr);
    mod.ccall('wasm_free', null, ['number'], [ptr]);
  }

  const parsed = JSON.parse(raw) as { error?: string };
  if (parsed?.error) {
    throw new Error(parsed.error);
  }
  return parsed;
}

export async function renderBiomeTileWasm(
  seedInput: string,
  versionInput: string,
  cbScale: number,
  rx: number,
  rz: number,
  size: number
): Promise<Uint8ClampedArray> {
  const seedValidation = validateAndResolveSeed(seedInput);
  if (!seedValidation.valid || !seedValidation.seedString) {
    throw new Error('Invalid seed for WASM biome tile.');
  }
  const versionValidation = validateVersion(versionInput);
  const ver = versionValidation.valid ? versionValidation.version : '1.20.6';

  const worker = getWasmWorker();
  if (worker) {
    const res = await new Promise<{ buffer?: ArrayBuffer; size?: number }>((resolve, reject) => {
      const id = nextWorkerReqId++;
      pendingWorkerRequests.set(id, { resolve, reject });
      worker.postMessage({
        type: 'biome_tile',
        id,
        seed: seedValidation.seedString,
        version: ver,
        cbScale,
        rx,
        rz,
        size,
      });
    });
    if (!res.buffer) throw new Error('Missing biome tile buffer from worker.');
    return new Uint8ClampedArray(res.buffer);
  }

  const mod = await getMainThreadWasmEngine();
  const ptr = mod.ccall(
    'wasm_render_biome_tile',
    'number',
    ['string', 'string', 'number', 'number', 'number', 'number'],
    [seedValidation.seedString, ver, cbScale, rx, rz, size]
  );
  if (!ptr || !mod.HEAPU8) {
    throw new Error('Main-thread WASM biome tile failed.');
  }
  const byteLen = size * size * 4;
  const out = new Uint8ClampedArray(byteLen);
  out.set(mod.HEAPU8.subarray(ptr, ptr + byteLen));
  mod.ccall('wasm_free', null, ['number'], [ptr]);
  return out;
}

export async function sampleBiomeWasm(
  seedInput: string,
  versionInput: string,
  blockX: number,
  blockZ: number
): Promise<string | null> {
  try {
    const seedValidation = validateAndResolveSeed(seedInput);
    if (!seedValidation.valid || !seedValidation.seedString) return null;
    const versionValidation = validateVersion(versionInput);
    const ver = versionValidation.valid ? versionValidation.version : '1.20.6';
    const parsed = (await callWasmJson(
      'wasm_sample_biome',
      ['string', 'string', 'number', 'number'],
      [seedValidation.seedString, ver, Math.round(blockX), Math.round(blockZ)]
    )) as { biome?: string };
    return parsed?.biome || null;
  } catch {
    return null;
  }
}

export async function analyzeSeedWasm(
  seedInput: string,
  versionInput = '1.20.6',
  editionInput: unknown = 'java'
): Promise<AnalyzeSuccessResponse> {
  const editionValidation = validateEdition(editionInput);
  if (!editionValidation.valid) {
    throw new Error(editionValidation.error || 'Unsupported Minecraft edition.');
  }

  const seedValidation = validateAndResolveSeed(seedInput);
  if (!seedValidation.valid || !seedValidation.seedString) {
    throw new Error(seedValidation.error || 'Invalid seed format.');
  }

  const versionValidation = validateVersion(versionInput);
  if (!versionValidation.valid) {
    throw new Error(versionValidation.error || 'Unsupported Minecraft version.');
  }

  const parsed = (await callWasmJson(
    'wasm_analyze',
    ['string', 'string'],
    [seedValidation.seedString, versionValidation.version]
  )) as SeedLensResult;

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

  const randomStart = generateRandomSeed64();
  let result: WishlistMatchResult | null = null;

  try {
    result = (await callWasmJson('wasm_find', argTypes, [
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
    ])) as WishlistMatchResult;
  } catch {
    result = (await callWasmJson('wasm_find', argTypes, [
      params.version,
      '',
      params.landmarkType,
      params.landmarkType === 'any' ? params.clusterCategory : 'any',
      params.anomalyCategory,
      0,
      0,
      Math.max(params.maxDistance, 2500),
      generateRandomSeed64(),
      3000,
    ])) as WishlistMatchResult;
  }

  result.seed = String(result.seed ?? '');
  result.searchTimeMs = Math.round(performance.now() - t0);
  return result;
}
