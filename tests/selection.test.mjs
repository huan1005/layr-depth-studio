import test from 'node:test';
import assert from 'node:assert/strict';
import { modules } from './common.mjs';
const { autoBands, chooseBand, guidedDepth, applySelection, alphaForDepth } = await modules('matte');

test('three histogram peaks lead to independent far, middle and near bands', () => {
  const hist = new Uint32Array(64);
  hist[3] = 8000;
  hist[20] = 9000;
  hist[60] = 1000;
  const { far, mid, near } = autoBands(hist);
  assert.equal(far[0], 0);
  assert.equal(near[1], 100);
  assert.equal(mid[0], far[1]);
  assert.equal(mid[1], near[0]);
  assert.ok(far[1] > 5 && mid[0] < 31 && mid[1] > 31 && near[0] < 93);
  const depth = new Float32Array(10000).fill(0.31);
  depth.fill(0.95, 0, 800);
  assert.equal(chooseBand({ far, mid, near }, depth, 100, 100), 'mid');
  depth.fill(0.95);
  assert.equal(chooseBand({ far, mid, near }, depth, 100, 100), 'near');
});
test('flat histograms still produce valid ordered UI bounds', () => {
  const { far, mid, near } = autoBands(new Uint32Array(64));
  for (const [l, h] of [far, mid, near]) assert.ok(l < h && l >= 0 && h <= 100);
});
test('soft edge weights are complementary, including extreme depths', () => {
  for (let j = 0; j <= 100; j++) {
    const d = j / 100;
    const a = alphaForDepth(d, 0, 0.2, 0.04);
    const b = alphaForDepth(d, 0.2, 0.65, 0.04);
    const c = alphaForDepth(d, 0.65, 1, 0.04);
    assert.ok(Math.abs(a + b + c - 1) < 1e-6);
    assert.equal(alphaForDepth(d, 0, 1, 0.08), 1);
  }
  assert.equal(alphaForDepth(0.6, 0.6, 0.7, 0), 1);
  assert.equal(alphaForDepth(0.59, 0.6, 0.7, 0), 0);
});
test('guidance preserves luminance edges and the source pixels', () => {
  const w = 100,
    h = 32;
  const rgba = Uint8ClampedArray.from({ length: w * h * 4 }, (_, k) =>
    k % 4 === 3 ? 255 : Math.floor(k / 4) % w < 50 ? 20 : 245,
  );
  const before = rgba.slice();
  const depth = guidedDepth(rgba, rgba, w, h);
  assert.deepEqual(rgba, before);
  assert.ok(depth.every((v) => v >= 0 && v <= 1));
  assert.ok(depth[49] < 0.13 && depth[50] > 0.9);
});
test('transparency equals the grayscale mask byte for byte', () => {
  const n = 257;
  const img = new Uint8ClampedArray(4 * n).fill(128);
  const depth = Float32Array.from({ length: n }, (_, j) => j / 256);
  const matte = new Uint8ClampedArray(4 * n),
    out = matte.slice();
  const options = { low: 18, high: 72, edge: 8 };
  const coverage = applySelection(matte, img, depth, options, 'mask');
  applySelection(out, img, depth, options, 'cutout');
  assert.ok(Math.abs(coverage - 0.54) < 0.004);
  for (let j = 0; j < n; j++) {
    assert.equal(out[j * 4 + 3], matte[j * 4]);
    assert.equal(matte[j * 4 + 3], 255);
    assert.equal(out[j * 4], 128);
  }
});
