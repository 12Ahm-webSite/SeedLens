# SeedLens — Minecraft Java Seed Intelligence & Spatial Analyzer

SeedLens is a deterministic Minecraft **Java Edition** seed analysis, spatial clustering, 3D landmark discovery, worldgen anomaly detection, and interactive map application powered by a C99 + [cubiomes](https://github.com/Cubitect/cubiomes) engine compiled to both native Linux CLI and WebAssembly (executed off the main thread in a Web Worker).

- **Live Web App:** https://seedlens.is-cool.dev
- **Documentation:** https://seedlens.is-cool.dev/en/documentation (English) · https://seedlens.is-cool.dev/ar/documentation (Arabic RTL)

---

## Honest Platform Support

| Capability | Status | Details |
| --- | --- | --- |
| **Minecraft Edition** | **Java Edition** | Deterministic verification covers Java worldgen via Cubiomes. Bedrock Edition is **not supported** and is explicitly disabled in the UI/API. |
| **Java Versions** | `1.18.2`, `1.19.4`, `1.20.6`, `1.21.1`, `1.21.3`, `1.21.4` | Valid documented aliases: `1.18`, `1.19`, `1.19.2`, `1.20`, `1.21`, `1.21-wd`, `winter-drop`. Unsupported versions are rejected explicitly. |
| **64-bit Seeds** | Full `int64` range | `-9223372036854775808` to `9223372036854775807` preserved via canonical `seed_string`, plus Java `String.hashCode()` text seeds. |
| **Search Bounds** | Bounded `[-5000, 5000]` | Overworld search covers `[-5000, 5000]` blocks with a `+500m` clustering margin (`±5500`) so edge clusters remain complete (`bounded: true, exhaustive: false`). |

---

## Architecture

- **`engine/` (C99 + Cubiomes static lib):**
  - `version.c`, `discovery.c`, `cluster.c`, `analysis.c`, `explanation.c`, `landmarks.c`, `anomalies.c`, `finder.c`, `engine.c`, `json.c`, `wasm_api.c`.
  - Reads cubiomes headers/library from `CUBIOMES_DIR` without modifying upstream cubiomes sources.
- **`cli/main.c` → `./seedlens`:** Standalone Linux executable outputting structured JSON to `stdout`.
- **`frontend/` (Next.js 16 + React 19 + Tailwind + Leaflet):**
  - **WASM-first browser engine (`public/wasm/seedlens_worker.js` + `seedlens_wasm.wasm`):** Runs `wasm_analyze` and `wasm_find` in a dedicated Web Worker to avoid blocking the main UI thread.
  - **Optional Node.js API routes (`/api/analyze`, `/api/find-seed`, `/api/analytics`):** Run on Node runtime with request size caps, child process timeouts, buffer caps, header-based admin authentication (`x-admin-pin`), and rate limiting (`429`).
  - Supports **Static Export (`npm run build:static`)** for WASM-only static hosting (e.g., Hugging Face Spaces) as well as **Vercel Free**.

---

## Building from Source

### 1. Native Engine & CLI
Requires `gcc`/`cc` and compiled cubiomes (`libcubiomes_static.a` in `CUBIOMES_DIR/build`, default `~/Downloads/cubiomes`):
```bash
make -C engine clean && make -C engine
rm -f seedlens && make
```

### 2. WebAssembly + Web Worker Bundle
Requires Emscripten (`emcc`):
```bash
source ~/.emsdk/emsdk_env.sh
make wasm
```

### 3. Frontend & Production Builds
```bash
cd frontend
npm ci
npx tsc --noEmit
npm run build         # Next.js SSR / API build (Vercel)
npm run build:static  # Static WASM-only export into frontend/out/
```

---

## CLI Usage

```bash
./seedlens <seed> [--version <1.18.2|1.19.4|1.20.6|1.21.1|1.21.3|1.21.4>]
./seedlens find [--version <ver>] [--preset <preset>] [--landmark <type>] \
                [--cluster <cat>] [--anomaly <cat>] [--min-scenic <n>] \
                [--min-building <n>] [--max-dist <n>] [--start-seed <n>] [--max-seeds <n>]
./seedlens --help
```

---

## Running Tests

See [SEEDLENS_TESTING_GUIDE.md](SEEDLENS_TESTING_GUIDE.md) for full details:
```bash
python3 tests/test_security_p0.py
python3 tests/test_regression.py
python3 tests/test_v4_properties.py
python3 tests/test_engine_p1_geometry.py
python3 tests/test_landmark_features.py
python3 tests/test_api_admin_isolation.py
```

---

## Production Security & Deployment Notes

- Admin analytics (`/my-admin`, `/api/analytics`) require server environment variable `ADMIN_PIN` (minimum 4 chars) sent via `x-admin-pin` request header. Never store plaintext PIN files in Git or pass PINs in URL query strings.
- On Vercel Free with multiple serverless instances, configure Upstash / Vercel KV (`KV_REST_API_URL` + `KV_REST_API_TOKEN`) for shared rate limiting and atomic Redis analytics counters.
- On Vercel Free, verify `wasm` static assets are served under `/wasm/`; native CLI server fallback (`/api/analyze`) requires the Linux binary to be present and executable if WASM is disabled/blocked.

---

## License & Acknowledgements

- SeedLens is licensed under the [MIT License](LICENSE).
- Powered by [cubiomes](https://github.com/Cubitect/cubiomes) by Cubitect (MIT License).
