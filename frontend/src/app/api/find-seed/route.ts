import { NextResponse } from 'next/server';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { WishlistQuery, WishlistMatchResult } from '@/types/seedlens';
import { resolveWishlistParams } from '@/lib/validation';
import { recordFind } from '@/lib/analytics';
import { consumePublicRateLimit } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_REQUEST_BYTES = 4096;
const MAX_STDOUT_BYTES = 512 * 1024; // 512 KB cap
const FIND_TIMEOUT_MS = 12000;

function getSeedlensBinaryPath(): string | null {
  if (process.env.SEEDLENS_BIN_PATH) {
    const p = process.env.SEEDLENS_BIN_PATH;
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) {
      try {
        fs.accessSync(p, fs.constants.X_OK);
        return p;
      } catch {
        return null;
      }
    }
    return null;
  }

  const candidates = [
    path.resolve(process.cwd(), '../seedlens'),
    path.resolve(process.cwd(), 'seedlens'),
  ];

  for (const p of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) {
      try {
        fs.accessSync(p, fs.constants.X_OK);
        return p;
      } catch {
        // Not executable
      }
    }
  }

  return null;
}

async function runSeedlensFind(
  binaryPath: string,
  args: string[]
): Promise<WishlistMatchResult | null> {
  return new Promise((resolve) => {
    const child = spawn(/*turbopackIgnore: true*/ binaryPath, ['find', ...args], {
      cwd: path.dirname(binaryPath),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    let stdoutLen = 0;
    let settled = false;

    const cleanupAndResolve = (val: WishlistMatchResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      resolve(val);
    };

    const timeoutId = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Already exited
      }
      cleanupAndResolve(null);
    }, FIND_TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutLen += chunk.length;
      if (stdoutLen > MAX_STDOUT_BYTES) {
        try {
          child.kill('SIGKILL');
        } catch {
          // Already exited
        }
        cleanupAndResolve(null);
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.on('close', (code) => {
      if (settled) return;
      if (code === 0 && stdoutLen > 0) {
        try {
          const parsed = JSON.parse(Buffer.concat(stdoutChunks).toString('utf-8')) as WishlistMatchResult;
          cleanupAndResolve(parsed);
          return;
        } catch {
          // JSON parse failed
        }
      }
      cleanupAndResolve(null);
    });

    child.on('error', () => {
      cleanupAndResolve(null);
    });
  });
}

export async function POST(req: Request) {
  const startTime = Date.now();

  try {
    const rl = await consumePublicRateLimit(req.headers, {
      scope: 'public_find',
      maxRequests: 12,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many seed-finder requests. Please retry in ${rl.retryAfterSeconds}s.` },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const rawBody = await req.text();
    if (rawBody.length > MAX_REQUEST_BYTES) {
      return NextResponse.json(
        { error: 'Request payload exceeds maximum allowed size.' },
        { status: 413 }
      );
    }

    let body: unknown;
    try {
      body = rawBody.trim() ? JSON.parse(rawBody) : {};
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'Request body must be a JSON object.' },
        { status: 400 }
      );
    }

    const query = body as WishlistQuery;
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
        {
          error:
            'Native seed-finder server fallback is unavailable in this environment. Use the in-browser WebAssembly engine.',
        },
        { status: 503 }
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
      await recordFind(params.preset || 'custom', params.version, String(cResult.seed), searchTimeMs);
    } catch {
      // Non-blocking
    }

    return NextResponse.json(cResult);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Internal server error';
    console.error('[SeedLens Find API] Unexpected error:', errorMsg);
    return NextResponse.json(
      { error: 'Internal server error during seed search.' },
      { status: 500 }
    );
  }
}
