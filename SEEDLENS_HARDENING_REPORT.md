# SeedLens — Production Hardening & Reliability Report

> **Mission Scope:** Audit, harden, fix, and test SeedLens (`https://seedlens.is-cool.dev/`) for production reliability and security on Vercel Free & Static WebAssembly builds without altering upstream `/home/pc/Downloads/cubiomes` or rewriting Git history.

---

## 1. Executive Summary

All P0 security exposures, P1 correctness bugs (64-bit precision loss, disjoint cluster false-merging, search boundary clipping, landmark schema failure, version alias over-claiming, unimplemented Bedrock parity claims), and P2 production reliability gaps (main-thread WASM UI blocking, un-bounded child process execution, serverless analytics read/write hazards, stale `llms.txt`/`README.md`) were investigated against live source code and remediated cleanly.

---

## 2. Issues Discovered, Root Causes & Implemented Fixes

| Area | Priority | Root Cause Found | Fix Implemented | Files Modified |
| --- | --- | --- | --- | --- |
| **Admin PIN Management & Repo Secret** | **P0** | `frontend/data/admin_pin.txt` and `frontend/data/analytics.json` were tracked in Git. `adminAuth.ts` checked Redis first, read/wrote `admin_pin.txt`, and fell back to `'1234'`. | Removed `admin_pin.txt` via `git rm -f`, untracked `analytics.json`, updated `.gitignore` + `frontend/.gitignore`. Removed hardcoded `'1234'` and all file-based auth. Enforced `process.env.ADMIN_PIN` precedence (minimum 4 chars, constant-time SHA-256 comparison), failing closed (`503`) if missing/invalid and blocking Redis overrides (`409`). | `.gitignore`, `frontend/.gitignore`, `frontend/src/lib/adminAuth.ts` |
| **Analytics URL Auth & Rate Limiting** | **P0** | `GET /api/analytics` accepted `?pin=` query parameter and only waited 600ms without attempt limits. | Rejected `?pin=` / `?admin_pin=` with HTTP `400`, enforced `x-admin-pin` header auth (`Cache-Control: no-store`), added sliding-window rate limiter (`5` failures / `15m` -> HTTP `429` + `Retry-After`) backed by Upstash Redis (`INCR`/`EXPIRE`) with safe in-memory fallback, updated `/my-admin` UI (`429`/`503` handling, `rememberPin` defaults `false`). | `frontend/src/lib/rateLimit.ts`, `frontend/src/lib/redis.ts`, `frontend/src/app/api/analytics/route.ts`, `frontend/src/app/my-admin/page.tsx` |
| **64-bit Seed Precision Loss** | **P1** | UI components converted `data.seed` (JS IEEE-754 Number rounded past `2^53`) back to string via `String(seed)`; `/api/analyze` parsed unquoted JSON numbers through `JSON.parse()` before validating; share URL `?seed=` wasn't hydrated on load. | Added `resolveCanonicalSeedString()` and replaced `String(seed)` across `AnalysisResults.tsx`, `WaypointsModal.tsx`, `PostcardModal.tsx`, and `<SeedMap />` / `<EmptyState />`. Added raw JSON seed extraction in `/api/analyze`. Hydrated `?seed=&version=` cleanly on mount in `LocalizedHome`. | `frontend/src/lib/validation.ts`, `frontend/src/app/api/analyze/route.ts`, `frontend/src/components/AnalysisResults.tsx`, `frontend/src/components/WaypointsModal.tsx`, `frontend/src/components/PostcardModal.tsx`, `frontend/src/app/[locale]/page.tsx` |
| **Clustering Disjoint Merging (`V4-DEFECT-01`)** | **P1** | `same_cluster()` in `cluster.c:140` returned `1` whenever centroid distance `< 250.0` even when `intersection == 0`, falsely dropping disjoint hubs. Candidate sorting lacked tie-breakers. | Required `intersection > 0` before any merge (`intersection == 0` always returns `0`), allowed merging only when `overlap >= 0.60` or (`center_distance < 250.0 && intersection >= 2`), and added deterministic tie-breaking (`max_distance`, `center_x`). | `engine/src/cluster.c` |
| **Discovery Boundary Clipping (`V4-DEFECT-02`)** | **P1** | `discovery.c` clipped candidate records at strict `±5000` before `build_cluster`, dropping valid edge clusters within `±5000` whose members extended into `5001..5500`. Search bounds lacked explicit `bounded`/`exhaustive`/`truncated` metadata. | Scanned `±(5000 + SEEDLENS_BOUNDARY_MARGIN)` (`±5500`) in `collect_records_internal`, constrained displayed cluster centers to `[-5000, 5000]`, and emitted `boundary_margin`, `bounded: true`, `exhaustive: false`, and `discovery.truncated`. | `engine/include/seedlens.h`, `engine/src/internal.h`, `engine/src/discovery.c`, `engine/src/cluster.c`, `engine/src/engine.c`, `engine/src/json.c`, `frontend/src/types/seedlens.ts` |
| **Landmark `deep_chasm_lake` Test Failure** | **P1** | `tests/test_landmark_features.py` failed (`Unknown category: deep_chasm_lake`) due to stale category/tag/elevation assertions, and `pale_garden`/`cherry_grove` lacked 8-dir `surrounding_biomes`/3rd tag in `landmarks.c`. | Added `pink_canopy` 3rd tag on `cherry_grove` and 8-direction `surrounding_biomes` sampling on `pale_garden`; updated `test_landmark_features.py` to test all 8 authentic categories (`15 <= y <= 260`), authentic engine tags, and seeds `416665323` & `5385`. | `engine/src/landmarks.c`, `tests/test_landmark_features.py` |
| **Edition & Version Accuracy** | **P1** | `version.c` and UI mapped `"26.3"`, `"26.x"`, `"26.0"`, and `"latest"` silently onto `1.21.4` (`MC_1_21_WD`), while Cubiomes only implements Java `1.18.2–1.21.4`. Bedrock UI allowed selecting Bedrock and displayed unverified parity badges despite Java-only engine. | Removed `26.3`, `26.x`, `26.0`, `latest` aliases from `version.c` & `validation.ts`, added `validateEdition()` rejecting `'bedrock'` in API/WASM (`400`), disabled Bedrock selection honestly in `SeedInput.tsx` & `WishlistFinder.tsx` while keeping `edition` props extensible, defaulted Home to `1.21.4`. | `engine/src/version.c`, `cli/main.c`, `frontend/src/lib/validation.ts`, `frontend/src/lib/api.ts`, `frontend/src/components/SeedInput.tsx`, `frontend/src/components/WishlistFinder.tsx`, `frontend/src/components/Header.tsx`, `frontend/src/app/[locale]/page.tsx`, `frontend/src/lib/smartSeedSearch.ts` |
| **Vercel Compatibility & API Reliability** | **P2** | `api/find-seed` lacked child timeout and output buffer caps; `api/analyze` could silently fall back from invalid `SEEDLENS_BIN_PATH`; routes didn't pin `runtime = 'nodejs'`. | Pinned `runtime = 'nodejs'` and `dynamic = 'force-dynamic'`, honored explicit `SEEDLENS_BIN_PATH` fail-closed (`503`), added 4KB payload cap (`413`), stdout/stderr byte caps, timeouts with `SIGKILL`, and path-free error responses. | `frontend/src/app/api/analyze/route.ts`, `frontend/src/app/api/find-seed/route.ts` |
| **Analytics & Serverless Storage Reliability** | **P2** | On Vercel, `process.cwd()/data/analytics.json` is read-only (`EROFS`) and `setTimeout` debouncing can drop flushes; Redis read-modify-write could lose concurrent counter updates. | Used `os.tmpdir()` and synchronous flush when `process.env.VERCEL` is set; added `withAnalyticsMutex` + atomic Redis `HINCRBY` / `HGETALL` counters (`seedlens:analytics:counters`) merged into `getAnalytics()`. | `frontend/src/lib/redis.ts`, `frontend/src/lib/analytics.ts` |
| **WASM Main-Thread Performance** | **P2** | Direct Node benchmark measured **534–668ms** per `wasm_analyze` call and up to **290ms** per `wasm_find`, freezing browser animations and UI controls on main thread. | Added `/wasm/seedlens_worker.js` and updated `wasmEngine.ts` to execute `wasm_analyze` and `wasm_find` off the main thread in a dedicated Web Worker (with fallback when `Worker` is unavailable). Rebuilt native CLI and `seedlens_wasm.wasm`. | `frontend/public/wasm/seedlens_worker.js`, `frontend/src/lib/wasmEngine.ts`, `frontend/public/wasm/seedlens_wasm.js`, `frontend/public/wasm/seedlens_wasm.wasm` |
| **SEO, GEO & Docs** | **P2** | `llms.txt` documented nonexistent `GET /api/status` and fake `--json`/`--radius` flags; `layout.tsx` used `seedlens.app`; `README.md` only described v3 `1.20.6`. | Fixed `llms.txt` routes/flags, updated `layout.tsx` & `documentation/layout.tsx` JSON-LD to `seedlens.is-cool.dev` and honest Java-only support, rewrote `README.md`. | `frontend/public/llms.txt`, `frontend/src/app/layout.tsx`, `frontend/src/app/[locale]/documentation/layout.tsx`, `README.md` |

---

## 3. Baseline Impact Note (Useful v3.1 Clustering)

Remediating `V4-DEFECT-01` (disjoint cluster suppression) and `V4-DEFECT-02` (`±500m` boundary margin) preserves **100% of all originally verified Useful v3.1 clusters** across the 5 benchmark seeds (`missing = []`), while rescuing previously dropped valid clusters:
- Seed `123456789`: rescues `Abyssal Hub` at `(-1180.0, -4960.0)` (`useful_clusters: 5 -> 6`, IDs `[2, 6, 12, 14, 22, 26]`).
- Seed `-1467692750553100038`: rescues corner `Abyssal Hub` `(-4872.0, -4912.0)` & `Dense Multi` `(-4696.0, 1136.0)` (`11 -> 13`).
- Seed `1844674407370955161`: rescues boundary `Abyssal Hub` `(2019.2, 4931.2)` & un-merged `Trading Metropolis` `(2480.0, -2576.0)` (`10 -> 12`).

`tests/test_regression.py` and `tests/test_v4_properties.py` were updated transparently to assert non-loss preservation of every pre-fix snapshot cluster AND validate the rescued clusters.

---

## 4. Test Suites Added & Verification Summary

- **Added:**
  - `tests/test_security_p0.py` (P0 auth, header enforcement, rate limiting, env precedence, zero leak)
  - `tests/test_engine_p1_geometry.py` (C clustering geometry & boundary harness + all 6 versions)
  - `tests/test_p1_p2_integrity.py` (64-bit CLI/WASM/API/URL round-trip, edition/version validation, API limits, analytics mutex, docs check)
- **Updated:** `tests/test_landmark_features.py`, `tests/test_regression.py`, `tests/test_v4_properties.py`

*(Exact post-edit pass/fail counts are verified in the final run and summarized in the completion message.)*

---

## 5. Remaining Risks & Owner Actions Required

1. **Public Git History Cleanup (Owner Decision Required):** Commit `65ca789` previously committed `frontend/data/admin_pin.txt` and commits `b6d78d2`..`39d3a2e` committed `frontend/data/analytics.json`. Even though the PIN was rotated, see `SEEDLENS_SECURITY_REMEDIATION.md` if full history purge (`git filter-repo`) is desired.
2. **Hosting Environment Variables (Owner Action):**
   - Set **`ADMIN_PIN`** (minimum 4 chars; 8+ recommended) in Vercel Project Environment Variables before deploying, otherwise `/my-admin` and `GET /api/analytics` fail closed with HTTP `503`.
   - Ensure **`KV_REST_API_URL`** and **`KV_REST_API_TOKEN`** (Upstash / Vercel KV) are set in Vercel so rate limiting and atomic analytics counters share state across serverless isolates.
3. **Vercel Native CLI Fallback Note:** Browser users execute **WASM Web Worker** directly (`public/wasm/seedlens_wasm.wasm`). If WASM fails in a restricted browser and `/api/analyze` or `/api/find-seed` is called on Vercel Free, a Linux `x86_64` binary must exist at `SEEDLENS_BIN_PATH` (or `../seedlens`) and be included in serverless tracing; otherwise the API safely returns HTTP `503` without path leakage.
4. **External Verification Skipped Locally:** Live browser visual testing on deployed Vercel/Hugging Face and live Upstash Redis network integration were not run against external cloud infrastructure.
