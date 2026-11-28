import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const rootDir = path.resolve(import.meta.dirname, '..');
const apiDir = path.join(rootDir, 'src', 'app', 'api');
const tmpApiDir = path.join(rootDir, '.tmp-export-api');
const mwFile = path.join(rootDir, 'src', 'middleware.ts');
const tmpMwFile = path.join(rootDir, '.tmp-export-middleware.ts');
const devTypesDir = path.join(rootDir, '.next', 'dev', 'types');
const tmpDevTypesDir = path.join(rootDir, '.tmp-export-dev-types');
const wasmJs = path.join(rootDir, 'public', 'wasm', 'seedlens_wasm.js');
const wasmBin = path.join(rootDir, 'public', 'wasm', 'seedlens_wasm.wasm');
const outDir = path.join(rootDir, 'out');

if (!fs.existsSync(wasmJs) || !fs.existsSync(wasmBin)) {
  console.error('Error: WASM artifacts missing in public/wasm/. Run `make wasm` from repo root first.');
  process.exit(1);
}

function restore() {
  if (fs.existsSync(tmpApiDir) && !fs.existsSync(apiDir)) {
    fs.renameSync(tmpApiDir, apiDir);
  }
  if (fs.existsSync(tmpMwFile) && !fs.existsSync(mwFile)) {
    fs.renameSync(tmpMwFile, mwFile);
  }
  if (fs.existsSync(tmpDevTypesDir) && !fs.existsSync(devTypesDir)) {
    fs.renameSync(tmpDevTypesDir, devTypesDir);
  }
}

process.on('SIGINT', () => {
  restore();
  process.exit(130);
});
process.on('SIGTERM', () => {
  restore();
  process.exit(143);
});

try {
  // Next.js static export refuses server Route Handlers & Middleware; stash temporarily
  if (fs.existsSync(apiDir)) {
    fs.renameSync(apiDir, tmpApiDir);
  }
  if (fs.existsSync(mwFile)) {
    fs.renameSync(mwFile, tmpMwFile);
  }
  if (fs.existsSync(devTypesDir)) {
    fs.rmSync(tmpDevTypesDir, { recursive: true, force: true });
    fs.renameSync(devTypesDir, tmpDevTypesDir);
  }

  fs.rmSync(outDir, { recursive: true, force: true });

  execSync('npx next build', {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      STATIC_EXPORT: '1',
      NEXT_PUBLIC_STATIC_EXPORT: '1',
    },
  });

  // Ensure Hugging Face Static Space metadata README.md sits at bundle root
  const hfReadme = `---
title: SeedLens
emoji: "\u{1F9ED}"
colorFrom: green
colorTo: pink
sdk: static
pinned: false
---

# SeedLens — Minecraft Seed Intelligence (Static + WebAssembly)

Static build powered directly by the SeedLens C99 + Cubiomes WebAssembly engine (\`/wasm/seedlens_wasm.wasm\`).
`;
  fs.writeFileSync(path.join(outDir, 'README.md'), hfReadme, 'utf8');
  console.log('\nStatic export complete! Output bundle ready at:', outDir);
} finally {
  restore();
}
