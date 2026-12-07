import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  isRedisConfigured,
  redisDel,
  redisGet,
  redisHGetAll,
  redisHIncrBy,
  redisLPushTrim,
  redisLRange,
  redisSet,
} from './redis';

const REDIS_ANALYTICS_KEY = 'seedlens:analytics';
const REDIS_COUNTERS_KEY = 'seedlens:analytics:counters';
const REDIS_EVENTS_KEY = 'seedlens:analytics:events';
const MAX_RECENT_EVENTS = 200;
const MAX_VISITOR_HASHES = 10000;
let updateMutex: Promise<void> = Promise.resolve();

function withAnalyticsMutex<T>(task: () => Promise<T>): Promise<T> {
  const next = updateMutex.then(task, task);
  updateMutex = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function trimVisitorHashes(hashes: Record<string, string>): void {
  const keys = Object.keys(hashes);
  if (keys.length <= MAX_VISITOR_HASHES) return;
  const excess = keys.length - MAX_VISITOR_HASHES;
  for (let i = 0; i < excess; i++) {
    delete hashes[keys[i]];
  }
}

export interface AnalyticsEvent {
  id: string;
  timestamp: string;
  type: 'visit' | 'analyze' | 'find';
  details: string;
  version?: string;
  edition?: string;
  location?: string;
  device?: string;
  source?: string;
  is_bot?: boolean;
  latency_ms?: number;
}

export interface AnalyticsData {
  total_visits: number;
  human_visits?: number;
  bot_visits?: number;
  unique_visitors: number;
  visitor_hashes: Record<string, string>; // hash -> first_seen
  seeds_analyzed: number;
  seeds_found: number;
  editions: {
    java: number;
    bedrock: number;
  };
  versions: Record<string, number>;
  countries?: Record<string, number>;
  cities?: Record<string, number>;
  devices?: Record<string, number>;
  sources?: Record<string, number>;
  total_latency_ms?: number;
  latency_samples?: number;
  daily_activity: Record<string, { visits: number; analyses: number; finds: number }>;
  recent_events: AnalyticsEvent[];
  last_updated: string;
}

function getStoragePath(): string {
  if (process.env.ANALYTICS_DIR) {
    const customDir = process.env.ANALYTICS_DIR;
    if (!fs.existsSync(/*turbopackIgnore: true*/ customDir)) {
      try {
        fs.mkdirSync(customDir, { recursive: true });
      } catch {
        // Fall back if custom directory cannot be created
      }
    }
    return path.join(customDir, 'analytics.json');
  }

  // Serverless environments (Vercel) have a read-only deployment directory; use os.tmpdir()
  if (process.env.VERCEL) {
    return path.join(os.tmpdir(), 'seedlens-analytics.json');
  }

  const possiblePaths = [
    path.join(process.cwd(), 'data/analytics.json'),
    path.join(process.cwd(), 'frontend/data/analytics.json'),
  ];

  for (const p of possiblePaths) {
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }

  const target = possiblePaths[0];
  const dir = path.dirname(target);
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      return path.join(os.tmpdir(), 'seedlens-analytics.json');
    }
  }
  return target;
}

function getInitialData(): AnalyticsData {
  return {
    total_visits: 0,
    human_visits: 0,
    bot_visits: 0,
    unique_visitors: 0,
    visitor_hashes: {},
    seeds_analyzed: 0,
    seeds_found: 0,
    editions: {
      java: 0,
      bedrock: 0,
    },
    versions: {},
    countries: {},
    cities: {},
    devices: {},
    sources: {},
    total_latency_ms: 0,
    latency_samples: 0,
    daily_activity: {},
    recent_events: [],
    last_updated: new Date().toISOString(),
  };
}

let memoryCache: AnalyticsData | null = null;
let saveTimer: NodeJS.Timeout | null = null;
let isDirty = false;

function loadFromDisk(): AnalyticsData {
  const filePath = getStoragePath();
  try {
    if (fs.existsSync(/*turbopackIgnore: true*/ filePath)) {
      const content = fs.readFileSync(/*turbopackIgnore: true*/ filePath, 'utf-8');
      const parsed = JSON.parse(content) as AnalyticsData;
      return parsed;
    }
  } catch (err) {
    console.error('Failed to read analytics:', err);
  }
  return getInitialData();
}

export function flushAnalytics(): void {
  if (!memoryCache || !isDirty) return;
  const filePath = getStoragePath();
  try {
    memoryCache.last_updated = new Date().toISOString();
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(memoryCache, null, 2), 'utf-8');
    fs.renameSync(tempPath, filePath);
    isDirty = false;
  } catch (err) {
    console.error('Failed to flush analytics:', err);
  }
}

export async function saveAnalytics(data: AnalyticsData): Promise<void> {
  data.last_updated = new Date().toISOString();
  memoryCache = data;

  if (isRedisConfigured()) {
    const saved = await redisSet(REDIS_ANALYTICS_KEY, JSON.stringify(data));
    if (saved) return;
  }

  isDirty = true;
  if (process.env.VERCEL) {
    flushAnalytics();
    return;
  }

  if (!saveTimer) {
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flushAnalytics();
    }, 1000);
  }
}

export async function resetAnalytics(): Promise<AnalyticsData> {
  return withAnalyticsMutex(async () => {
    const fresh = getInitialData();
    memoryCache = fresh;
    if (isRedisConfigured()) {
      await Promise.all([
        redisDel(REDIS_COUNTERS_KEY),
        redisDel(REDIS_EVENTS_KEY),
      ]);
      const saved = await redisSet(REDIS_ANALYTICS_KEY, JSON.stringify(fresh));
      if (saved) return fresh;
    }
    isDirty = true;
    flushAnalytics();
    return memoryCache;
  });
}

function parseRedisEventsList(rawEvents: string[] | null): AnalyticsEvent[] | null {
  if (!rawEvents || rawEvents.length === 0) return null;
  const parsed: AnalyticsEvent[] = [];
  for (const item of rawEvents) {
    try {
      const ev = JSON.parse(item) as AnalyticsEvent;
      if (ev && typeof ev.id === 'string' && typeof ev.timestamp === 'string') {
        parsed.push(ev);
      }
    } catch {
      // Ignore malformed entry
    }
  }
  return parsed.length > 0 ? parsed : null;
}

function mergeRedisAtomicState(
  base: AnalyticsData,
  counters: Record<string, number> | null,
  rawEvents: string[] | null
): AnalyticsData {
  const atomicEvents = parseRedisEventsList(rawEvents);
  const withEvents = atomicEvents ? { ...base, recent_events: atomicEvents } : base;
  if (!counters) return withEvents;
  const mergeMax = (a: number | undefined, b: number | undefined) =>
    typeof b === 'number' && b > (a || 0) ? b : a || 0;

  return {
    ...withEvents,
    total_visits: mergeMax(withEvents.total_visits, counters.total_visits),
    human_visits: mergeMax(withEvents.human_visits, counters.human_visits),
    bot_visits: mergeMax(withEvents.bot_visits, counters.bot_visits),
    seeds_analyzed: mergeMax(withEvents.seeds_analyzed, counters.seeds_analyzed),
    seeds_found: mergeMax(withEvents.seeds_found, counters.seeds_found),
    editions: {
      java: mergeMax(withEvents.editions?.java, counters.edition_java),
      bedrock: mergeMax(withEvents.editions?.bedrock, counters.edition_bedrock),
    },
    total_latency_ms: mergeMax(withEvents.total_latency_ms, counters.total_latency_ms),
    latency_samples: mergeMax(withEvents.latency_samples, counters.latency_samples),
  };
}

export async function getAnalytics(): Promise<AnalyticsData> {
  if (isRedisConfigured()) {
    const [raw, counters, rawEvents] = await Promise.all([
      redisGet(REDIS_ANALYTICS_KEY),
      redisHGetAll(REDIS_COUNTERS_KEY),
      redisLRange(REDIS_EVENTS_KEY, MAX_RECENT_EVENTS),
    ]);
    if (raw) {
      try {
        const parsed = mergeRedisAtomicState(JSON.parse(raw) as AnalyticsData, counters, rawEvents);
        memoryCache = parsed;
        return parsed;
      } catch {
        // Fall through to disk/initial
      }
    }
    if (!memoryCache) {
      memoryCache = loadFromDisk();
    }
    return mergeRedisAtomicState(memoryCache, counters, rawEvents);
  }

  if (!memoryCache) {
    memoryCache = loadFromDisk();
  }
  return memoryCache;
}

export async function recordVisit(
  visitorHash?: string,
  metadata?: {
    edition?: string;
    country?: string;
    city?: string;
    isBot?: boolean;
    device?: string;
    browser?: string;
    source?: string;
  }
): Promise<void> {
  return withAnalyticsMutex(async () => {
    const data = await getAnalytics();
    const today = new Date().toISOString().split('T')[0];

    data.total_visits = (data.total_visits || 0) + 1;
    if (metadata?.isBot) {
      data.bot_visits = (data.bot_visits || 0) + 1;
    } else {
      data.human_visits = (data.human_visits || 0) + 1;
    }

    if (!metadata?.isBot) {
      if (visitorHash) {
        if (!data.visitor_hashes) data.visitor_hashes = {};
        if (!data.visitor_hashes[visitorHash]) {
          data.visitor_hashes[visitorHash] = new Date().toISOString();
          trimVisitorHashes(data.visitor_hashes);
          data.unique_visitors = (data.unique_visitors || 0) + 1;
        }
      } else {
        data.unique_visitors = (data.unique_visitors || 0) + 1;
      }
    }

    if (metadata?.edition === 'bedrock') {
      data.editions.bedrock = (data.editions.bedrock || 0) + 1;
    } else {
      data.editions.java = (data.editions.java || 0) + 1;
    }

    const countryCode = metadata?.country || 'UNKNOWN';
    const cityLabel = metadata?.city?.trim();
    if (!data.countries) data.countries = {};
    data.countries[countryCode] = (data.countries[countryCode] || 0) + 1;
    if (cityLabel) {
      if (!data.cities) data.cities = {};
      const cityKey = `${countryCode}|${cityLabel}`;
      data.cities[cityKey] = (data.cities[cityKey] || 0) + 1;
    }

    const deviceKey = metadata?.device || (metadata?.isBot ? 'bot' : 'desktop');
    if (!data.devices) data.devices = {};
    data.devices[deviceKey] = (data.devices[deviceKey] || 0) + 1;

    const sourceKey = metadata?.source || 'Direct';
    if (!data.sources) data.sources = {};
    data.sources[sourceKey] = (data.sources[sourceKey] || 0) + 1;

    if (!data.daily_activity) data.daily_activity = {};
    if (!data.daily_activity[today]) {
      data.daily_activity[today] = { visits: 0, analyses: 0, finds: 0 };
    }
    data.daily_activity[today].visits += 1;

    const locationLabel = cityLabel ? `${countryCode} · ${cityLabel}` : countryCode;
    const deviceLabel = metadata?.browser ? `${deviceKey} · ${metadata.browser}` : deviceKey;

    const event: AnalyticsEvent = {
      id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toISOString(),
      type: 'visit',
      details: metadata?.isBot ? `روبوت فهرسة (${metadata.browser || 'Bot'})` : 'دخول زائر للمنصة',
      edition: metadata?.edition || 'java',
      location: locationLabel,
      device: deviceLabel,
      source: sourceKey,
      is_bot: Boolean(metadata?.isBot),
      latency_ms: 1,
    };

    if (!data.recent_events) data.recent_events = [];
    data.recent_events.unshift(event);
    if (data.recent_events.length > MAX_RECENT_EVENTS) data.recent_events.pop();

    if (isRedisConfigured()) {
      await Promise.all([
        redisHIncrBy(REDIS_COUNTERS_KEY, {
          total_visits: 1,
          ...(metadata?.isBot ? { bot_visits: 1 } : { human_visits: 1 }),
          ...(metadata?.edition === 'bedrock' ? { edition_bedrock: 1 } : { edition_java: 1 }),
        }),
        redisLPushTrim(REDIS_EVENTS_KEY, JSON.stringify(event), MAX_RECENT_EVENTS),
      ]);
    }
    await saveAnalytics(data);
  });
}

export async function recordAnalyze(
  seed: string,
  version: string = '1.20.6',
  edition: string = 'java',
  latencyMs: number = 12,
  location?: string,
  device?: string
): Promise<void> {
  return withAnalyticsMutex(async () => {
    const data = await getAnalytics();
    const today = new Date().toISOString().split('T')[0];

    data.seeds_analyzed = (data.seeds_analyzed || 0) + 1;
    if (latencyMs > 0) {
      data.total_latency_ms = (data.total_latency_ms || 0) + latencyMs;
      data.latency_samples = (data.latency_samples || 0) + 1;
    }

    if (edition === 'bedrock') {
      data.editions.bedrock = (data.editions.bedrock || 0) + 1;
    } else {
      data.editions.java = (data.editions.java || 0) + 1;
    }

    if (!data.versions) data.versions = {};
    data.versions[version] = (data.versions[version] || 0) + 1;

    if (!data.daily_activity) data.daily_activity = {};
    if (!data.daily_activity[today]) {
      data.daily_activity[today] = { visits: 0, analyses: 0, finds: 0 };
    }
    data.daily_activity[today].analyses += 1;

    const event: AnalyticsEvent = {
      id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toISOString(),
      type: 'analyze',
      details: `فحص بذرة ${seed.length > 22 ? seed.substring(0, 22) + '...' : seed}`,
      version,
      edition,
      location,
      device,
      latency_ms: latencyMs,
    };

    if (!data.recent_events) data.recent_events = [];
    data.recent_events.unshift(event);
    if (data.recent_events.length > MAX_RECENT_EVENTS) data.recent_events.pop();

    if (isRedisConfigured()) {
      await Promise.all([
        redisHIncrBy(REDIS_COUNTERS_KEY, {
          seeds_analyzed: 1,
          ...(edition === 'bedrock' ? { edition_bedrock: 1 } : { edition_java: 1 }),
          ...(latencyMs > 0 ? { total_latency_ms: latencyMs, latency_samples: 1 } : {}),
        }),
        redisLPushTrim(REDIS_EVENTS_KEY, JSON.stringify(event), MAX_RECENT_EVENTS),
      ]);
    }
    await saveAnalytics(data);
  });
}

export async function recordFind(
  preset: string,
  version: string = '1.21.4',
  matchedSeed: string = '',
  latencyMs: number = 35,
  location?: string,
  device?: string
): Promise<void> {
  return withAnalyticsMutex(async () => {
    const data = await getAnalytics();
    const today = new Date().toISOString().split('T')[0];

    data.seeds_found = (data.seeds_found || 0) + 1;
    if (latencyMs > 0) {
      data.total_latency_ms = (data.total_latency_ms || 0) + latencyMs;
      data.latency_samples = (data.latency_samples || 0) + 1;
    }

    if (!data.versions) data.versions = {};
    data.versions[version] = (data.versions[version] || 0) + 1;

    if (!data.daily_activity) data.daily_activity = {};
    if (!data.daily_activity[today]) {
      data.daily_activity[today] = { visits: 0, analyses: 0, finds: 0 };
    }
    data.daily_activity[today].finds += 1;

    const event: AnalyticsEvent = {
      id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toISOString(),
      type: 'find',
      details: `بحث عكسي [${preset}] ← ${matchedSeed}`,
      version,
      edition: 'java',
      location,
      device,
      latency_ms: latencyMs,
    };

    if (!data.recent_events) data.recent_events = [];
    data.recent_events.unshift(event);
    if (data.recent_events.length > MAX_RECENT_EVENTS) data.recent_events.pop();

    if (isRedisConfigured()) {
      await Promise.all([
        redisHIncrBy(REDIS_COUNTERS_KEY, {
          seeds_found: 1,
          ...(latencyMs > 0 ? { total_latency_ms: latencyMs, latency_samples: 1 } : {}),
        }),
        redisLPushTrim(REDIS_EVENTS_KEY, JSON.stringify(event), MAX_RECENT_EVENTS),
      ]);
    }
    await saveAnalytics(data);
  });
}
