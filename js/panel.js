import { icon } from './icons.js';
import { paths, palettes, pointCount } from './geometry.js';
const body = document.querySelector('#panel-body');
const $ = (q) => body.querySelector(q);

function preset([name, label, path, guide], state) {
  // Each tiny viewfinder shows the actual path family and a camera node.
  const point = {
    orbit: [53, 8],
    slide: [36, 18],
    push: [26, 21.5],
    rise: [35, 21],
    swing: [39, 25.2],
    infinity: [9, 11],
  }[name];
  return `<button class="preset" data-path="${name}" aria-pressed="${state.path === name}">
    <svg aria-hidden="true" class="preset-diagram" viewBox="0 0 72 36"><path d="${guide}" class="guide"/>
    <path d="${path}" class="route"/><circle class="diagram-dot" cx="${point[0]}" cy="${point[1]}" r="3.45"/></svg>
    <span>${label}</span></button>`;
}
function range(s, name, label, min, max, unit = '%', step = 1) {
  const val = s[name];
  return `<div class="control"><label class="label" for="r-${name}">${label}<output for="r-${name}">${val}${unit}</output></label>
    <input aria-label="${label}" type="range" data-param="${name}" data-unit="${unit}" id="r-${name}" min="${min}" max="${max}" step="${step}" value="${val}" style="--pos:${((val - min) / (max - min)) * 100}%"></div>`;
}
function toggle(name, label, symbol, on, desc = '') {
  return `<button class="toggle-row" data-toggle="${name}" role="switch" aria-label="${label}" aria-checked="${on}">
   <span class="switch-label">${icon(symbol, 18)}<span><strong>${label}</strong>${desc ? '<small>' + desc + '</small>' : ''}</span></span><span class="toggle"></span></button>`;
}
function histogram(mesh) {
  const bars = mesh.hist;
  const largest = Math.max(...bars);
  const rects = Array.from(bars, (val, i) => {
    const h = 68 * Math.sqrt(val / largest);
    return `<rect x="${i * 4.5}" y="${70 - h}" width="3" height="${h}" rx=".9" fill="url(#histfill)"/>`;
  }).join('');
  return `<div><h3>深度分布</h3><svg class="histogram" viewBox="0 0 288 71" preserveAspectRatio="none" role="img" aria-label="从远到近的相对深度直方图">
    <defs><linearGradient id="histfill" gradientUnits="userSpaceOnUse" x1="0" x2="288" y1="0" y2="0"><stop stop-color="#ff8959" stop-opacity=".48"/><stop stop-color="#ff8959" offset="100%"/></linearGradient></defs>
    <path d="M0 1H288M0 35H288M0 70H288" stroke="#ffffff1c" stroke-dasharray="3 3"/>${rects}</svg><div class="hist-label"><span>远处 · 0</span><span>近处 · 1</span></div></div>`;
}
export function paintRange(input) {
  const { min, max, value } = input;
  input.style.setProperty('--pos', ((value - min) / (max - min)) * 100 + '%');
  const output = input.parentNode.querySelector('output');
  if (output) output.textContent = value + (input.dataset.unit || '');
}

export function setParam(name, value) {
  const el = $('[data-param="' + name + '"]');
  if (el) {
    el.value = value;
    paintRange(el);
  }
}
export function countPoints(scene, s) {
  const el = $('#point-count');
  if (el) el.textContent = pointCount(scene, s).toLocaleString('en-US');
}
export function syncToggles(s, tracking) {
  body.querySelectorAll('[data-toggle]').forEach((el) => {
    const name = el.dataset.toggle;
    el.setAttribute('aria-checked', name === 'face' ? tracking : !!s[name]);
  });
  if ($('#focus-controls')) $('#focus-controls').hidden = !s.dof;
}
export function syncChoices(s) {
  body.querySelectorAll('[data-choice]').forEach((el) => {
    const on = s[el.dataset.choice] === el.dataset.value;
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', on);
  });
  body
    .querySelectorAll('[data-path]')
    .forEach((el) => el.setAttribute('aria-pressed', s.path === el.dataset.path));
}
export function updateLegend(s) {
  const stops = palettes.find((p) => p[0] === s.palette)[2];
  document.querySelector('#ramp').style.background =
    'linear-gradient(90deg,' + (s.invert ? [...stops].reverse() : stops).join(',') + ')';
}
function spatial(s, tracking) {
  return `<div><h3>运镜轨迹</h3>
    <div class="preset-grid" role="group" aria-label="运镜轨迹">${paths.map((p) => preset(p, s)).join('')}</div></div>
    <div class="param-group">
      ${range(s, 'strength', '运镜幅度', 0, 100)}
      ${range(s, 'depth', '空间纵深', 0, 100)}
      ${range(s, 'duration', '循环时长', 2, 16, ' s')}
    </div>
    <div class="options">
      ${toggle('dof', '景深虚化', 'aperture', s.dof)}
      <div id="focus-controls" ${s.dof ? '' : 'hidden'}>
        ${range(s, 'focus', '焦点远近', 0, 100)}
        ${range(s, 'blur', '虚化强度', 0, 100)}
        <p class="micro">点击画面中的景物，即可对焦。</p>
      </div>
      ${toggle('follow', matchMedia('(pointer:coarse)').matches ? '触控跟随' : '鼠标跟随', 'mouse-pointer-2', s.follow)}
      ${toggle('face', '头部追踪', 'scan-face', tracking)}
    </div>`;
}
function depth(s, scene) {
  return `<div><h3>深度色彩</h3><div class="depth-group" role="group" aria-label="深度色彩">
     ${palettes.map(([key, title, colors]) => `<button class="palette" data-choice="palette" data-value="${key}"><b style="background:linear-gradient(90deg,${colors.join(',')})"></b>${title}</button>`).join('')}
    </div></div>
    <div class="param-group two">${range(s, 'gamma', '深度伽马', 25, 180)}${range(s, 'mix', '色彩图层', 0, 100)}</div>
    ${toggle('invert', '反转色彩', 'flip-horizontal', s.invert)}
    ${histogram(scene.mesh)}
    <div class="options"><p class="micro mode-tip">${icon('crosshair')}在图中取样查看相对深度。数值越大，物体越靠近镜头。</p>
    <div class="depth-exports"><button class="button neutral" id="slice" title="按深度选区 (S)">${icon('scan-line', 17)}深度选区</button>
      <button class="button neutral" id="save-depth" aria-label="导出灰度深度图" title="导出灰度深度图">${icon('download', 16)}导出灰度图</button></div></div>`;
}
function cloud(s, scene) {
  return `<div><h3>点云着色</h3><div class="buttonrow" role="group" aria-label="点云着色">
    ${[
      ['rgb', '原色'],
      ['ice', '冷光'],
      ['white', '银白'],
    ]
      .map(
        ([key, title]) =>
          `<button class="choice" data-choice="color" data-value="${key}">${title}</button>`,
      )
      .join('')}
    </div></div>
    <div class="param-group">
      ${range(s, 'amount', '采样密度', 1, 100)}
      ${range(s, 'diameter', '颗粒大小', 5, 100)}
      ${range(s, 'depth', '空间纵深', 0, 100)}
      ${range(s, 'zoom', '视图缩放', 40, 240)}
    </div>
    ${scene.layers ? toggle('complete', '补全遮挡区', 'layers-2', s.complete, '加入单独补绘的背景点云') : ''}
    <div class="details">采样点数<strong id="point-count"></strong>坐标系<strong>XYZ + RGB</strong></div>
    <div class="options"><p class="micro mode-tip">${icon('rotate-3d', 20)}拖动旋转，滚轮或双指缩放。双击画面回到初始视角。</p>
    <button class="button neutral" id="save-cloud">${icon('download', 17)}导出 PLY 点云</button></div>`;
}
export function drawPanel(mode, s, scene, tracking) {
  document.querySelector('#panel-name').textContent = {
    spatial: '镜头控制',
    depth: '深度分析',
    cloud: '点云控制',
  }[mode];
  body.innerHTML =
    mode === 'spatial' ? spatial(s, tracking) : mode === 'depth' ? depth(s, scene) : cloud(s, scene);
  syncChoices(s);
  if (mode === 'depth') updateLegend(s);
  if (mode === 'cloud') countPoints(scene, s);
}
