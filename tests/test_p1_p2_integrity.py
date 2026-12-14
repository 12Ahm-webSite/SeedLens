#!/usr/bin/env python3
"""
SeedLens Priorities P1/P2 — 64-bit Seed Preservation, Edition/Version Accuracy,
API Reliability, Analytics Mutex/Serverless Safety, and Docs Integrity Suite
"""

import json
import os
import subprocess
import tempfile
import shutil

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
FRONTEND = os.path.join(ROOT, 'frontend')
BIN_PATH = os.path.join(ROOT, 'seedlens')
WASM_JS = os.path.join(FRONTEND, 'public', 'wasm', 'seedlens_wasm.js')
WORKER_JS = os.path.join(FRONTEND, 'public', 'wasm', 'seedlens_worker.js')

SEEDS_64BIT = [
    '0',
    '1',
    '-1',
    '123456789',
    '9223372036854775807',
    '-9223372036854775808',
    '202620262026202626',
    '-1467692750553100038',
    '739208174635920481',
]

print("=== Running SeedLens P1/P2 Integrity Suite ===")

# 1. Native CLI & WASM 64-bit preservation
for s in SEEDS_64BIT:
    proc = subprocess.run([BIN_PATH, s, '--version', '1.21.4'], cwd=ROOT, capture_output=True, text=True)
    assert proc.returncode == 0, f"CLI failed on seed {s}: {proc.stderr}"
    parsed = json.loads(proc.stdout)
    assert parsed['seed_string'] == s, f"CLI seed_string mismatch: {parsed.get('seed_string')} != {s}"

print(f"[Test 1] Native CLI preserves all {len(SEEDS_64BIT)} 64-bit seeds cleanly: PASSED")

# 2. Version accuracy: CLI supports 1.18.2..26.3 and rejects unsupported future aliases (26.4, 26.x, latest, bedrock)
for bad_ver in ['26.4', '26.x', '26.0', 'latest', 'bedrock', '1.17', '1.22']:
    proc = subprocess.run([BIN_PATH, '123456789', '--version', bad_ver], cwd=ROOT, capture_output=True, text=True)
    assert proc.returncode == 1, f"CLI should reject unsupported version '{bad_ver}'!"
    assert 'unsupported' in proc.stderr.lower(), f"Expected unsupported message for '{bad_ver}', got: {proc.stderr}"

for ver, canon in [
    ('1.18.2', '1.18.2'), ('1.18', '1.18.2'),
    ('1.19.4', '1.19.4'), ('1.19', '1.19.4'), ('1.19.2', '1.19.4'),
    ('1.20.6', '1.20.6'), ('1.20', '1.20.6'),
    ('1.21.1', '1.21.1'), ('1.21', '1.21.1'),
    ('1.21.3', '1.21.3'),
    ('1.21.4', '1.21.4'), ('1.21-wd', '1.21.4'), ('winter-drop', '1.21.4'),
    ('26.2', '1.21.4'), ('26.3', '26.3'),
]:
    proc = subprocess.run([BIN_PATH, '123456789', '--version', ver], cwd=ROOT, capture_output=True, text=True)
    assert proc.returncode == 0, f"CLI failed on valid version/alias '{ver}'"
    assert json.loads(proc.stdout)['minecraft_version'] == canon

print("[Test 2] Version & Edition CLI validation (strict canonical + 26.3 profile): PASSED")

# 3. Compile frontend validation, api/analyze, api/find-seed, wasmEngine, bookmarks, analytics
tmp_dir = tempfile.mkdtemp(prefix='seedlens_p12_')
tsconfig_path = os.path.join(tmp_dir, 'tsconfig.p12.json')

try:
    with open(tsconfig_path, 'w') as f:
        json.dump({
            "extends": os.path.join(FRONTEND, "tsconfig.json"),
            "compilerOptions": {
                "noEmit": False,
                "noEmitOnError": False,
                "module": "commonjs",
                "moduleResolution": "node",
                "rootDir": os.path.join(FRONTEND, "src"),
                "outDir": tmp_dir,
            },
            "include": [
                os.path.join(FRONTEND, "src/lib/validation.ts"),
                os.path.join(FRONTEND, "src/lib/bookmarks.ts"),
                os.path.join(FRONTEND, "src/lib/analytics.ts"),
                os.path.join(FRONTEND, "src/lib/redis.ts"),
                os.path.join(FRONTEND, "src/lib/rateLimit.ts"),
                os.path.join(FRONTEND, "src/app/api/analytics/route.ts"),
                os.path.join(FRONTEND, "src/app/api/analyze/route.ts"),
                os.path.join(FRONTEND, "src/app/api/find-seed/route.ts"),
            ],
        }, f)

    subprocess.run(['npx', '--prefix', FRONTEND, 'tsc', '-p', tsconfig_path],
                   check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    node_script = f"""
const Module = require('module');
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const tmpRoot = {json.dumps(tmp_dir)};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent, isMain, opts) {{
  if (req.startsWith('@/')) {{
    req = path.join(tmpRoot, req.slice(2));
  }} else if (req === 'next/server') {{
    return path.join(tmpRoot, 'next_server_shim.js');
  }}
  return origResolve.call(this, req, parent, isMain, opts);
}};

fs.writeFileSync(path.join(tmpRoot, 'next_server_shim.js'), `
class NextResponse {{
  constructor(body, init = {{}}) {{
    this.body = body;
    this.status = init.status || 200;
    this.headers = new Headers(init.headers || {{}});
  }}
  async json() {{ return JSON.parse(this.body); }}
  static json(data, init = {{}}) {{
    return new NextResponse(JSON.stringify(data), init);
  }}
}}
module.exports = {{ NextResponse }};
`);

const SeedLensWasmModule = require({json.dumps(WASM_JS)});
const validation = require(path.join(tmpRoot, 'lib/validation.js'));
const analytics = require(path.join(tmpRoot, 'lib/analytics.js'));
const analyzeRoute = require(path.join(tmpRoot, 'app/api/analyze/route.js'));
const findRoute = require(path.join(tmpRoot, 'app/api/find-seed/route.js'));

(async () => {{
  const seeds = {json.dumps(SEEDS_64BIT)};

  // A. WASM 64-bit round-trip + JSON parse/serialize preservation
  const wasmMod = await SeedLensWasmModule({{
    locateFile: (f) => path.join({json.dumps(os.path.dirname(WASM_JS))}, f),
  }});
  for (const s of seeds) {{
    const ptr = wasmMod.ccall('wasm_analyze', 'number', ['string', 'string'], [s, '1.21.4']);
    const rawJson = wasmMod.UTF8ToString(ptr);
    wasmMod.ccall('wasm_free', null, ['number'], [ptr]);
    const parsed = JSON.parse(rawJson);
    assert.strictEqual(parsed.seed_string, s, 'WASM seed_string corrupted for ' + s);
    // Even after IEEE-754 number corruption in parsed.seed, resolveCanonicalSeedString must recover exact string
    assert.strictEqual(validation.resolveCanonicalSeedString(parsed), s);
    // Simulated copy/paste + URL share encode/decode + bookmark JSON round-trip
    const encoded = encodeURIComponent(validation.resolveCanonicalSeedString(parsed));
    const decoded = new URLSearchParams('seed=' + encoded).get('seed');
    const serialized = JSON.stringify({{ seed: decoded }});
    const reParsed = JSON.parse(serialized);
    assert.strictEqual(reParsed.seed, s);
  }}

  // B. Validation rules: Bedrock disabled, 26.4/26.x/latest rejected, 26.3 supported
  assert.strictEqual(validation.validateEdition('java').valid, true);
  assert.strictEqual(validation.validateEdition('bedrock').valid, false);
  for (const bad of ['26.4', '26.x', 'latest', '1.17']) {{
    assert.strictEqual(validation.validateVersion(bad).valid, false, 'Version should fail: ' + bad);
  }}
  for (const good of ['1.18.2', '1.19.4', '1.20.6', '1.21.1', '1.21.3', '1.21.4', '26.3']) {{
    assert.strictEqual(validation.validateVersion(good).valid, true, 'Version should pass: ' + good);
  }}

  // C. /api/analyze handles unquoted AND quoted 64-bit JSON seeds, rejects Bedrock, caps payload, hides paths
  process.env.SEEDLENS_BIN_PATH = {json.dumps(BIN_PATH)};
  process.env.ANALYTICS_DIR = path.join(tmpRoot, 'analytics_out');

  // Unquoted 9223372036854775807 in raw JSON!
  let req = new Request('https://seedlens.is-cool.dev/api/analyze', {{
    method: 'POST',
    headers: {{ 'Content-Type': 'application/json' }},
    body: '{{"seed": 9223372036854775807, "version": "1.21.4"}}',
  }});
  let res = await analyzeRoute.POST(req);
  assert.strictEqual(res.status, 200);
  let json = await res.json();
  assert.strictEqual(json.seed_string, '9223372036854775807');

  // Unquoted -9223372036854775808 in raw JSON!
  req = new Request('https://seedlens.is-cool.dev/api/analyze', {{
    method: 'POST',
    headers: {{ 'Content-Type': 'application/json' }},
    body: '{{"seed": -9223372036854775808, "version": "1.21.4"}}',
  }});
  res = await analyzeRoute.POST(req);
  assert.strictEqual(res.status, 200);
  json = await res.json();
  assert.strictEqual(json.seed_string, '-9223372036854775808');

  // Bedrock rejected cleanly with 400
  req = new Request('https://seedlens.is-cool.dev/api/analyze', {{
    method: 'POST',
    headers: {{ 'Content-Type': 'application/json' }},
    body: JSON.stringify({{ seed: '123456789', version: '1.21.4', edition: 'bedrock' }}),
  }});
  res = await analyzeRoute.POST(req);
  assert.strictEqual(res.status, 400);

  // Oversized payload rejected cleanly with 413
  req = new Request('https://seedlens.is-cool.dev/api/analyze', {{
    method: 'POST',
    headers: {{ 'Content-Type': 'application/json' }},
    body: JSON.stringify({{ seed: '1', version: '1.21.4', pad: 'x'.repeat(5000) }}),
  }});
  res = await analyzeRoute.POST(req);
  assert.strictEqual(res.status, 413);

  // Missing binary returns 503 and leaks ZERO internal paths
  process.env.SEEDLENS_BIN_PATH = '/nonexistent/secret/path/seedlens';
  req = new Request('https://seedlens.is-cool.dev/api/analyze', {{
    method: 'POST',
    headers: {{ 'Content-Type': 'application/json' }},
    body: JSON.stringify({{ seed: '123456789', version: '1.21.4' }}),
  }});
  res = await analyzeRoute.POST(req);
  assert.strictEqual(res.status, 503);
  const errTxt = JSON.stringify(await res.json());
  assert.strictEqual(errTxt.includes('/nonexistent/secret/path'), false);

  // find-seed missing binary also fails cleanly with 503 and leaks zero paths
  req = new Request('https://seedlens.is-cool.dev/api/find-seed', {{
    method: 'POST',
    headers: {{ 'Content-Type': 'application/json' }},
    body: JSON.stringify({{ playstylePreset: 'mega_builder', version: '1.21.4' }}),
  }});
  res = await findRoute.POST(req);
  assert.strictEqual(res.status, 503);

  // D. Concurrent analytics updates preserve exact total count via mutex
  delete process.env.SEEDLENS_BIN_PATH;
  await analytics.resetAnalytics();
  await Promise.all(
    Array.from({{ length: 20 }}, (_, i) => analytics.recordVisit('v_' + i, {{ edition: 'java', country: 'US' }}))
  );
  const st = await analytics.getAnalytics();
  assert.strictEqual(st.total_visits, 20);
  assert.strictEqual(st.unique_visitors, 20);
  assert.strictEqual(st.recent_events.length, 20);

  // E. Public endpoint rate limits (429 + Retry-After on excess floods per IP)
  const rl = require(path.join(tmpRoot, 'lib/rateLimit.js'));
  const analyticsRoute = require(path.join(tmpRoot, 'app/api/analytics/route.js'));
  rl.__resetMemoryRateLimiterForTests();

  // find-seed: 12 allowed, 13th returns 429
  process.env.SEEDLENS_BIN_PATH = '/nonexistent/bin';
  for (let i = 1; i <= 12; i++) {{
    const r = await findRoute.POST(new Request('https://seedlens.is-cool.dev/api/find-seed', {{
      method: 'POST',
      headers: {{ 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.10' }},
      body: JSON.stringify({{ playstylePreset: 'mega_builder', version: '1.21.4' }}),
    }}));
    assert.strictEqual(r.status, 503);
  }}
  const blockedFind = await findRoute.POST(new Request('https://seedlens.is-cool.dev/api/find-seed', {{
    method: 'POST',
    headers: {{ 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.10' }},
    body: JSON.stringify({{ playstylePreset: 'mega_builder', version: '1.21.4' }}),
  }}));
  assert.strictEqual(blockedFind.status, 429);
  assert.ok(blockedFind.headers.get('Retry-After'));

  // Different IP is still allowed
  const otherIpFind = await findRoute.POST(new Request('https://seedlens.is-cool.dev/api/find-seed', {{
    method: 'POST',
    headers: {{ 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.11' }},
    body: JSON.stringify({{ playstylePreset: 'mega_builder', version: '1.21.4' }}),
  }}));
  assert.strictEqual(otherIpFind.status, 503);

  // track_visit: 45 allowed, 46th returns 429
  for (let i = 1; i <= 45; i++) {{
    const r = await analyticsRoute.POST(new Request('https://seedlens.is-cool.dev/api/analytics', {{
      method: 'POST',
      headers: {{ 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.55' }},
      body: JSON.stringify({{ action: 'track_visit', visitorHash: 'u' + i }}),
    }}));
    assert.strictEqual(r.status, 200);
  }}
  const blockedTrack = await analyticsRoute.POST(new Request('https://seedlens.is-cool.dev/api/analytics', {{
    method: 'POST',
    headers: {{ 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.55' }},
    body: JSON.stringify({{ action: 'track_visit', visitorHash: 'u46' }}),
  }}));
  assert.strictEqual(blockedTrack.status, 429);
  assert.ok(blockedTrack.headers.get('Retry-After'));

  // F. Mock Upstash REST server verifying atomic HINCRBY, HGETALL, LPUSH, LTRIM & LRANGE
  const http = require('http');
  const kvStrings = new Map();
  const kvHashes = new Map();
  const kvLists = new Map();

  const execCmd = (cmd) => {{
    const op = String(cmd[0] || '').toUpperCase();
    const k = String(cmd[1] || '');
    if (op === 'SET') {{ kvStrings.set(k, String(cmd[2] ?? '')); return 'OK'; }}
    if (op === 'GET') return kvStrings.has(k) ? kvStrings.get(k) : null;
    if (op === 'DEL') {{ kvStrings.delete(k); kvHashes.delete(k); kvLists.delete(k); return 1; }}
    if (op === 'INCR') {{ const n = Number(kvStrings.get(k) || 0) + 1; kvStrings.set(k, String(n)); return n; }}
    if (op === 'TTL') return 60;
    if (op === 'EXPIRE') return 1;
    if (op === 'HINCRBY') {{
      const h = kvHashes.get(k) || new Map();
      const f = String(cmd[2]);
      const nxt = (h.get(f) || 0) + Number(cmd[3]);
      h.set(f, nxt);
      kvHashes.set(k, h);
      return nxt;
    }}
    if (op === 'LPUSH') {{
      const lst = kvLists.get(k) || [];
      lst.unshift(String(cmd[2]));
      kvLists.set(k, lst);
      return lst.length;
    }}
    if (op === 'LTRIM') {{
      const lst = kvLists.get(k) || [];
      const start = Number(cmd[2]);
      const stop = Number(cmd[3]);
      kvLists.set(k, lst.slice(start, stop + 1));
      return 'OK';
    }}
    return null;
  }};

  const srv = http.createServer((reqSrv, resSrv) => {{
    let b = '';
    reqSrv.on('data', (c) => (b += c));
    reqSrv.on('end', () => {{
      resSrv.setHeader('Content-Type', 'application/json');
      const u = reqSrv.url || '';
      if (u.startsWith('/get/')) {{
        const key = decodeURIComponent(u.slice(5));
        resSrv.end(JSON.stringify({{ result: kvStrings.has(key) ? kvStrings.get(key) : null }}));
      }} else if (u.startsWith('/hgetall/')) {{
        const key = decodeURIComponent(u.slice(9));
        const h = kvHashes.get(key);
        const flat = [];
        if (h) for (const [fk, fv] of h.entries()) flat.push(fk, String(fv));
        resSrv.end(JSON.stringify({{ result: flat }}));
      }} else if (u.startsWith('/lrange/')) {{
        const parts = u.slice(8).split('/');
        const key = decodeURIComponent(parts[0]);
        const start = Number(parts[1] || 0);
        const stop = Number(parts[2] || 29);
        const lst = (kvLists.get(key) || []).slice(start, stop + 1);
        resSrv.end(JSON.stringify({{ result: lst }}));
      }} else if (u === '/pipeline') {{
        const cmds = JSON.parse(b);
        resSrv.end(JSON.stringify(cmds.map((c) => ({{ result: execCmd(c) }}))));
      }} else {{
        const cmd = JSON.parse(b);
        resSrv.end(JSON.stringify({{ result: execCmd(cmd) }}));
      }}
    }});
  }});

  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  process.env.KV_REST_API_URL = `http://127.0.0.1:${{port}}`;
  process.env.KV_REST_API_TOKEN = 'mock-upstash-token';

  await analytics.resetAnalytics();
  await Promise.all(
    Array.from({{ length: 35 }}, (_, i) => analytics.recordAnalyze('seed_' + i, '1.21.4', 'java', 15, 'US', 'desktop'))
  );
  const redisSnap = await analytics.getAnalytics();
  assert.strictEqual(redisSnap.seeds_analyzed, 35);
  assert.strictEqual(redisSnap.recent_events.length, 30); // LTRIM capped at 30 atomically!

  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  delete process.env.SEEDLENS_BIN_PATH;
  await new Promise((r) => srv.close(r));

  console.log('P1_P2_NODE_INTEGRITY_OK');
}})().catch((e) => {{ console.error(e); process.exit(1); }});
"""

    proc = subprocess.run(['node', '-e', node_script], capture_output=True, text=True)
    if proc.returncode != 0:
        print(proc.stdout)
        print(proc.stderr)
        raise AssertionError('P1/P2 Node runtime check failed!')
    assert 'P1_P2_NODE_INTEGRITY_OK' in proc.stdout
    print("[Test 3] WASM 64-bit seeds, Edition/Version TS validation, API limits & analytics mutex: PASSED")
finally:
    shutil.rmtree(tmp_dir, ignore_errors=True)

# 4. Worker & SEO/Docs integrity checks
assert os.path.exists(WORKER_JS), 'WASM Web Worker script missing!'
with open(WORKER_JS, 'r') as f:
    assert 'seedlens_wasm.js' in f.read()

with open(os.path.join(FRONTEND, 'public', 'llms.txt'), 'r') as f:
    llms = f.read()
assert '/api/status' not in llms, 'llms.txt still references nonexistent /api/status!'
assert '--json' not in llms and '--radius' not in llms, 'llms.txt still references unsupported CLI flags!'

with open(os.path.join(FRONTEND, 'src', 'app', 'layout.tsx'), 'r') as f:
    layout_src = f.read()
assert 'seedlens.app' not in layout_src, 'layout.tsx still contains old seedlens.app fallback URL!'

print("[Test 4] WASM Web Worker, llms.txt & JSON-LD metadata integrity: PASSED")
print("ALL P1 & P2 INTEGRITY TESTS PASSED!")
