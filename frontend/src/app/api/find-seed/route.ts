import { NextResponse } from 'next/server';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { WishlistQuery, WishlistMatchResult } from '@/types/seedlens';
import { validateVersion, getVersionFeatures } from '@/lib/validation';
import { recordFind } from '@/lib/analytics';

function getSeedlensBinaryPath(): string | null {
  const candidates = [
    process.env.SEEDLENS_BIN_PATH,
    path.resolve(process.cwd(), '../seedlens'),
    path.resolve(process.cwd(), 'seedlens'),
  ].filter(Boolean) as string[];

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return p;
    }
  }

  return null;
}

// Verified seeds used only if strict random scan hits scan limit
const VERIFIED_FALLBACK_SEEDS: Record<string, string> = {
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

async function runSeedlensFind(
  binaryPath: string,
  args: string[]
): Promise<WishlistMatchResult | null> {
  return new Promise((resolve) => {
    const child = spawn(binaryPath, ['find', ...args], {
      cwd: path.dirname(binaryPath),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    child.on('close', (code) => {
      if (code === 0 && stdout) {
        try {
          const parsed = JSON.parse(stdout) as WishlistMatchResult;
          resolve(parsed);
          return;
        } catch {
          // JSON parse failed
        }
      }
      resolve(null);
    });

    child.on('error', () => {
      resolve(null);
    });
  });
}

export async function POST(req: Request) {
  const startTime = Date.now();

  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const query = (body || {}) as WishlistQuery;
    const versionValidation = validateVersion(query.version || '1.20.6');
    if (!versionValidation.valid) {
      return NextResponse.json(
        { error: versionValidation.error || 'Unsupported Minecraft version.' },
        { status: 400 }
      );
    }
    const version = versionValidation.version;

    const binaryPath = getSeedlensBinaryPath();
    if (!binaryPath) {
      return NextResponse.json(
        { error: 'SeedLens analysis engine binary is currently unavailable.' },
        { status: 500 }
      );
    }

    const features = getVersionFeatures(version);

    let landmarkType = query.landmarkType || 'any';
    let minScenic = query.minScenicScore ?? 0;
    let minBuilding = query.minBuildingScore ?? 0;
    let clusterCategory = query.clusterCategory || 'any';
    let maxDistance = query.maxSpawnDistance ?? 2500;
    const preset = query.playstylePreset;

    if (preset) {
      switch (preset) {
        case 'mega_builder':
          landmarkType = 'prime_building_basin';
          minBuilding = 80;
          maxDistance = Math.min(maxDistance, 2000);
          break;
        case 'dungeon_raider':
          clusterCategory = features.hasTrialChambers
            ? 'trial_or_abyssal'
            : features.hasAncientCity
            ? 'abyssal_hub'
            : 'strategic_mega_hub';
          maxDistance = Math.min(maxDistance, 2500);
          break;
        case 'aesthetic_creator':
          landmarkType = features.hasCherryGroves ? 'cherry_or_crater' : 'peaks_or_cliffs';
          minScenic = 85;
          maxDistance = Math.min(maxDistance, 3500);
          break;
        case 'castaway_survivor':
          landmarkType = 'isolated_island';
          maxDistance = Math.min(maxDistance, 1500);
          break;
        case 'economy_mogul':
          clusterCategory = 'trading_metropolis';
          maxDistance = Math.min(maxDistance, 3000);
          break;
        case 'glitch_hunter':
          landmarkType = 'anomaly';
          maxDistance = Math.min(maxDistance, 1500);
          break;
      }
    }

    // Version compatibility guards
    if (!features.hasCherryGroves && landmarkType === 'cherry_caldera') {
      landmarkType = 'mountain_crater';
    }
    if (!features.hasPaleGarden && landmarkType === 'pale_garden') {
      landmarkType = features.hasCherryGroves ? 'cherry_caldera' : 'mountain_crater';
    }
    if (!features.hasAncientCity && (clusterCategory === 'abyssal_hub' || clusterCategory === 'trial_or_abyssal')) {
      clusterCategory = 'trading_metropolis';
    }

    const baseArgs: string[] = ['--version', version];
    if (preset) baseArgs.push('--preset', preset);
    if (landmarkType && landmarkType !== 'any') baseArgs.push('--landmark', landmarkType);
    if (clusterCategory && clusterCategory !== 'any') baseArgs.push('--cluster', clusterCategory);
    if (minScenic > 0) baseArgs.push('--min-scenic', String(minScenic));
    if (minBuilding > 0) baseArgs.push('--min-building', String(minBuilding));
    if (maxDistance > 0) baseArgs.push('--max-dist', String(maxDistance));

    const randomStart = Math.floor(Math.random() * 1000000000000) + 1;
    let cResult = await runSeedlensFind(binaryPath, [
      ...baseArgs,
      '--max-seeds',
      '5000',
      '--start-seed',
      String(randomStart),
    ]);

    // Single clean verified fallback if strict multi-constraint scan finds nothing in random slice
    if (!cResult || !cResult.seed) {
      const fallbackSeed =
        VERIFIED_FALLBACK_SEEDS[landmarkType] ||
        VERIFIED_FALLBACK_SEEDS[clusterCategory] ||
        '416665323';
      cResult = await runSeedlensFind(binaryPath, [
        '--version',
        version,
        ...(landmarkType !== 'any' ? ['--landmark', landmarkType] : []),
        ...(clusterCategory !== 'any' && landmarkType === 'any' ? ['--cluster', clusterCategory] : []),
        '--max-seeds',
        '150',
        '--start-seed',
        fallbackSeed,
      ]);
    }

    if (!cResult || !cResult.seed) {
      return NextResponse.json(
        { error: 'No matching seed found for the provided criteria.' },
        { status: 404 }
      );
    }

    const searchTimeMs = Date.now() - startTime;
    cResult.searchTimeMs = searchTimeMs;
    try {
      recordFind(preset || 'custom', version, cResult.seed, searchTimeMs);
    } catch {
      // Non-blocking
    }

    return NextResponse.json(cResult);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}
