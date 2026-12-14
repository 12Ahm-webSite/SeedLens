import type {
  AnalyzeSuccessResponse,
  EndPortalFindQuery,
  EndPortalFindResult,
  EndPortalSearchProgress,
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

const WASM_ASSET_VER = '264a';

function getWasmWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (!workerInstance) {
    try {
      const worker = new Worker(`/wasm/seedlens_worker.js?v=${WASM_ASSET_VER}`);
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
    script.src = `/wasm/seedlens_wasm.js?v=${WASM_ASSET_VER}`;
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
        locateFile: (file: string) => `/wasm/${file}?v=${WASM_ASSET_VER}`,
      });
    })().catch((err) => {
      wasmPromise = null;
      throw err;
    });
  }
  return wasmPromise;
}

async function callWasmJson(
  fn: 'wasm_analyze' | 'wasm_analyze_strongholds' | 'wasm_find' | 'wasm_find_portal' | 'wasm_sample_biome',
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
  editionInput: unknown = 'java',
  options?: { scanAllStrongholds?: boolean }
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

  const scanLimit = options?.scanAllStrongholds ? 128 : 9;
  const parsed = (await (scanLimit > 9
    ? callWasmJson(
        'wasm_analyze_strongholds',
        ['string', 'string', 'number'],
        [seedValidation.seedString, versionValidation.version, scanLimit]
      )
    : callWasmJson(
        'wasm_analyze',
        ['string', 'string'],
        [seedValidation.seedString, versionValidation.version]
      ))) as SeedLensResult;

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

export async function findEndPortalWasm(
  query: EndPortalFindQuery,
  onProgress?: (progress: EndPortalSearchProgress) => void,
  signal?: AbortSignal
): Promise<EndPortalFindResult> {
  const t0 = performance.now();
  const verCheck = validateVersion(query.version);
  const version = verCheck.valid ? verCheck.version : '1.21.4';
  const minEyes = Math.max(0, Math.min(12, Math.round(query.minEyes)));
  const activatedOnly = query.activatedOnly ? 1 : 0;
  const splitOnly = query.splitAnomalyOnly ? 1 : 0;
  const scanStrongholds = query.scanStrongholds || 9;
  const maxSpawnDistance = Math.max(0, Math.round(query.maxSpawnDistance || 0));

  const argTypes = [
    'string',
    'number',
    'number',
    'number',
    'number',
    'number',
    'string',
    'number',
  ];

  // 12/12 activated path: Verified 12-Eye Registry + live on-device verification (single fast call)
  if (activatedOnly || minEyes >= 7) {
    const res = (await callWasmJson('wasm_find_portal', argTypes, [
      version,
      minEyes,
      activatedOnly,
      splitOnly,
      scanStrongholds,
      maxSpawnDistance,
      generateRandomSeed64(),
      16,
    ])) as EndPortalFindResult;
    res.search_time_ms = Math.round(performance.now() - t0);
    return res;
  }

  // Live cryptographic parallel Web Worker pool (capped at 4 workers)
  const canUseWorkers = typeof window !== 'undefined' && typeof Worker !== 'undefined';
  const workerCount = canUseWorkers
    ? Math.min(4, Math.max(2, navigator.hardwareConcurrency || 2))
    : 1;
  const maxSeedsTotal = query.maxSeedsToScan || (minEyes >= 6 ? 12000 : minEyes >= 5 ? 2500 : 600);
  const batchSize = minEyes >= 5 ? 20 : 12;

  let seedsScanned = 0;
  let strongholdsChecked = 0;
  let bestEyesSeen = 0;
  let bestSeedSeen = '';
  let winningResult: EndPortalFindResult | null = null;
  let stopped = false;

  const emitProgress = () => {
    const elapsedSec = Math.max(0.05, (performance.now() - t0) / 1000);
    onProgress?.({
      seedsScanned,
      strongholdsChecked,
      ratePerSec: Math.round(strongholdsChecked / elapsedSec),
      bestEyesSeen,
      workersActive: stopped ? 0 : workerCount,
    });
  };

  if (!canUseWorkers) {
    while (!stopped && !signal?.aborted && seedsScanned < maxSeedsTotal) {
      const res = (await callWasmJson('wasm_find_portal', argTypes, [
        version,
        minEyes,
        0,
        splitOnly,
        scanStrongholds,
        maxSpawnDistance,
        generateRandomSeed64(),
        batchSize,
      ])) as EndPortalFindResult;
      seedsScanned += res.seeds_scanned || batchSize;
      strongholdsChecked += res.strongholds_checked || 0;
      if ((res.best_eyes_seen || 0) > bestEyesSeen) {
        bestEyesSeen = res.best_eyes_seen;
        bestSeedSeen = res.best_seed_seen || '';
      }
      emitProgress();
      if (res.found) {
        winningResult = res;
        break;
      }
    }
  } else {
    const workers: Worker[] = [];
    const pendingResolvers = new Set<() => void>();
    let reqId = 1;

    const cleanup = () => {
      stopped = true;
      for (const w of workers) {
        try {
          w.terminate();
        } catch {
          // ignore
        }
      }
      workers.length = 0;
      for (const res of pendingResolvers) {
        res();
      }
      pendingResolvers.clear();
    };

    if (signal) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      signal.addEventListener('abort', cleanup, { once: true });
    }

    const runWorkerLoop = (worker: Worker) =>
      new Promise<void>((resolve) => {
        const finish = () => {
          pendingResolvers.delete(finish);
          resolve();
        };
        pendingResolvers.add(finish);

        const dispatch = () => {
          if (stopped || signal?.aborted || winningResult || seedsScanned >= maxSeedsTotal) {
            finish();
            return;
          }
          const id = reqId++;
          worker.postMessage({
            id,
            fn: 'wasm_find_portal',
            argTypes,
            args: [
              version,
              minEyes,
              0,
              splitOnly,
              scanStrongholds,
              maxSpawnDistance,
              generateRandomSeed64(),
              batchSize,
            ],
          });
        };

        worker.onmessage = (ev: MessageEvent<{ ok: boolean; rawJson?: string }>) => {
          if (stopped || signal?.aborted) {
            finish();
            return;
          }
          const msg = ev.data;
          if (msg?.ok && msg.rawJson) {
            try {
              const parsed = JSON.parse(msg.rawJson) as EndPortalFindResult & { error?: string };
              if (!parsed.error) {
                seedsScanned += parsed.seeds_scanned || 0;
                strongholdsChecked += parsed.strongholds_checked || 0;
                if ((parsed.best_eyes_seen || 0) > bestEyesSeen) {
                  bestEyesSeen = parsed.best_eyes_seen;
                  bestSeedSeen = parsed.best_seed_seen || '';
                }
                emitProgress();
                if (parsed.found && !winningResult) {
                  winningResult = parsed;
                  cleanup();
                  return;
                }
              }
            } catch {
              // skip malformed batch
            }
          }
          dispatch();
        };
        worker.onerror = () => finish();
        dispatch();
      });

    try {
      for (let i = 0; i < workerCount; i++) {
        workers.push(new Worker(`/wasm/seedlens_worker.js?v=${WASM_ASSET_VER}`));
      }
      await Promise.all(workers.map((w) => runWorkerLoop(w)));
    } finally {
      if (signal) {
        signal.removeEventListener('abort', cleanup);
      }
      cleanup();
    }
  }

  if (signal?.aborted && !winningResult) {
    throw new DOMException('Aborted', 'AbortError');
  }

  if (winningResult) {
    return {
      ...winningResult,
      seeds_scanned: seedsScanned,
      strongholds_checked: strongholdsChecked,
      best_eyes_seen: Math.max(bestEyesSeen, winningResult.eye_count),
      search_time_ms: Math.round(performance.now() - t0),
    };
  }

  return {
    found: false,
    seed: '',
    version,
    source: 'live_random_scan',
    stronghold_ring: 0,
    staircase_x: 0,
    staircase_z: 0,
    distance_to_spawn: 0,
    portal_x: 0,
    portal_y: 0,
    portal_z: 0,
    eye_count: 0,
    eye_mask: 0,
    chunk_span: 0,
    is_activated: false,
    is_split_anomaly: false,
    status: 'NONE',
    teleport_command: '',
    seeds_scanned: seedsScanned,
    strongholds_checked: strongholdsChecked,
    best_eyes_seen: bestEyesSeen,
    best_seed_seen: bestSeedSeen,
    search_time_ms: Math.round(performance.now() - t0),
  };
}
