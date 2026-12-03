/* eslint-disable no-restricted-globals */
importScripts('/wasm/seedlens_wasm.js');

let modulePromise = null;

function getModule() {
  if (!modulePromise) {
    if (typeof SeedLensWasmModule !== 'function') {
      return Promise.reject(new Error('SeedLensWasmModule missing inside Web Worker.'));
    }
    modulePromise = SeedLensWasmModule({
      locateFile: function (file) {
        return '/wasm/' + file;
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
