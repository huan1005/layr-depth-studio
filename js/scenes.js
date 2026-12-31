import { asset, worker as newWorker } from './resources.js';
import { clamp, gridSize, feedSize, prepareMesh } from './geometry.js';

export const examples = [
  ['orbit', '星环彼岸', 'Beyond the Rings', '橙色宇航员望向群山上空的环形行星'],
  ['alps', '云巅之上', 'Above the Clouds', '登山者站在湖水和日照金山之间'],
  ['city', '霓虹雨夜', 'Neon Rain', '霓虹雨巷中撑着红伞的人'],
  ['ocean', '深蓝回响', 'Echoes of Blue', '潜水者与海面光束下的座头鲸'],
  ['coast', '海风列车', 'Coastal Express', '盛夏海岸线上开来的绿皮电车'],
  ['fox', '雪境来客', 'Winter Visitor', '雪松下阳光照亮的赤狐'],
].map(([id, name, en, alt]) => ({
  id,
  name,
  en,
  alt,
  src: asset('scenes/' + id + '.webp'),
  thumb: asset('scenes/' + id + '-thumb.webp'),
  depthSrc: asset('scenes/' + id + '-depth.png'),
  example: true,
}));

export function surface(w, h, read = false) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  return el.getContext('2d', { willReadFrequently: read });
}
export function raster(src, w, h) {
  const context = surface(w, h, true);
  context.imageSmoothingQuality = 'high';
  context.drawImage(src, 0, 0, w, h);
  return context.getImageData(0, 0, w, h).data;
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.decoding = 'async';
    el.onload = () => resolve(el);
    el.onerror = () => reject(Error('图片读取失败，请换一张图片或稍后重试'));
    el.src = src;
  });
}

export function imageBlob(canvas, type = 'image/png', quality = 0.93) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('图片编码失败'))), type, quality),
  );
}

let meshWorker;
async function buildMesh(image, depthMap, width, height, layers) {
  const low = (navigator.deviceMemory || 8) <= 2;
  const [w, h] = gridSize(width, height, low);
  const rgb = raster(image, w, h);
  let plate = null;
  if (layers) {
    const [background, plateDepth, mask] = layers;
    const z = raster(plateDepth, w, h),
      a = raster(mask, w, h);
    plate = {
      color: raster(background, w, h),
      depth: new Uint8Array(w * h),
      mask: new Uint8Array(w * h),
    };
    for (let i = 0; i < w * h; i++) {
      plate.depth[i] = Math.round(z[4 * i] * 0.54);
      plate.mask[i] = a[4 * i];
    }
  }
  const raw = raster(depthMap, w, h);
  const depth = new Uint8Array(w * h);
  for (let i = 0; i < depth.length; i++) depth[i] = raw[4 * i];
  if (!window.Worker) return prepareMesh(rgb, depth, w, h, plate);
  const worker = (meshWorker ??= newWorker('mesh'));
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID?.() || String(Math.random());
    function handle({ data }) {
      if (id !== data.id) return;
      worker.removeEventListener('message', handle);
      worker.removeEventListener('error', fail);
      resolve(data.mesh);
    }
    function fail() {
      worker.terminate();
      meshWorker = null;
      reject(Error('构建网格失败，请重新打开页面'));
    }
    worker.addEventListener('message', handle);
    worker.addEventListener('error', fail);
    worker.postMessage(
      { rgb, depth, w, h, plate, id },
      plate
        ? [rgb.buffer, depth.buffer, plate.color.buffer, plate.depth.buffer, plate.mask.buffer]
        : [rgb.buffer, depth.buffer],
    );
  });
}

export async function openScene(descriptor) {
  const [image, depthMap, layers] = await Promise.all([
    loadImage(descriptor.src),
    loadImage(descriptor.depthSrc),
    descriptor.example && descriptor.id === 'orbit'
      ? Promise.all([
          loadImage(asset('scenes/orbit-plate.webp')),
          loadImage(asset('scenes/orbit-plate-depth.png')),
          loadImage(asset('scenes/orbit-matte.png')),
        ]).catch(() => null)
      : null,
  ]);
  const w = image.naturalWidth,
    h = image.naturalHeight;
  const mesh = await buildMesh(image, depthMap, w, h, layers);
  return { ...descriptor, width: w, height: h, image, depthMap, mesh, layers };
}

export function sampleDepth(scene, u, v) {
  const { depth, w, h } = scene.mesh;
  const x = Math.round(clamp(u) * (w - 1)),
    y = Math.round(clamp(v) * (h - 1));
  return depth[y * w + x] / 255;
}

let netWorker, idleTimer;
function cancelNet() {
  clearTimeout(idleTimer);
  netWorker?.terminate();
  netWorker = null;
}
function predict(pixels, w, h, progress, signal) {
  clearTimeout(idleTimer);
  const worker = (netWorker ??= newWorker('vision'));
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      signal.removeEventListener('abort', cancel);
      worker.onerror = worker.onmessage = null;
      clearTimeout(timer);
    };
    const fail = (message) => {
      cleanup();
      cancelNet();
      reject(new Error(message));
    };
    const cancel = () => {
      cleanup();
      cancelNet();
      reject(new DOMException('取消导入', 'AbortError'));
    };
    const timer = setTimeout(() => fail('等待模型超时，请检查网络后重试'), 150000);
    signal.addEventListener('abort', cancel, { once: true });
    worker.onerror = () => fail('推理引擎未能启动，请使用支持 WebAssembly 的浏览器重试');
    worker.onmessage = ({ data }) => {
      if (data.kind === 'progress') progress(data.message, data.value);
      else if (data.kind === 'error') fail(data.message);
      else if (data.kind === 'map') {
        cleanup();
        // Retain a warm session briefly for successive imports.
        idleTimer = setTimeout(cancelNet, 90000);
        resolve(data);
      }
    };
    worker.postMessage({ kind: 'depth', pixels, w, h }, [pixels.buffer]);
  });
}

export function releaseScene(ref) {
  if (ref.example) return;
  for (const key of ['src', 'depthSrc', 'thumb'])
    if (ref[key]?.startsWith('blob:')) URL.revokeObjectURL(ref[key]);
}

export async function importImage(file, progress, signal) {
  if (!file || !/^image\/(png|jpeg|jpg|pjpeg|webp|avif|bmp|gif|heic|heif)$/i.test(file.type))
    throw Error('请选择 JPG、PNG、WebP、AVIF、BMP 或 GIF 格式的图片。');
  if (file.size > 40 * 1024 * 1024) throw Error('图片大于 40 MB，请缩小尺寸后再试。');
  progress('正在解码图片', 0.02);
  const source = URL.createObjectURL(file);
  const asset = { id: 'photo-' + Math.random().toString(36).slice(2), example: false };
  try {
    const img = await loadImage(source).catch((error) => {
      if (/^image\/hei[cf]$/i.test(file.type))
        throw Error('当前浏览器无法解码 HEIC，请先把照片转成 JPG 或 PNG 再导入。');
      throw error;
    });
    signal.throwIfAborted();
    const ratio = img.naturalWidth / img.naturalHeight;
    if (ratio > 6 || ratio < 1 / 6 || Math.min(img.naturalHeight, img.naturalWidth) < 30)
      throw Error('请使用短边至少 30 像素、长宽比例在 1∶6 到 6∶1 之间的图片。');
    const scale = Math.min(1, 2304 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale),
      h = Math.round(img.naturalHeight * scale);
    const ctx = surface(w, h);
    ctx.fillStyle = '#141619';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    const [iw, ih] = feedSize(w, h);
    const input = raster(ctx.canvas, iw, ih);
    const prediction = await predict(input, iw, ih, progress, signal);
    signal.throwIfAborted();
    progress('正在精细化深度边界', 0.92);
    const dc = surface(prediction.width, prediction.height);
    const bin = dc.createImageData(dc.canvas.width, dc.canvas.height);
    for (let i = 0; i < prediction.map.length; i++) {
      const k = i * 4;
      bin.data[k] = bin.data[k + 1] = bin.data[k + 2] = prediction.map[i];
      bin.data[k + 3] = 255;
    }
    dc.putImageData(bin, 0, 0);
    const full = surface(w, h);
    full.imageSmoothingQuality = 'high';
    full.drawImage(dc.canvas, 0, 0, w, h);
    const thumb = surface(
      Math.round(Math.min(320, 640 * ratio)),
      Math.round(Math.min(640, 320 / ratio)),
    );
    thumb.drawImage(ctx.canvas, 0, 0, thumb.canvas.width, thumb.canvas.height);
    const [rgb, depth, thumbnail] = await Promise.all([
      imageBlob(ctx.canvas, 'image/webp', 0.965),
      imageBlob(full.canvas),
      imageBlob(thumb.canvas, 'image/jpeg', 0.85),
    ]);
    signal.throwIfAborted();
    asset.name =
      file.name
        .replace(/\.[^/.]+$/, '')
        .trim()
        .slice(0, 70) || '我的照片';
    asset.en = 'Local image';
    asset.alt = asset.name;
    asset.src = URL.createObjectURL(rgb);
    asset.thumb = URL.createObjectURL(thumbnail);
    asset.depthSrc = URL.createObjectURL(depth);
    asset.ms = prediction.ms;
    asset.inputSize = [iw, ih];
    progress('正在生成空间网格', 0.97);
    const scene = await openScene(asset);
    signal.throwIfAborted();
    return { asset, scene };
  } catch (error) {
    releaseScene(asset);
    throw error;
  } finally {
    URL.revokeObjectURL(source);
  }
}
