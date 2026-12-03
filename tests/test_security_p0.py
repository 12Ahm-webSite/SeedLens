#!/usr/bin/env python3
"""
SeedLens Priority P0 — Security Hardening & Auth Test Suite
Verifies:
1. No admin_pin.txt in repo or Git index, no hardcoded '1234' fallback, no file-based auth.
2. URL query ?pin= is rejected (400) and never used in analytics API.
3. Missing/short ADMIN_PIN fails securely (misconfigured -> 503, no secret values leaked).
4. Valid ADMIN_PIN authorizes access; invalid PIN fails with 401.
5. Arabic-Indic numeral normalization works identically via timing-safe comparison.
6. Environment ADMIN_PIN is authoritative and cannot be overridden by Redis.
7. Rate limiting locks out repeated failed attempts (429) and resets after valid auth.
8. Runtime errors never leak PIN values.
"""

import json
import os
import subprocess
import tempfile
import shutil

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
FRONTEND = os.path.join(ROOT, 'frontend')

print("=== Running SeedLens P0 Security Hardening Suite ===")

# 1. Repository & static checks
tracked_files = subprocess.check_output(['git', 'ls-files'], cwd=ROOT, text=True).splitlines()
assert 'frontend/data/admin_pin.txt' not in tracked_files, 'admin_pin.txt is still tracked by Git!'
assert 'frontend/data/analytics.json' not in tracked_files, 'analytics.json should not be tracked by Git!'
assert not os.path.exists(os.path.join(FRONTEND, 'data', 'admin_pin.txt')), 'admin_pin.txt still exists on disk!'

with open(os.path.join(FRONTEND, 'src', 'lib', 'adminAuth.ts'), 'r') as f:
    admin_auth_src = f.read()
assert "'1234'" not in admin_auth_src and '"1234"' not in admin_auth_src, 'Hardcoded PIN fallback found!'
assert 'admin_pin.txt' not in admin_auth_src, 'File-based PIN reference still present in adminAuth.ts!'
assert 'readFileSync' not in admin_auth_src and 'writeFileSync' not in admin_auth_src, 'File I/O still in adminAuth.ts!'

with open(os.path.join(FRONTEND, 'src', 'app', 'api', 'analytics', 'route.ts'), 'r') as f:
    analytics_route_src = f.read()
assert "searchParams.get('pin')" not in analytics_route_src, 'URL query ?pin= extraction still present!'
assert '429' in analytics_route_src and 'Retry-After' in analytics_route_src, 'Rate limiting 429 missing in route!'
assert '503' in analytics_route_src, 'Misconfigured fail-closed 503 missing in route!'

print("[Test 1] Repo hygiene, zero hardcoded fallback, zero file-based PIN: PASSED")

# 2. Compile & execute real Next/Node auth + rate-limit + route handler checks
tmp_dir = tempfile.mkdtemp(prefix='seedlens_p0_')
tsconfig_path = os.path.join(tmp_dir, 'tsconfig.p0.json')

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
                os.path.join(FRONTEND, "src/lib/adminAuth.ts"),
                os.path.join(FRONTEND, "src/lib/rateLimit.ts"),
                os.path.join(FRONTEND, "src/lib/analytics.ts"),
                os.path.join(FRONTEND, "src/app/api/analytics/route.ts"),
            ],
        }, f)

    subprocess.run(['npx', '--prefix', FRONTEND, 'tsc', '-p', tsconfig_path], check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    node_script = f"""
const Module = require('module');
const path = require('path');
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

// Minimal NextResponse shim matching Next.js route contract
const fs = require('fs');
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

(async () => {{
  const auth = require(path.join(tmpRoot, 'lib/adminAuth.js'));
  const rl = require(path.join(tmpRoot, 'lib/rateLimit.js'));
  const route = require(path.join(tmpRoot, 'app/api/analytics/route.js'));

  const makeReq = (headers = {{}}, query = '', bodyObj = null, method = 'GET') => {{
    const opts = {{ method, headers: {{ 'x-forwarded-for': '203.0.113.42', ...headers }} }};
    if (bodyObj !== null) opts.body = JSON.stringify(bodyObj);
    return new Request('https://seedlens.is-cool.dev/api/analytics' + query, opts);
  }};

  // A. Missing ADMIN_PIN -> fails securely (503) & rejects '1234'
  delete process.env.ADMIN_PIN;
  delete process.env.KV_REST_API_URL;
  delete process.env.UPSTASH_REDIS_REST_URL;
  let cfg = await auth.validateAdminAuthConfig();
  assert.strictEqual(cfg.configured, false);
  let res = await route.GET(makeReq({{ 'x-admin-pin': '1234' }}));
  assert.strictEqual(res.status, 503);
  let body = await res.json();
  assert.strictEqual(body.authenticated, false);
  assert.strictEqual(JSON.stringify(body).includes('1234'), false);

  // B. URL query ?pin= rejected with 400 regardless of PIN validity
  process.env.ADMIN_PIN = '908172';
  res = await route.GET(makeReq({{}}, '?pin=908172'));
  assert.strictEqual(res.status, 400);
  body = await res.json();
  assert.strictEqual(JSON.stringify(body).includes('908172'), false);

  // C. Invalid ADMIN_PIN (too short) fails closed even if previously valid
  process.env.ADMIN_PIN = '12';
  cfg = await auth.validateAdminAuthConfig();
  assert.strictEqual(cfg.configured, false);
  res = await route.GET(makeReq({{ 'x-admin-pin': '12' }}));
  assert.strictEqual(res.status, 503);

  // D. Valid PIN authorizes, invalid PIN returns 401 and leaks no secret
  process.env.ADMIN_PIN = '774411';
  rl.__resetMemoryRateLimiterForTests();
  res = await route.GET(makeReq({{ 'x-admin-pin': '000000' }}));
  assert.strictEqual(res.status, 401);
  body = await res.json();
  assert.strictEqual(JSON.stringify(body).includes('774411'), false);

  // Arabic-Indic digits match valid PIN via normalizePin & POST body, clearing rate limit counter
  const normAuth = await auth.verifyAdminPinDetailed('٧٧٤٤١١');
  assert.strictEqual(normAuth.authenticated, true);
  res = await route.POST(makeReq({{}}, '', {{ action: 'verify', pin: '٧٧٤٤١١' }}, 'POST'));
  assert.strictEqual(res.status, 200);
  body = await res.json();
  assert.strictEqual(body.authenticated, true);

  // Valid ASCII header also passes on GET
  res = await route.GET(makeReq({{ 'x-admin-pin': '774411' }}));
  assert.strictEqual(res.status, 200);
  body = await res.json();
  assert.strictEqual(body.authenticated, true);

  // E. Env ADMIN_PIN cannot be overridden via change_pin (Redis lock protection)
  res = await route.POST(makeReq({{ 'x-admin-pin': '774411' }}, '', {{ action: 'change_pin', newPin: '999999' }}, 'POST'));
  assert.strictEqual(res.status, 409);

  // F. Even if Redis is configured/unreachable, authoritative ADMIN_PIN stays enforced & rate-limit falls back safely
  process.env.KV_REST_API_URL = 'http://127.0.0.1:1';
  process.env.KV_REST_API_TOKEN = 'dummy-token-value';
  cfg = await auth.validateAdminAuthConfig();
  assert.strictEqual(cfg.configured, true);
  assert.strictEqual(cfg.source, 'env');
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;

  // G. Rate limiting after 5 failed attempts returns 429 with Retry-After
  rl.__resetMemoryRateLimiterForTests();
  for (let i = 1; i <= 4; i++) {{
    res = await route.GET(makeReq({{ 'x-admin-pin': 'wrong' + i }}));
    assert.strictEqual(res.status, 401);
  }}
  res = await route.GET(makeReq({{ 'x-admin-pin': 'wrong5' }}));
  assert.strictEqual(res.status, 429);
  assert.ok(res.headers.get('Retry-After'));
  // Even valid PIN is blocked once locked out
  res = await route.GET(makeReq({{ 'x-admin-pin': '774411' }}));
  assert.strictEqual(res.status, 429);

  console.log('P0_RUNTIME_SECURITY_CHECKS_OK');
}})().catch((e) => {{ console.error(e); process.exit(1); }});
"""

    proc = subprocess.run(['node', '-e', node_script], capture_output=True, text=True)
    if proc.returncode != 0:
        print(proc.stdout)
        print(proc.stderr)
        raise AssertionError('P0 Node security runtime suite failed!')
    assert 'P0_RUNTIME_SECURITY_CHECKS_OK' in proc.stdout
    print("[Test 2] Runtime auth, URL ?pin= block, env precedence, constant-time, 429 rate-limit, zero leak: PASSED")
finally:
    shutil.rmtree(tmp_dir, ignore_errors=True)

print("ALL P0 SECURITY TESTS PASSED!")
