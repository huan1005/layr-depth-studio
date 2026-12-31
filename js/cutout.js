import { clamp } from './geometry.js';
import { icon } from './icons.js';
import { raster, surface } from './scenes.js';
import { autoBands, chooseBand, guidedDepth, applySelection } from './matte.js';
import { paintRange } from './panel.js';
import { exportSelection } from './export.js';
import * as ui from './dialog.js';

function control(key, name, max = 100) {
  return `<div class="control"><label class="label" for="sel-${key}">${name}<output></output></label>
    <input id="sel-${key}" aria-label="${name}" type="range" data-sel="${key}" data-unit="%" min="0" max="${max}" step="1"></div>`;
}
function choices(name, list) {
  return list
    .map(([id, text]) => `<button class="choice" data-${name}="${id}">${text}</button>`)
    .join('');
}
export function cutout(scene) {
  const bands = autoBands(scene.mesh.hist);
  const settings = { low: 0, high: 100, edge: 4 };
  let observer;
  let style = 'cutout',
    preset = 'near',
    request = 0,
    closed = false;
  const d = ui.show(
    '深度选区',
    'scan-line',
    `
    <div class="cutout-preview">
      <div class="cutout-stage">
        <canvas class="checkerboard" aria-label="点按图像，选中相近深度的区域"></canvas>
        <span class="pin" hidden></span>
      </div>
      <div class="cutout-tools">
        <div class="buttonrow" role="group" aria-label="预览样式">
          ${choices('display', [
            ['cutout', '透明'],
            ['mask', '蒙版'],
            ['photo', '原图'],
          ])}
        </div>
        <span class="coverage"></span>
      </div>
    </div>
    <div class="cutout-options">
      <div class="buttonrow" role="group" aria-label="深度分层">
        ${choices('slice', [
          ['near', '近景'],
          ['mid', '中景'],
          ['far', '远景'],
        ])}
      </div>
      <div class="cutout-range"><div></div></div>
      ${control('low', '远端边界')}${control('high', '近端边界')}${control('edge', '边缘过渡', 20)}
      <div class="cutout-tip micro">${icon('crosshair', 17)}<span>点按图像，选取相近深度的景物。深度从远到近为 0–100%。</span></div>
      <div class="cutout-buttons">
        <button class="button primary" id="save-cutout">${icon('download', 16)}导出透明 PNG</button>
        <button class="button neutral" id="save-mask">${icon('layers-2', 16)}导出黑白蒙版</button>
      </div>
    </div>`,
    {
      cancel: () => {
        closed = true;
        cancelAnimationFrame(request);
        observer?.disconnect();
        d.classList.remove('cutout-editor');
      },
    },
  );
  d.classList.add('cutout-editor');
  const $ = (q) => d.querySelector(q);
  const canvas = $('canvas'),
    pin = $('.pin'),
    area = $('.cutout-stage');
  const scale = Math.min(
    1,
    1536 / Math.max(scene.width, scene.height),
    Math.sqrt(1_500_000 / (scene.width * scene.height)),
  );
  const w = (canvas.width = Math.round(scene.width * scale)),
    h = (canvas.height = Math.round(scene.height * scale));
  canvas.style.setProperty('--aspect', w / h);
  observer = new ResizeObserver(() => (pin.hidden = true));
  observer.observe(canvas);
  const ctx = canvas.getContext('2d');
  const rgb = raster(scene.image, w, h),
    gray = raster(scene.depthMap, w, h);
  const depth = guidedDepth(rgb, gray, w, h);
  preset = chooseBand(bands, depth, w, h);
  [settings.low, settings.high] = bands[preset];
  const preview = ctx.createImageData(w, h);
  function draw() {
    request = 0;
    const coverage = applySelection(preview.data, rgb, depth, settings, style);
    ctx.putImageData(preview, 0, 0);
    $('.coverage').textContent = '保留 ' + (coverage * 100).toFixed(1) + '%';
    $('#save-cutout').disabled = $('#save-mask').disabled = coverage === 0;
  }
  function sync() {
    for (const [key, value] of Object.entries(settings)) {
      const el = $('#sel-' + key);
      el.value = value;
      paintRange(el);
    }
    for (const el of d.querySelectorAll('[data-slice],[data-display]')) {
      const on = el.dataset.slice === preset || el.dataset.display === style;
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', on);
    }
    const band = $('.cutout-range div');
    band.style.left = settings.low + '%';
    band.style.right = 100 - settings.high + '%';
    if (!request) request = requestAnimationFrame(draw);
  }
  for (const el of d.querySelectorAll('input'))
    el.oninput = () => {
      const key = el.dataset.sel;
      settings[key] = Number(el.value);
      if (key !== 'edge') {
        preset = 'manual';
        pin.hidden = true;
        if (key === 'low') settings.low = Math.min(settings.low, settings.high - 1);
        if (key === 'high') settings.high = Math.max(settings.low + 1, settings.high);
      }
      sync();
    };
  for (const el of d.querySelectorAll('[data-display]'))
    el.onclick = () => {
      style = el.dataset.display;
      sync();
    };
  for (const el of d.querySelectorAll('[data-slice]'))
    el.onclick = () => {
      preset = el.dataset.slice;
      pin.hidden = true;
      if (style === 'photo') style = 'cutout';
      [settings.low, settings.high] = bands[preset];
      sync();
    };
  canvas.onclick = (e) => {
    if (closed) return;
    const r = canvas.getBoundingClientRect();
    const u = clamp((e.clientX - r.left) / r.width),
      v = clamp((e.clientY - r.top) / r.height);
    const value = Math.round(depth[Math.round(v * (h - 1)) * w + Math.round(u * (w - 1))] * 100);
    preset = value < bands.mid[0] ? 'far' : value >= bands.near[0] ? 'near' : 'mid';
    [settings.low, settings.high] = bands[preset];
    pin.hidden = false;
    const box = area.getBoundingClientRect();
    pin.style.left = ((e.clientX - box.left) / box.width) * 100 + '%';
    pin.style.top = ((e.clientY - box.top) / box.height) * 100 + '%';
    if (style === 'photo') style = 'cutout';
    sync();
  };
  function save(type) {
    const work = surface(w, h);
    applySelection(preview.data, rgb, depth, settings, type);
    work.putImageData(preview, 0, 0);
    exportSelection(scene, work.canvas, type, () => cutout(scene));
  }
  $('#save-cutout').onclick = () => save('cutout');
  $('#save-mask').onclick = () => save('mask');
  sync();
}
