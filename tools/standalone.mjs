/**
 * Package a self-contained LAYR page. No fetch polyfill, CDN or server.
 * Usage from the source root: node tools/standalone.mjs . /tmp/LAYR.html
 * The only build-time dependency of this script is esbuild.
 */
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { resolve, extname } from 'node:path';
const { build } = createRequire(import.meta.url)('esbuild');
const root = resolve(process.argv[2] || '.');
const out = resolve(process.argv[3] || 'LAYR.html');
const read = (path) => readFileSync(resolve(root, path));
const mime = {
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
};
const type = (file) => mime[extname(file)] || 'application/octet-stream';
const dataUri = (path) => 'data:' + type(path) + ';base64,' + read(path).toString('base64');
const escapeScript = (text) => text.replace(/<\/script/gi, '<\\/script');
const entries = ['mesh.worker', 'vision.worker', 'studio'];
async function bundle(entry) {
  const { outputFiles } = await build({
    entryPoints: [resolve(root, 'js/' + entry + '.js')],
    external: ['node:*', 'module', 'fs', 'path', 'worker_threads'],
    platform: 'browser',
    target: 'es2022',
    format: 'esm',
    minify: true,
    charset: 'utf8',
    bundle: true,
    write: false,
    legalComments: 'inline',
  });
  return outputFiles[0].text;
}
const [mesh, vision, app] = await Promise.all(entries.map(bundle));
const code = [
  'const __LAYR_FILES__=Object.create(null);',
  String.raw`function restore(name,type,b64){
    let bytes;
    if(typeof Uint8Array.fromBase64==='function')bytes=Uint8Array.fromBase64(b64);
    else{
      const text=atob(b64);
      bytes=new Uint8Array(text.length);
      for(let i=0;i<bytes.length;i++)bytes[i]=text.charCodeAt(i);
    }
    __LAYR_FILES__[name]=URL.createObjectURL(new Blob([bytes],{type}));
  }
  function addWorker(name,source){
    const table='const __LAYR_FILES__='+JSON.stringify(__LAYR_FILES__)+';\n';
    __LAYR_FILES__[name]=URL.createObjectURL(new Blob([table,source],{type:'text/javascript'}));
  }`,
];
const assets = ['vendor/ort-wasm-simd-threaded.mjs', 'vendor/ort-simd.bin'];
for (const folder of ['scenes', 'models']) {
  for (const file of readdirSync(resolve(root, folder)).sort())
    if (!file.startsWith('.')) assets.push(folder + '/' + file);
}
for (const file of assets) {
  const base64 = read(file).toString('base64');
  code.push(
    'restore(' + JSON.stringify(file) + ',' + JSON.stringify(type(file)) + ',"' + base64 + '");',
  );
}
code.push(
  'addWorker("js/mesh.worker.js",' + JSON.stringify(mesh) + ');',
  'addWorker("js/vision.worker.js",' + JSON.stringify(vision) + ');',
  'document.getElementById("poster").src=__LAYR_FILES__["scenes/orbit.webp"];',
  app,
);

const licenses = Object.fromEntries(
  readdirSync(resolve(root, 'licenses'))
    .sort()
    .filter((f) => f.endsWith('.txt'))
    .map((f) => [f, read('licenses/' + f).toString('utf8')]),
);
const css = read('studio.css')
  .toString()
  .replace(/url\((assets\/[^)]+)\)/g, (_, file) => 'url(' + dataUri(file) + ')');
let template = read('index.html')
  .toString('utf8')
  .replace(/ *<link rel="preload".+\n/g, '')
  .replaceAll('assets/layr.svg', dataUri('assets/layr.svg'))
  .replace(' src="scenes/orbit.webp"', '')
  .replace(/ *<meta property="og:image"[^>]+>\n/, '')
  .replace('<link rel="stylesheet" href="studio.css">', () => '<style>' + css + '</style>')
  .replace(
    '<script type="module" src="js/studio.js"></script>',
    () =>
      '<script type="application/json" id="third-party-licenses">' +
      escapeScript(JSON.stringify(licenses)) +
      '</script>\n' +
      '<script type="module">' +
      escapeScript(code.join('\n')) +
      '</script>',
  );
if (out === resolve(root, 'index.html')) throw Error('Choose a separate output file');
writeFileSync(out, template);
console.log('Built', out, (statSync(out).size / 1048576).toFixed(2), 'MiB');
