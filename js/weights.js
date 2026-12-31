import { asset } from './resources.js';

// These are independent gzip streams in ordinary binary files. No HTTP
// Content-Encoding or WebAssembly MIME type configuration is needed.
const modelSize = 27258801;
const chunkSize = 3407351;
export const parts = Array.from({ length: 8 }, (_, i) => 'models/depth-v2.0' + (i + 1) + '.bin');

async function unpack(path, target, offset, length, onRead) {
  if (typeof DecompressionStream === 'undefined')
    throw Error('请用支持解压缩数据流的新版浏览器载入本地模型');
  const response = await fetch(asset(path));
  if (!response.ok || !response.body) throw Error('资源未能加载，请重试 · ' + path);
  const reader = response.body.pipeThrough(new DecompressionStream('gzip')).getReader();
  let cursor = offset;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (cursor + value.byteLength > offset + length) throw Error('Unexpected length');
      target.set(value, cursor);
      cursor += value.byteLength;
      onRead?.(value.byteLength);
    }
    if (cursor !== offset + length) throw Error('Truncated file');
  } catch {
    await reader.cancel().catch(() => {});
    throw Error('文件不完整，请重新加载 · ' + path);
  } finally {
    reader.releaseLock();
  }
}

export async function fetchWasm() {
  const wasm = new Uint8Array(11210254);
  await unpack('vendor/ort-simd.bin', wasm, 0, wasm.byteLength);
  return wasm;
}

export async function fetchWeights(onProgress) {
  const weights = new Uint8Array(modelSize);
  let next = 0, total = 0;
  function onRead(n) {
    total += n;
    onProgress?.(total / modelSize);
  }
  // Copy directly to the final byte offset. Finishing out of order is safe.
  async function loadNext() {
    while (next < parts.length) {
      const index = next++;
      const offset = index * chunkSize;
      await unpack(parts[index], weights, offset, Math.min(chunkSize, modelSize - offset), onRead);
    }
  }
  await Promise.all([loadNext(), loadNext(), loadNext()]);
  return weights;
}
