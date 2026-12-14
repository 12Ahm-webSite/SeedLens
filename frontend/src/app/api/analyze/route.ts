import { NextResponse } from 'next/server';
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import {
  validateAndResolveSeed,
  validateEdition,
  validateVersion,
} from '@/lib/validation';
import type { SeedLensResult } from '@/types/seedlens';
import { recordAnalyze } from '@/lib/analytics';
import { consumePublicRateLimit } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_REQUEST_BYTES = 4096;
const MAX_STDOUT_BYTES = 4 * 1024 * 1024; // 4 MB cap
const MAX_STDERR_BYTES = 64 * 1024; // 64 KB cap
const ENGINE_TIMEOUT_MS = 15000;

// Path resolution for the SeedLens CLI binary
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

  const possiblePaths = [
    path.resolve(process.cwd(), '../seedlens'),
    path.resolve(process.cwd(), 'seedlens'),
  ];

  for (const p of possiblePaths) {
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

/**
 * Extracts raw unquoted integer seed token before JSON.parse rounds 64-bit numbers (> 2^53).
 */
function extractRawSeedInput(rawBody: string, parsedSeed: unknown): unknown {
  if (typeof parsedSeed === 'number') {
    const match = rawBody.match(/"seed"\s*:\s*(-?\d+)(?=\s*[,}])/);
    if (match?.[1]) return match[1];
  }
  return parsedSeed;
}

export async function POST(req: Request) {
  const startTime = performance.now();
  try {
    const rl = await consumePublicRateLimit(req.headers, {
      scope: 'public_analyze',
      maxRequests: 25,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many analysis requests. Please retry in ${rl.retryAfterSeconds}s.` },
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
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'Request body must be a JSON object containing "seed".' },
        { status: 400 }
      );
    }

    const { seed, version, edition } = body as {
      seed?: unknown;
      version?: unknown;
      edition?: unknown;
    };

    // 1. Validate Edition honestly
    const editionValidation = validateEdition(edition);
    if (!editionValidation.valid) {
      return NextResponse.json(
        { error: editionValidation.error || 'Unsupported Minecraft edition.' },
        { status: 400 }
      );
    }

    // 2. Validate and resolve 64-bit seed without precision loss
    const canonicalInput = extractRawSeedInput(rawBody, seed);
    const seedValidation = validateAndResolveSeed(canonicalInput);
    if (!seedValidation.valid || !seedValidation.seedString) {
      return NextResponse.json(
        { error: seedValidation.error || 'Invalid seed provided.' },
        { status: 400 }
      );
    }

    // 3. Validate Minecraft Java version
    const versionValidation = validateVersion(version);
    if (!versionValidation.valid) {
      return NextResponse.json(
        { error: versionValidation.error || 'Unsupported Minecraft version.' },
        { status: 400 }
      );
    }

    // 4. Locate CLI binary
    const binaryPath = getSeedlensBinaryPath();
    if (!binaryPath) {
      console.error('[SeedLens API] Native binary unavailable in runtime environment.');
      return NextResponse.json(
        {
          error:
            'Native server analysis fallback is unavailable in this environment. Use the in-browser WebAssembly engine or ensure the compiled binary is packaged.',
        },
        { status: 503 }
      );
    }

    // 5. Execute binary with strict timeout & output buffer caps
    const scanAllStrongholds = (body as { scanAllStrongholds?: boolean }).scanAllStrongholds === true;
    const args = [seedValidation.seedString, '--version', versionValidation.version];
    if (scanAllStrongholds) {
      args.push('--all-strongholds');
    }

    const result = await new Promise<{
      stdout: string;
      stderr: string;
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolve, reject) => {
      const child = spawn(/*turbopackIgnore: true*/ binaryPath, args, {
        cwd: path.dirname(binaryPath),
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let stdoutLen = 0;
      let stderrLen = 0;
      let settled = false;

      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        try {
          child.kill('SIGKILL');
        } catch {
          // Process already exited
        }
        reject(err);
      };

      const timeoutId = setTimeout(() => {
        finishReject(new Error('Analysis timed out after 15 seconds.'));
      }, ENGINE_TIMEOUT_MS);

      child.stdout.on('data', (chunk: Buffer) => {
        stdoutLen += chunk.length;
        if (stdoutLen > MAX_STDOUT_BYTES) {
          finishReject(new Error('Engine output exceeded maximum buffer limit.'));
          return;
        }
        stdoutChunks.push(chunk);
      });

      child.stderr.on('data', (chunk: Buffer) => {
        stderrLen += chunk.length;
        if (stderrLen <= MAX_STDERR_BYTES) {
          stderrChunks.push(chunk);
        }
      });

      child.on('error', () => {
        finishReject(new Error('Failed to start native engine process.'));
      });

      child.on('close', (code, signal) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        resolve({
          stdout: Buffer.concat(stdoutChunks).toString('utf-8'),
          stderr: Buffer.concat(stderrChunks).toString('utf-8'),
          code,
          signal,
        });
      });
    });

    if (result.code !== 0) {
      console.error(`[SeedLens API] CLI exited with code ${result.code}`);
      const errLower = result.stderr.toLowerCase();
      if (errLower.includes('unsupported minecraft version')) {
        return NextResponse.json(
          { error: `Unsupported Minecraft version '${versionValidation.version}'.` },
          { status: 400 }
        );
      }
      if (errLower.includes('invalid seed') || errLower.includes('out of range')) {
        return NextResponse.json(
          { error: `The provided seed '${seedValidation.seedString}' is invalid.` },
          { status: 400 }
        );
      }

      return NextResponse.json(
        { error: 'Analysis engine failed to process the seed.' },
        { status: 500 }
      );
    }

    let parsedResult: SeedLensResult;
    try {
      parsedResult = JSON.parse(result.stdout);
    } catch {
      console.error('[SeedLens API] Failed to parse engine JSON output.');
      return NextResponse.json(
        { error: 'Failed to parse analysis results from engine.' },
        { status: 500 }
      );
    }

    const latencyMs = Math.round(performance.now() - startTime);
    try {
      await recordAnalyze(
        seedValidation.seedString,
        versionValidation.version || '1.20.6',
        editionValidation.edition,
        latencyMs
      );
    } catch {
      // Non-blocking for client
    }

    return NextResponse.json({
      ...parsedResult,
      raw_input_seed: String(canonicalInput ?? ''),
      seed_string: seedValidation.seedString,
      interpreted_from_text: seedValidation.isTextConverted,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown server error';
    console.error('[SeedLens API] Unexpected error in /api/analyze:', message);

    if (message.includes('timed out')) {
      return NextResponse.json(
        { error: 'Analysis timed out. Please try a different seed.' },
        { status: 504 }
      );
    }

    return NextResponse.json(
      { error: 'An unexpected internal error occurred during seed analysis.' },
      { status: 500 }
    );
  }
}
