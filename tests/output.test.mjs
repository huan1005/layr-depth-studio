import test from 'node:test';
import assert from 'node:assert/strict';
import { modules } from './common.mjs';
const { movieSize, plyBuffer, generate } = await modules('output');
const { defaults, pointGrid, pointCount } = await modules('geometry');
const { DURATION, chapters, chapterAt } = await modules('story');

test('video dimensions are even, keep aspect and avoid unnecessary scaling', () => {
  for (const [width, height] of [
    [2048, 1152],
    [375, 812],
    [30, 180],
    [1079, 1536],
    [2304, 384],
    [1024, 1024],
  ]) {
    for (const max of [1280, 1920]) {
      const [w, h] = movieSize({ width, height }, max);
      assert.equal(w % 2, 0);
      assert.equal(h % 2, 0);
      assert.ok(w <= max && h <= max);
      const k = Math.min(max / Math.max(width, height), 1);
      assert.ok(Math.abs(w - k * width) <= 1 && Math.abs(h - k * height) <= 1);
    }
  }
});
test('the tour has four chapters, closed intervals at the last frame', () => {
  assert.equal(chapters.length, 4);
  assert.equal(DURATION, 22);
  chapters.forEach((item, i) => {
    assert.equal(chapterAt(item.start), i);
    if (i) assert.equal(chapterAt(item.start - 1 / 30), i - 1);
  });
  assert.equal(chapterAt(DURATION), 3);
});
test('binary PLY count, positions and bytes agree with the inspector', () => {
  const sky = new Uint8ClampedArray([1, 2, 3, 255]);
  const subject = new Uint8ClampedArray([125, 75, 25, 255]);
  const scene = {
    width: 1920,
    height: 1080,
    mesh: {
      w: 1,
      h: 1,
      rgb: subject,
      depth: Uint8Array.of(255),
      geometry: Uint8Array.of(0),
      subject: Uint8Array.of(255),
      plate: { color: sky, mask: Uint8Array.of(255) },
    },
  };
  for (const complete of [true, false]) {
    const s = { ...defaults('cloud'), amount: 1, complete };
    const [cols, rows] = pointGrid(s, 16 / 9);
    const raw = Buffer.from(plyBuffer(scene, s));
    const edge = raw.indexOf('end_header\n') + 'end_header\n'.length;
    const text = raw.subarray(0, edge).toString('ascii');
    const n = Number(text.match(/element vertex (\d+)/)[1]);
    assert.equal(n, cols * rows * (complete ? 2 : 1));
    assert.equal(n, pointCount(scene, s));
    assert.equal(raw.length, edge + n * 15);
    assert.match(text, /format binary_little_endian 1\.0/);
    const expected = complete ? sky : subject;
    assert.deepEqual([...raw.slice(edge + 12, edge + 15)], [...expected.subarray(0, 3)]);
    assert.deepEqual([...raw.slice(-3)], [125, 75, 25]);
    for (let pos = edge; pos < raw.length; pos += 15) {
      for (let k = 0; k < 12; k += 4) assert.ok(Number.isFinite(raw.readFloatLE(pos + k)));
    }
    assert.ok(raw.readFloatLE(edge) < 0 && raw.readFloatLE(edge + 4) > 0);
    if (complete) assert.ok(raw.readFloatLE(edge + 8) < raw.readFloatLE(raw.length - 7));
  }
});
test('cancelling an export stops before allocating any canvas or writing a file', async () => {
  await assert.rejects(() => generate({}, 'movie', 1280, AbortSignal.abort(), () => {}), {
    name: 'AbortError',
  });
});
