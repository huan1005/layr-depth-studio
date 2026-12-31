import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { root, modules } from './common.mjs';
const read = (path) => readFileSync(new URL(path, root));
const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');
const { examples } = await modules('scenes');
const { parts } = await modules('weights');

test('the packaged ONNX graphs are complete, correctly ordered and offline', () => {
  const model = Buffer.concat(parts.map((file) => gunzipSync(read(file))));
  assert.equal(model.byteLength, 27258801);
  assert.equal(sha(model), 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d');
  assert.equal(
    sha(read('models/yunet.onnx')),
    '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
  );
  const wasm = gunzipSync(read('vendor/ort-simd.bin'));
  assert.equal(sha(wasm), '71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4');
  assert.equal(WebAssembly.validate(wasm), true);
  for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'mediabunny.min.mjs'])
    assert.ok(read('vendor/' + f).length > 1024);
});
test('all six scenes have local previews and matching depth dimensions', () => {
  assert.equal(new Set(examples.map((item) => item.id)).size, 6);
  for (const item of examples) {
    assert.ok(item.src.startsWith(root.href));
    assert.ok(item.thumb.startsWith(root.href));
    const color = read(item.src),
      depth = read(item.depthSrc);
    assert.equal(color.subarray(8, 12).toString(), 'WEBP');
    assert.equal(read(item.thumb).subarray(8, 12).toString(), 'WEBP');
    assert.equal(depth.subarray(1, 4).toString(), 'PNG');
    const w = item.id === 'orbit' ? 2048 : 1792;
    assert.equal(depth.readUInt32BE(16), w);
    assert.equal(depth.readUInt32BE(20), (w * 9) / 16);
    assert.equal(depth[24], 8);
  }
  for (const key of ['orbit-matte.png', 'orbit-plate-depth.png', 'orbit-plate.webp'])
    assert.ok(read('scenes/' + key).length > 1024);
});
test('no external scripts, styles or assets are required for the web shell', () => {
  const html = read('index.html').toString();
  assert.doesNotMatch(html, /\b(?:src|href)=["'](?:https?:)?\/\//i);
  for (const [, path] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(read(path).length > 0);
  for (const [, path] of read('studio.css')
    .toString()
    .matchAll(/url\(["']?([^"')]+)["']?\)/g))
    assert.ok(read(path).length > 0);
});
