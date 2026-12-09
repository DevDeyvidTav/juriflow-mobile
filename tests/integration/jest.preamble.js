/** Guarda fetch nativo do Node antes do jest-expo substituir. */
if (typeof global.fetch === 'function') {
  global.__NATIVE_FETCH__ = global.fetch.bind(global);
}