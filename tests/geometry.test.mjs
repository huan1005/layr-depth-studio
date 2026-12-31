import test from 'node:test';
import assert from 'node:assert/strict';
import { modules } from './common.mjs';
const {
  paths,
  defaults,
  camera,
  pathPose,
  cloudPose,
  cloudPoint,
  feedSize,
  gridSize,
  normalDepth,
  triangulate,
  prepareMesh,
  makeLut,
  palettes,
  smoothCloud,
} = await modules('geometry');
const almost = (x, y, tol = 1e-6) => assert.ok(Math.abs(x - y) < tol, x + ' differs from ' + y);

test('six camera trajectories have a continuous position and speed at the loop seam', () => {
  assert.equal(paths.length, 6);
  for (const [name] of paths) {
    const a = pathPose(name, 0),
      b = pathPose(name, 1),
      dt = 0.00001;
    for (let i = 0; i < 4; i++) {
      almost(a[i], b[i]);
      const left = (a[i] - pathPose(name, 1 - dt)[i]) / dt,
        right = (pathPose(name, dt)[i] - a[i]) / dt;
      almost(left, right, 0.002);
    }
  }
});
test('camera parameters stay finite across portrait and landscape extremes', () => {
  for (const [path] of paths)
    for (const aspect of [1 / 6, 0.667, 1, 16 / 9, 6]) {
      for (let i = 0; i < 60; i++) {
        const settings = { ...defaults('spatial'), path, strength: 100, depth: 100 };
        const pose = camera(settings, i / 60, [-1, 1], aspect);
        assert.ok(Object.values(pose).every(Number.isFinite));
        assert.ok(pose.crop >= 1 && pose.zoom < 1);
      }
    }
  const still = camera({ ...defaults('spatial'), strength: 0 }, 0.25, [0, 0], 1);
  assert.equal(still.crop, 1);
  for (const field of ['x', 'y', 'roll', 'zoom']) almost(still[field], 0);
});
test('cloud projection preserves pixel correspondence and relative ordering', () => {
  const s = defaults('cloud');
  cloudPose(s, 0).forEach((v, i) => almost(v, cloudPose(s, 1)[i]));
  for (const ratio of [0.5, 1, 2]) {
    let prev = -Infinity;
    for (let i = 0; i <= 10; i++) {
      const [x, y, z] = cloudPoint(0.31, 0.78, i / 10, ratio, 80);
      assert.ok(z > prev);
      prev = z;
      almost(x / (1 - z) / Math.min(1, ratio) + 0.5, 0.31);
      almost(0.5 - y / (1 - z) / Math.min(1, 1 / ratio), 0.78);
    }
  }
});
test('model input size is aspect-aware and divisible by 14', () => {
  assert.deepEqual(feedSize(1024, 1536), [350, 518]);
  for (const [w, h] of [
    [640, 360],
    [30, 180],
    [199, 199],
    [180, 30],
  ]) {
    const shape = feedSize(w, h);
    assert.equal(Math.max(...shape), 518);
    for (const x of shape) assert.ok(x % 14 === 0 && x > 0);
  }
});
test('quantile clipping ignores isolated outliers and handles a constant prediction', () => {
  const value = Float32Array.from({ length: 1000 }, (_, i) => i);
  value[0] = -1e7;
  value[999] = 1e7;
  const result = normalDepth(value);
  assert.equal(result[0], 0);
  assert.equal(result[999], 255);
  assert.ok(Math.abs(result[500] - 128) <= 1);
  assert.equal(value[0], -1e7);
  assert.deepEqual([...normalDepth(new Float32Array(3).fill(5))], [127, 127, 127]);
  assert.throws(() => normalDepth(Float32Array.of(NaN, 0)));
});
test('all four lookup tables include their exact stop endpoints', () => {
  assert.equal(palettes.length, 4);
  for (const [name, , stops] of palettes) {
    const lut = makeLut(name);
    assert.equal(lut.length, 1024);
    for (const i of [0, 255]) {
      const expected = Buffer.from(stops[i === 0 ? 0 : stops.length - 1].slice(1), 'hex');
      assert.deepEqual([...lut.slice(4 * i, 4 * i + 4)], [...expected, 255]);
    }
  }
});
test('adaptive triangulation covers flat rectangular grids without gaps', () => {
  for (const [w, h] of [
    [17, 17],
    [65, 33],
    [33, 65],
  ]) {
    const ids = triangulate(new Float32Array(w * h).fill(0.4), w, h);
    let area = 0;
    for (let i = 0; i < ids.length; i += 3) {
      const [a, b, c] = ids.slice(i, i + 3);
      for (const j of [a, b, c]) assert.ok(j < w * h);
      const X = (n) => n % w,
        Y = (n) => Math.floor(n / w);
      const det = (X(a) - X(c)) * (Y(b) - Y(c)) - (Y(a) - Y(c)) * (X(b) - X(c));
      assert.ok(det !== 0);
      area += Math.abs(det) / 2;
    }
    assert.equal(area, (w - 1) * (h - 1));
    assert.ok(ids.length < 6 * (w - 1) * (h - 1));
  }
  assert.deepEqual(gridSize(1920, 1080, true), [513, 257]);
});
test('discontinuities split the surface and remain sharp in the side view', () => {
  const w = 33,
    h = 33;
  const z = Uint8Array.from({ length: w * h }, (_, i) => (i % w >= 16 ? 250 : 10));
  const ids = triangulate(
    Float32Array.from(z, (d) => d / 255),
    w,
    h,
  );
  for (let i = 0; i < ids.length; i += 3) {
    assert.equal(z[ids[i]], z[ids[i + 1]]);
    assert.equal(z[ids[i]], z[ids[i + 2]]);
  }
  const smooth = smoothCloud(z, w, h);
  assert.ok(smooth[15] < 0.05 && smooth[16] > 0.95);
});
test('background and masked foreground are independent buffers', () => {
  const w = 33,
    h = 17,
    n = w * h;
  const rgba = new Uint8ClampedArray(n * 4).fill(120);
  const mask = Uint8Array.from({ length: n }, (_, i) => (i % w > 20 ? 255 : 0));
  const d = Uint8Array.from(mask, (x) => (x ? 208 : 20));
  const layer = { color: rgba.slice(), depth: new Uint8Array(n).fill(20), mask };
  const mesh = prepareMesh(rgba, d, w, h, layer);
  assert.equal(mesh.back.length, n * 4);
  assert.equal(
    mesh.hist.reduce((acc, v) => acc + v, 0),
    n,
  );
  assert.ok(mesh.baseCount > 0 && mesh.indices.length > mesh.baseCount);
  assert.ok(mesh.subject[30] > mesh.geometry[30]);
  assert.equal(mesh.depth[31], 208);
});
