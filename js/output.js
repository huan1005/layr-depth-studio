import { pointGrid, cloudPoint, pointLayers, pointCount } from './geometry.js';
import { createRenderer } from './render.js';
import { imageBlob, surface } from './scenes.js';

export function movieSize(scene, limit) {
  const f = Math.min(1, limit / Math.max(scene.width, scene.height));
  return [scene.width, scene.height].map((x) => Math.max(2, Math.round((x * f) / 2) * 2));
}
export function plyBuffer(scene, s) {
  const a = scene.width / scene.height;
  const [nx, ny] = pointGrid(s, a);
  const { w, h } = scene.mesh;
  const total = pointCount(scene, s);
  const layers = pointLayers(scene, s);
  const header = new TextEncoder().encode(
    [
      'ply',
      'format binary_little_endian 1.0',
      'comment LAYR - relative coordinates, camera looks toward negative Z',
      ...(layers.length > 1 ? ['comment Includes reconstructed background plate'] : []),
      'element vertex ' + total,
      'property float x',
      'property float y',
      'property float z',
      'property uchar red',
      'property uchar green',
      'property uchar blue',
      'end_header',
      '',
    ].join('\n'),
  );
  const output = new Uint8Array(header.length + total * 15);
  const bytes = new DataView(output.buffer);
  output.set(header);
  let pos = header.length;
  for (const { rgb, depth, mask, continuous } of layers)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const u = (i + 0.5) / nx,
          v = (j + 0.5) / ny;
        const at = Math.floor(v * h) * w + Math.floor(u * w);
        if (mask && mask[at] < 128) continue;
        const xyz = cloudPoint(u, v, continuous ? continuous[at] : depth[at] / 255, a, s.depth);
        for (let c = 0; c < 3; c++) bytes.setFloat32(pos + c * 4, xyz[c], true);
        for (let c = 0; c < 3; c++) bytes.setUint8(pos + 12 + c, rgb[at * 4 + c]);
        pos += 15;
      }
  return output;
}

async function offlineEncoder(canvas, fps) {
  if (typeof VideoEncoder === 'undefined') return null;
  const { Output, BufferTarget, CanvasSource, WebMOutputFormat, Mp4OutputFormat, canEncodeVideo } =
    await import('../vendor/mediabunny.min.mjs');
  const { width, height } = canvas;
  const bitrate = Math.max(2200000, Math.round(width * height * fps * 0.165));
  const pick = { width, height, bitrate };
  const codec = (await canEncodeVideo('avc', pick))
    ? 'avc'
    : (await canEncodeVideo('vp9', pick))
      ? 'vp9'
      : (await canEncodeVideo('vp8', pick))
        ? 'vp8'
        : null;
  if (!codec) return null;
  const mp4 = codec === 'avc';
  const target = new BufferTarget();
  const output = new Output({
    format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target,
  });
  const source = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  return {
    add: (i) => source.add(i / fps, 1 / fps),
    cancel: () => output.cancel(),
    async finish() {
      source.close();
      await output.finalize();
      const ext = mp4 ? 'mp4' : 'webm';
      return { blob: new Blob([target.buffer], { type: 'video/' + ext }), ext };
    },
  };
}

async function realtime(canvas, render, fps, duration, signal, update) {
  if (!canvas.captureStream || !globalThis.MediaRecorder)
    throw Error('浏览器没有可用的视频编码器，请改用新版 Chrome，或导出静帧。');
  const mimeType = [
    'video/mp4;codecs=avc1.42E01F',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm',
  ].find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) throw Error('本机缺少视频编码器，请尝试使用新版 Chrome。');
  const stream = canvas.captureStream(fps);
  let rec;
  try {
    const chunks = [];
    rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    const done = new Promise((resolve, reject) => {
      rec.onstop = resolve;
      rec.onerror = () => reject(Error('写入视频失败'));
    });
    render(0);
    rec.start();
    const start = performance.now(),
      ms = duration * 1000;
    while (performance.now() - start < ms && rec.state === 'recording') {
      signal.throwIfAborted();
      const t = (performance.now() - start) / ms;
      render(t);
      update('实时录制中，请保持页面可见', t * 0.97);
      await new Promise((r) => setTimeout(r, 1000 / fps));
    }
    if (rec.state === 'recording') rec.stop();
    await done;
    const ext = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
    return { blob: new Blob(chunks, { type: 'video/' + ext }), ext };
  } finally {
    if (rec?.state === 'recording') rec.stop();
    stream.getTracks().forEach((t) => t.stop());
  }
}
const yieldFrame = () => new Promise((resolve) => setTimeout(resolve, 0));

async function encodeCanvas(canvas, render, duration, signal, update) {
  let encoder;
  try {
    const fps = 30,
      total = duration * fps;
    try {
      encoder = await offlineEncoder(canvas, fps);
    } catch (e) {
      console.warn('将尝试实时编码', e);
    }
    if (!encoder) return await realtime(canvas, render, fps, duration, signal, update);
    for (let i = 0; i < total; i++) {
      signal.throwIfAborted();
      render(i / total);
      await encoder.add(i);
      update('渲染第 ' + (i + 1) + ' / ' + total + ' 帧', (0.97 * (i + 1)) / total);
      if (i % 5 === 0) await yieldFrame();
    }
    signal.throwIfAborted();
    update('正在封装视频', 0.99);
    const result = await encoder.finish();
    encoder = null;
    return result;
  } finally {
    if (encoder) await encoder.cancel().catch(() => {});
  }
}
async function generateStory(scene, settings, limit, signal, update) {
  const { DURATION, makeStory } = await import('./story.js');
  signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  canvas.width = limit;
  canvas.height = (limit * 9) / 16;
  const story = makeStory(canvas, scene, settings);
  try {
    return await encodeCanvas(canvas, (t) => story.paint(t * DURATION), DURATION, signal, update);
  } finally {
    story.destroy();
    canvas.width = canvas.height = 1;
  }
}

export async function generate(data, kind, limit, signal, update) {
  const { scene, mode, settings, time, manual, cloud } = data;
  signal.throwIfAborted();
  if (kind === 'story') return generateStory(scene, settings, limit, signal, update);
  if (kind === 'cutout' || kind === 'mask') {
    const ctx = surface(scene.width, scene.height);
    ctx.imageSmoothingQuality = 'high';
    if (kind === 'cutout') {
      ctx.drawImage(scene.image, 0, 0);
      ctx.globalCompositeOperation = 'destination-in';
    }
    ctx.drawImage(data.matte, 0, 0, scene.width, scene.height);
    const blob = await imageBlob(ctx.canvas);
    ctx.canvas.width = 1;
    return { blob, ext: 'png' };
  }
  if (kind === 'map') {
    const ctx = surface(scene.width, scene.height);
    ctx.drawImage(scene.depthMap, 0, 0);
    return { blob: await imageBlob(ctx.canvas), ext: 'png' };
  }
  if (kind === 'ply') {
    const points = plyBuffer(scene, cloud);
    return { blob: new Blob([points], { type: 'application/octet-stream' }), ext: 'ply' };
  }
  const canvas = document.createElement('canvas');
  const clip = kind === 'movie';
  const [w, h] = clip ? movieSize(scene, limit) : [scene.width, scene.height];
  canvas.width = w;
  canvas.height = h;
  const view = createRenderer(canvas);
  view.isExport = true;
  try {
    view.load(scene);
    view.resize(w, h);
    const render = (t) => view.render(mode, settings, t, clip ? [0, 0] : manual);
    if (!clip) {
      render(time);
      return { blob: await imageBlob(canvas), ext: 'png' };
    }
    return await encodeCanvas(canvas, render, settings.duration, signal, update);
  } finally {
    view.destroy();
    view.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.width = canvas.height = 1;
  }
}
