import { NextResponse } from 'next/server';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { WishlistQuery, WishlistMatchResult } from '@/types/seedlens';
import { resolveWishlistParams } from '@/lib/validation';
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
    let params;
    try {
      params = resolveWishlistParams(query);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unsupported Minecraft version.';
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const binaryPath = getSeedlensBinaryPath();
    if (!binaryPath) {
      return NextResponse.json(
        { error: 'SeedLens analysis engine binary is currently unavailable.' },
        { status: 500 }
      );
    }

    const baseArgs: string[] = ['--version', params.version];
    if (params.preset) baseArgs.push('--preset', params.preset);
    if (params.landmarkType && params.landmarkType !== 'any') baseArgs.push('--landmark', params.landmarkType);
    if (params.clusterCategory && params.clusterCategory !== 'any') baseArgs.push('--cluster', params.clusterCategory);
    if (params.minScenic > 0) baseArgs.push('--min-scenic', String(params.minScenic));
    if (params.minBuilding > 0) baseArgs.push('--min-building', String(params.minBuilding));
    if (params.maxDistance > 0) baseArgs.push('--max-dist', String(params.maxDistance));

    const randomStart = Math.floor(Math.random() * 1000000000000) + 1;
    let cResult = await runSeedlensFind(binaryPath, [
      ...baseArgs,
      '--max-seeds',
      '5000',
      '--start-seed',
      String(randomStart),
    ]);

    if (!cResult || !cResult.seed) {
      cResult = await runSeedlensFind(binaryPath, [
        '--version',
        params.version,
        ...(params.landmarkType !== 'any' ? ['--landmark', params.landmarkType] : []),
        ...(params.clusterCategory !== 'any' && params.landmarkType === 'any'
          ? ['--cluster', params.clusterCategory]
          : []),
        '--max-seeds',
        '150',
        '--start-seed',
        params.fallbackSeed,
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
      await recordFind(params.preset || 'custom', params.version, cResult.seed, searchTimeMs);
    } catch {
      // Non-blocking
    }

    return NextResponse.json(cResult);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}
