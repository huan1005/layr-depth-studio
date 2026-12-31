import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { modules, root } from './common.mjs';

const { fetchWeights, fetchWasm, parts } = await modules('weights');
const hash = (buf) => createHash('sha256').update(buf).digest('hex');

test('the web loader restores every byte from local streams, including out-of-order responses', async (t) => {
  const progress = [];
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (source) => {
    assert.ok(source.startsWith(root.href));
    requests.push(source.slice(root.href.length));
    if (source.endsWith(parts[0])) await new Promise((resolve) => setTimeout(resolve, 40));
    return new Response(await readFile(new URL(source)));
  });
  const [model, engine] = await Promise.all([fetchWeights((f) => progress.push(f)), fetchWasm()]);
  assert.equal(hash(model), 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d');
  assert.equal(hash(engine), '71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4');
  assert.deepEqual(requests.sort(), [...parts, 'vendor/ort-simd.bin'].sort());
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.every((f, i) => f > 0 && (!i || f >= progress[i - 1])));
});

test('missing or incomplete model parts fail with their filename', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  await assert.rejects(fetchWeights(), /models\/depth-v2/);
  fetch.mock.mockImplementation(async () => new Response(gzipSync(Buffer.from('incomplete'))));
  await assert.rejects(fetchWasm(), /vendor\/ort-simd.bin/);
});
