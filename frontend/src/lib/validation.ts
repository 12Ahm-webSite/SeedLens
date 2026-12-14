export const SUPPORTED_VERSIONS = [
  '1.18.2',
  '1.19.4',
  '1.20.6',
  '1.21.1',
  '1.21.3',
  '1.21.4',
  '26.3',
  '26.4',
] as const;
export type SupportedVersion = (typeof SUPPORTED_VERSIONS)[number];
export const DEFAULT_VERSION: SupportedVersion = '1.20.6';
export const SUPPORTED_EDITIONS = ['java'] as const;

export function formatVersionOptionLabel(version: string): string {
  if (version === '1.21.4') return 'Minecraft Java 1.21.4 – 26.2';
  return `Minecraft Java ${version}`;
}

export function resolveCanonicalSeedString(data: {
  seed_string?: unknown;
  seed?: unknown;
}): string {
  if (typeof data?.seed_string === 'string' && data.seed_string.trim() !== '') {
    return data.seed_string.trim();
  }
  if (typeof data?.seed === 'string') return data.seed.trim();
  if (typeof data?.seed === 'number') return String(data.seed);
  return '';
}

export function validateEdition(edition: unknown): {
  valid: boolean;
  edition: 'java' | 'bedrock';
  error?: string;
} {
  if (edition === undefined || edition === null || edition === '') {
    return { valid: true, edition: 'java' };
  }
  if (typeof edition === 'string') {
    const norm = edition.trim().toLowerCase();
    if (norm === 'java') return { valid: true, edition: 'java' };
    if (norm === 'bedrock') {
      return {
        valid: false,
        edition: 'bedrock',
        error:
          'Bedrock Edition is currently unsupported by the Cubiomes verification engine. Only Minecraft Java Edition (1.18.2–1.21.4) is supported.',
      };
    }
  }
  return {
    valid: false,
    edition: 'java',
    error: "Unsupported edition. Currently only 'java' is supported.",
  };
}

const MIN_INT64 = BigInt('-9223372036854775808');
const MAX_INT64 = BigInt('9223372036854775807');

/**
 * Generates a cryptographically random signed 64-bit Minecraft seed string
 * uniformly across [-9223372036854775808, 9223372036854775807].
 */
export function generateRandomSeed64(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const words = new Uint32Array(2);
    globalThis.crypto.getRandomValues(words);
    const combined = (BigInt(words[0]) << BigInt(32)) | BigInt(words[1]);
    return BigInt.asIntN(64, combined).toString();
  }
  const hi = BigInt(Math.floor(Math.random() * 0x100000000));
  const lo = BigInt(Math.floor(Math.random() * 0x100000000));
  return BigInt.asIntN(64, (hi << BigInt(32)) | lo).toString();
}

/**
 * Standard Java String.hashCode() implementation.
 * Minecraft Java Edition uses this to convert non-numeric text seeds into 32-bit signed integers.
 */
export function javaStringHashCode(str: string): bigint {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (Math.imul(31, hash) + char) | 0;
  }
  return BigInt(hash);
}

export interface SeedValidationResult {
  valid: boolean;
  seedString?: string;
  error?: string;
  errorCode?: 'EMPTY' | 'OUT_OF_RANGE' | 'INVALID_PARSE' | 'INVALID_TYPE';
  isTextConverted?: boolean;
  originalInput?: string;
}

export function validateAndResolveSeed(input: unknown): SeedValidationResult {
  if (typeof input !== 'string' && typeof input !== 'number') {
    return {
      valid: false,
      error: 'Invalid seed input. Please provide a numeric or text seed.',
    };
  }

  const trimmed = String(input).trim();

  if (!trimmed) {
    return {
      valid: false,
      error: 'Seed cannot be empty. Please enter a seed number or text.',
    };
  }

  // Check if it's a numeric integer (positive or negative)
  if (/^-?\d+$/.test(trimmed)) {
    try {
      const big = BigInt(trimmed);
      if (big < MIN_INT64 || big > MAX_INT64) {
        return {
          valid: false,
          errorCode: 'OUT_OF_RANGE',
          error:
            'Seed value is out of 64-bit integer range (-9,223,372,036,854,775,808 to 9,223,372,036,854,775,807).',
        };
      }
      return {
        valid: true,
        seedString: big.toString(),
        isTextConverted: false,
        originalInput: trimmed,
      };
    } catch {
      return {
        valid: false,
        error: 'Failed to parse integer seed.',
      };
    }
  }

  // If input contains letters or characters, convert using Minecraft Java text seed hashing
  const textHash = javaStringHashCode(trimmed);
  return {
    valid: true,
    seedString: textHash.toString(),
    isTextConverted: true,
    originalInput: trimmed,
  };
}

export function validateVersion(version: unknown): {
  valid: boolean;
  version: string;
  error?: string;
} {
  if (!version) {
    return { valid: true, version: DEFAULT_VERSION };
  }

  if (typeof version !== 'string') {
    return {
      valid: false,
      version: DEFAULT_VERSION,
      error: 'Version must be a string.',
    };
  }

  const trimmedVersion = version.trim();

  // Check canonical supported versions
  if (SUPPORTED_VERSIONS.includes(trimmedVersion as SupportedVersion)) {
    return { valid: true, version: trimmedVersion };
  }

  // Support common aliases
  if (trimmedVersion === '1.18') {
    return { valid: true, version: '1.18.2' };
  }
  if (trimmedVersion === '1.19' || trimmedVersion === '1.19.2') {
    return { valid: true, version: '1.19.4' };
  }
  if (trimmedVersion === '1.20') {
    return { valid: true, version: '1.20.6' };
  }
  if (trimmedVersion === '1.21') {
    return { valid: true, version: '1.21.1' };
  }
  if (
    trimmedVersion === '1.21-wd' ||
    trimmedVersion === 'winter-drop' ||
    /^1\.21\.(?:[5-9]|1[01])$/.test(trimmedVersion) ||
    /^26\.[12]$/.test(trimmedVersion)
  ) {
    return { valid: true, version: '1.21.4' };
  }
  if (trimmedVersion === '26.3') {
    return { valid: true, version: '26.3' };
  }
  if (trimmedVersion === '26.4' || trimmedVersion === '26.4.1') {
    return { valid: true, version: '26.4' };
  }

  return {
    valid: false,
    version: trimmedVersion,
    error: `Unsupported Minecraft version '${trimmedVersion}'. Currently supported Java versions: ${SUPPORTED_VERSIONS.join(', ')}`,
  };
}

export interface VersionFeatures {
  hasAncientCity: boolean;
  hasCherryGroves: boolean;
  hasTrailRuins: boolean;
  hasTrialChambers: boolean;
  hasPaleGarden: boolean;
  hasAbandonedCamp: boolean;
}

export function getVersionFeatures(version: string): VersionFeatures {
  const res = validateVersion(version);
  const v = res.valid ? res.version : DEFAULT_VERSION;
  const is118 = v.startsWith('1.18');
  const is119 = v.startsWith('1.19');
  const is121 = v.startsWith('1.21') || v === '26.3' || v === '26.4';
  const is1214 = v === '1.21.4' || v === '26.3' || v === '26.4';

  return {
    hasAncientCity: !is118,
    hasCherryGroves: !is118 && !is119,
    hasTrailRuins: !is118 && !is119,
    hasTrialChambers: is121,
    hasPaleGarden: is1214,
    hasAbandonedCamp: v === '26.3' || v === '26.4',
  };
}

export const VERIFIED_FALLBACK_SEEDS: Record<string, string> = {
  deep_chasm_lake: '416665323',
  cherry_caldera: '416665323',
  cherry_or_crater: '416665323',
  mountain_crater: '268061904724006725',
  epic_clifftop: '100001081160328852',
  prime_building_basin: '202620262026202626',
  isolated_island: '1844674407370955161',
  pale_garden: '5385',
  anomaly: '107038380838084',
  trading_metropolis: '123456789',
  abyssal_hub: '-1467692750553100038',
  trial_or_abyssal: '-1467692750553100038',
  spawn_outpost: '123456789',
  strategic_mega_hub: '3157904808983429590',
};

export interface ResolvedWishlistParams {
  version: string;
  preset: string;
  landmarkType: string;
  clusterCategory: string;
  anomalyCategory: string;
  minScenic: number;
  minBuilding: number;
  maxDistance: number;
  fallbackSeed: string;
}

export function resolveWishlistParams(query: {
  playstylePreset?: string;
  landmarkType?: string;
  minScenicScore?: number;
  minBuildingScore?: number;
  clusterCategory?: string;
  anomalyCategory?: string;
  maxSpawnDistance?: number;
  version?: string;
}): ResolvedWishlistParams {
  const versionValidation = validateVersion(query.version || DEFAULT_VERSION);
  if (!versionValidation.valid) {
    throw new Error(versionValidation.error || 'Unsupported Minecraft version.');
  }

  const version = versionValidation.version;
  const features = getVersionFeatures(version);

  let landmarkType = query.landmarkType || 'any';
  let minScenic = query.minScenicScore ?? 0;
  let minBuilding = query.minBuildingScore ?? 0;
  let clusterCategory = query.clusterCategory || 'any';
  let maxDistance = query.maxSpawnDistance ?? 2500;
  const preset = query.playstylePreset || '';

  switch (preset) {
    case 'mega_builder':
      if (landmarkType === 'any') landmarkType = 'prime_building_basin';
      minBuilding = Math.max(minBuilding, 80);
      maxDistance = Math.min(maxDistance, 2000);
      break;
    case 'dungeon_raider':
      if (clusterCategory === 'any') {
        clusterCategory = features.hasTrialChambers
          ? 'trial_or_abyssal'
          : features.hasAncientCity
          ? 'abyssal_hub'
          : 'strategic_mega_hub';
      }
      maxDistance = Math.min(maxDistance, 2500);
      break;
    case 'aesthetic_creator':
      if (landmarkType === 'any') {
        landmarkType = features.hasCherryGroves ? 'cherry_or_crater' : 'peaks_or_cliffs';
      }
      minScenic = Math.max(minScenic, 85);
      maxDistance = Math.min(maxDistance, 3500);
      break;
    case 'castaway_survivor':
      if (landmarkType === 'any') landmarkType = 'isolated_island';
      maxDistance = Math.min(maxDistance, 1500);
      break;
    case 'economy_mogul':
      if (clusterCategory === 'any') clusterCategory = 'trading_metropolis';
      maxDistance = Math.min(maxDistance, 3000);
      break;
    case 'glitch_hunter':
      if (landmarkType === 'any') landmarkType = 'anomaly';
      maxDistance = Math.min(maxDistance, 1500);
      break;
  }

  if (!features.hasCherryGroves && landmarkType === 'cherry_caldera') {
    landmarkType = 'mountain_crater';
  }
  if (!features.hasPaleGarden && landmarkType === 'pale_garden') {
    landmarkType = features.hasCherryGroves ? 'cherry_caldera' : 'mountain_crater';
  }
  if (!features.hasAncientCity && (clusterCategory === 'abyssal_hub' || clusterCategory === 'trial_or_abyssal')) {
    clusterCategory = 'trading_metropolis';
  }

  const fallbackSeed =
    VERIFIED_FALLBACK_SEEDS[landmarkType] ||
    VERIFIED_FALLBACK_SEEDS[clusterCategory] ||
    '416665323';

  return {
    version,
    preset,
    landmarkType,
    clusterCategory,
    anomalyCategory: query.anomalyCategory || '',
    minScenic,
    minBuilding,
    maxDistance,
    fallbackSeed,
  };
}
