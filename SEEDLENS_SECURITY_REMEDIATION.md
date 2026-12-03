# SeedLens — Security Remediation Log (P0)

> Strictly zero secrets, PIN values, tokens, or personal visitor records appear in this document.

---

## 1. Secret Exposure & Git History Findings

- **`frontend/data/admin_pin.txt`**:
  - Found tracked in the working tree and public Git history (originally added in commit `65ca789`).
  - **Action Taken (Working Tree & Index):** Deleted from disk and Git index via `git rm -f frontend/data/admin_pin.txt`. Added ignore rules (`admin_pin.txt`, `**/admin_pin.txt`, `.env*`) to root `.gitignore` and `frontend/.gitignore`.
- **`frontend/data/analytics.json`**:
  - Found tracked across 11 commits (`b6d78d2` through `39d3a2e`). Schema inspection confirmed only aggregate counts, pseudo-random client `visitor_hashes` (`usr_*`), `LOCAL` / country/city labels, and truncated seed history — no raw IP addresses (`geo.ts` hashes IPs with SHA-256).
  - **Action Taken:** Untracked via `git rm --cached frontend/data/analytics.json` and ignored in `.gitignore` + `frontend/.gitignore` so future analytics writes are never committed to the public repository.
- **Public Bundle Check:** Verified `frontend/public/` contains no `.env*`, `admin_pin.txt`, or private analytics data.

---

## 2. Admin Authentication Hardening (`frontend/src/lib/adminAuth.ts`)

1. **Removed Hardcoded Fallback:** Eliminated `'1234'` fallback completely.
2. **Removed File-Based Auth:** Removed all `fs`/`path` reads and writes targeting `admin_pin.txt`.
3. **Authoritative Environment Secret Precedence:**
   - `process.env.ADMIN_PIN` is strictly authoritative whenever defined (`>= 4` chars after `normalizePin`).
   - If `ADMIN_PIN` is explicitly set in env but invalid (`< 4` chars), verification **fails closed** (`misconfigured: true`, HTTP `503`) without falling back to Redis.
   - Redis (`seedlens:admin_pin`) is consulted **only** when `process.env.ADMIN_PIN` is unset; Redis can never override an environment `ADMIN_PIN`, and `change_pin` rejects (`409`) attempts to mutate PIN dynamically while env `ADMIN_PIN` is active.
4. **Fail-Closed & Timing-Safe:** Missing configuration returns `{ authenticated: false, misconfigured: true }` (`503`) instead of weak default credentials. Valid comparisons hash both inputs with SHA-256 before `crypto.timingSafeEqual` so PIN length is never leaked via timing.
5. **No Secret Logging:** Errors log static diagnostic strings only — never candidate PINs, configured PINs, or tokens.

---

## 3. Analytics Endpoint Authorization (`frontend/src/app/api/analytics/route.ts`)

- **URL Query PIN Prohibited:** Removed `searchParams.get('pin')`. Any request containing `?pin=` or `?admin_pin=` on `GET` or `POST` immediately receives HTTP `400` without reading or logging the query parameter.
- **Header-Based Auth:** `GET /api/analytics` reads strictly from `x-admin-pin`. Authenticated responses send `Cache-Control: no-store`.
- **`my-admin` Client Updates (`frontend/src/app/my-admin/page.tsx`):**
  - Sends `x-admin-pin` header cleanly on all admin actions (`verify`, `reset`, `change_pin`, `refresh`).
  - Defaults `rememberPin` to `false` to avoid unsolicited `localStorage` persistence.
  - Handles HTTP `429` rate-limit lockouts and `503` unconfigured server states cleanly.

---

## 4. Rate Limiting (`frontend/src/lib/rateLimit.ts` + `frontend/src/lib/redis.ts`)

- **Policy:** Maximum `5` failed admin PIN attempts per `15 minutes` (`900s`) per hashed client IP (`auth_rl:admin_auth:<sha256_prefix>`).
- **Distributed Backend (Upstash/Vercel KV REST):** Uses atomic Redis `INCR` + `TTL`/`EXPIRE` pipeline via `redisIncrWithExpiry()`, cleared via `redisDel()` upon successful authentication.
- **Serverless Fallback Safety:** If Redis is unconfigured or unreachable, falls back to a bounded in-memory `Map` (`MEMORY_MAX_KEYS = 2000`) within the active Node isolate and fails safely without crashing. *(Limitation: without Redis on multi-instance Vercel serverless, rate-limit counters are isolated per warm container instance; Upstash/Vercel KV is recommended in production.)*
- **Response:** Exceeded limits immediately return HTTP `429 Too Many Requests` with `Retry-After` and `Cache-Control: no-store` headers before PIN verification executes.

---

## 5. Remaining Manual Security Actions (Owner)

1. **Optional Git History Purge:** Because Git history was not rewritten by policy, commit `65ca789` (containing the old rotated `admin_pin.txt`) remains in historical commits on GitHub. If zero trace in historical commits is required, run `git filter-repo --invert-paths --path frontend/data/admin_pin.txt --path frontend/data/analytics.json` offline and force-push coordinated with collaborators (note: rewrites commit SHAs). *(Owner confirmed current PIN was already rotated.)*
2. **Production Environment Variables:** Verify `ADMIN_PIN`, `KV_REST_API_URL`, and `KV_REST_API_TOKEN` are configured in Vercel Project Settings before deploying this branch.
