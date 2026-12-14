/* eslint-disable no-restricted-globals */
const WASM_ASSET_VER = '264a';
importScripts('/wasm/seedlens_wasm.js?v=' + WASM_ASSET_VER);

let modulePromise = null;

function getModule() {
  if (!modulePromise) {
    if (typeof SeedLensWasmModule !== 'function') {
      return Promise.reject(new Error('SeedLensWasmModule missing inside Web Worker.'));
    }
    modulePromise = SeedLensWasmModule({
      locateFile: function (file) {
        return '/wasm/' + file + '?v=' + WASM_ASSET_VER;
      },
    }).catch(function (err) {
      modulePromise = null;
      throw err;
    });
  }
  return modulePromise;
}

self.onmessage = async function (event) {
  const data = event.data || {};
  const id = data.id;
  const fn = data.fn;
  const argTypes = data.argTypes || [];
  const args = data.args || [];

  try {
    const mod = await getModule();

    if (data.type === 'biome_tile') {
      const size = data.size | 0;
      const ptr = mod.ccall(
        'wasm_render_biome_tile',
        'number',
        ['string', 'string', 'number', 'number', 'number', 'number'],
        [data.seed, data.version, data.cbScale | 0, data.rx | 0, data.rz | 0, size]
      );
      if (!ptr) {
        throw new Error('wasm_render_biome_tile returned null pointer.');
      }
      const byteLen = size * size * 4;
      const out = new Uint8ClampedArray(byteLen);
      out.set(mod.HEAPU8.subarray(ptr, ptr + byteLen));
      mod.ccall('wasm_free', null, ['number'], [ptr]);
      self.postMessage({ id: id, ok: true, buffer: out.buffer, size: size }, [out.buffer]);
      return;
    }

    const ptr = mod.ccall(fn, 'number', argTypes, args);
    if (!ptr) {
      throw new Error('WASM call ' + fn + ' returned null pointer.');
    }
    const rawJson = mod.UTF8ToString(ptr);
    mod.ccall('wasm_free', null, ['number'], [ptr]);
    self.postMessage({ id: id, ok: true, rawJson: rawJson });
  } catch (err) {
    self.postMessage({
      id: id,
      ok: false,
      error: err && err.message ? err.message : 'WASM worker execution failed.',
    });
  }
};
