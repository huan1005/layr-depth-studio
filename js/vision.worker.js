import { asset } from './resources.js';
import { fetchWeights, fetchWasm } from './weights.js';
import * as ort from '../vendor/ort.wasm.min.mjs';
import { normalDepth, clamp } from './geometry.js';

// No external inference service. Runtime, models and inputs remain on this
// origin. One thread also works on static hosts without COOP/COEP headers.
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = { mjs: asset('vendor/ort-wasm-simd-threaded.mjs') };
ort.env.logLevel = 'error';
let depthNet, faceNet, runtime;
async function initRuntime() {
  runtime ??= fetchWasm().then((bytes) => {
    ort.env.wasm.wasmBinary = bytes;
  }).catch((error) => {
    runtime = undefined;
    throw error;
  });
  return runtime;
}
const create = (bytes) =>
  ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
    executionMode: 'sequential',
  });
function progress(message, value) {
  self.postMessage({ kind: 'progress', message, value });
}

async function estimate({ pixels, w, h }) {
  if (!depthNet) {
    progress('正在读取深度模型', 0.03);
    const [bytes] = await Promise.all([
      fetchWeights((f) => progress('正在读取深度模型', 0.03 + f * 0.6)),
      initRuntime(),
    ]);
    progress('正在启动推理引擎', 0.66);
    depthNet = await create(bytes);
  }
  progress('正在估计相对深度', 0.79);
  const n = w * h;
  const array = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    array[i] = (pixels[4 * i] / 255 - 0.485) / 0.229;
    array[n + i] = (pixels[4 * i + 1] / 255 - 0.456) / 0.224;
    array[n * 2 + i] = (pixels[4 * i + 2] / 255 - 0.406) / 0.225;
  }
  const input = new ort.Tensor('float32', array, [1, 3, h, w]);
  const start = performance.now();
  const result = await depthNet.run({ pixel_values: input });
  const depth = result.predicted_depth;
  const ms = Math.round(performance.now() - start);
  const map = normalDepth(depth.data);
  const [height, width] = depth.dims.slice(-2);
  input.dispose();
  depth.dispose();
  self.postMessage({ kind: 'map', width, height, map, ms }, [map.buffer]);
}

async function loadFace() {
  const [r] = await Promise.all([fetch(asset('models/yunet.onnx')), initRuntime()]);
  if (!r.ok) throw Error('人脸定位模型加载失败');
  faceNet = await create(new Uint8Array(await r.arrayBuffer()));
  self.postMessage({ kind: 'ready' });
}

// YuNet has separate classification / objectness branches. At most one
// detection is used. Weight detections near the most prominent peak to
// suppress grid jitter. Discard the frame and every tensor after use.
async function detect({ pixels }) {
  const side = 640,
    n = side * side;
  const array = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    array[i] = pixels[4 * i + 2];
    array[n + i] = pixels[4 * i + 1];
    array[n * 2 + i] = pixels[4 * i];
  }
  const input = new ort.Tensor('float32', array, [1, 3, side, side]);
  const outputs = await faceNet.run({ input });
  let best = 0,
    first = null;
  const candidates = [];
  for (const stride of [8, 16, 32]) {
    const cls = outputs['cls_' + stride].data,
      obj = outputs['obj_' + stride].data;
    const box = outputs['bbox_' + stride].data;
    const tiles = side / stride;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(clamp(cls[i]) * clamp(obj[i]));
      if (score < 0.69) continue;
      const w = Math.exp(box[i * 4 + 2]) / tiles,
        h = Math.exp(box[i * 4 + 3]) / tiles;
      const cx = ((i % tiles) + box[i * 4]) / tiles,
        cy = (Math.floor(i / tiles) + box[i * 4 + 1]) / tiles;
      const weight = score * Math.pow(w * h, 0.15);
      const face = { cx, cy, w, h, score };
      candidates.push(face);
      if (weight > best) {
        best = weight;
        first = face;
      }
    }
  }
  input.dispose();
  Object.values(outputs).forEach((t) => t.dispose());
  let face = null;
  if (first) {
    const near = candidates.filter(
      (b) => Math.hypot(b.cx - first.cx, b.cy - first.cy) < first.w * 0.25,
    );
    face = { cx: 0, cy: 0, w: 0, h: 0 };
    const total = near.reduce((a, b) => a + b.score * b.score, 0);
    for (const box of near)
      for (const k of Object.keys(face)) face[k] += (box[k] * box.score * box.score) / total;
  }
  self.postMessage({ kind: 'face', face });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.kind === 'depth') await estimate(data);
    else if (data.kind === 'loadFace') await loadFace();
    else if (data.kind === 'detect') await detect(data);
  } catch (error) {
    self.postMessage({ kind: 'error', message: error.message || '推理失败' });
  }
};
