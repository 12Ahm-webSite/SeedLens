# SeedLens — Testing & Verification Guide

---

## 1. Prerequisites

- **C/Native Toolchain:** `gcc`/`cc`, `make`, compiled Cubiomes static lib (`~/Downloads/cubiomes/build/libcubiomes_static.a`).
- **WASM Toolchain (to rebuild browser engine):** Emscripten SDK (`source ~/.emsdk/emsdk_env.sh`).
- **Node & Python:** Node.js `v20+` (`npm` dependencies installed inside `frontend/`), Python `3.10+`.

---

## 2. Building Native Binary & WebAssembly Worker

```bash
cd /home/pc/Desktop/SeedLens

# Rebuild C static library & native CLI binary (./seedlens)
make -C engine clean && make -C engine && rm -f seedlens && make

# Rebuild WebAssembly bundle (/frontend/public/wasm/seedlens_wasm.{js,wasm})
source ~/.emsdk/emsdk_env.sh
make wasm
```

---

## 3. Running All Verification Suites

```bash
cd /home/pc/Desktop/SeedLens

# P0 Security Hardening (auth config, ?pin= block, rate limiting, secret hygiene)
python3 tests/test_security_p0.py

# P1 Clustering Geometry & Boundary Margin Unit/Integration Tests
python3 tests/test_engine_p1_geometry.py

# P1/P2 Integrity (64-bit seeds CLI/WASM/API/URL, edition/version rules, API caps, mutex, docs)
python3 tests/test_p1_p2_integrity.py

# Landmark Multi-Feature Schema (all 8 categories incl. deep_chasm_lake)
python3 tests/test_landmark_features.py

# Regression Suite (10 Suites across boundary, CLI, versions & discovery isolation)
python3 tests/test_regression.py

# v4 Property, Baseline Preservation, Finder & Anomaly Suite
python3 tests/test_v4_properties.py

# Admin / API Next.js Route Isolation
python3 tests/test_api_admin_isolation.py
```

---

## 4. Validating 64-bit Seeds End-to-End

To verify zero IEEE-754 rounding (`> 2^53`):
1. Run CLI with `INT64_MAX` & `INT64_MIN`:
   ```bash
   ./seedlens 9223372036854775807 --version 1.21.4 | grep seed_string
   ./seedlens -9223372036854775808 --version 1.21.4 | grep seed_string
   ```
2. Verify automated round-trip assertions (JSON unquoted number preservation, WASM output, `resolveCanonicalSeedString`, URL share param encode/decode, copy/bookmark) inside `tests/test_p1_p2_integrity.py`.

---

## 5. Validating WASM Worker & Production Builds

```bash
cd /home/pc/Desktop/SeedLens/frontend

# TypeScript static check
npx tsc --noEmit

# Full Next.js production SSR/API build (Vercel target)
npm run build

# Full Static Export build (Hugging Face / CDN target -> frontend/out/)
npm run build:static
```

Check `frontend/public/wasm/seedlens_worker.js` and `frontend/out/wasm/` exist after static export. Ensure `git diff --check` exits `0` cleanly.
