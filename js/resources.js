// The web build resolves every resource relative to the application root.
// The optional single-file build provides an equivalent set of Blob URLs.
export const bundled = typeof __LAYR_FILES__ !== 'undefined';
export function asset(path) {
  if (bundled) {
    if (!Object.hasOwn(__LAYR_FILES__, path)) throw Error('缺少内嵌资源 ' + path);
    return __LAYR_FILES__[path];
  }
  return new URL('../' + path, import.meta.url).href;
}
export function worker(name) {
  return new Worker(asset('js/' + name + '.worker.js'), { type: 'module' });
}
