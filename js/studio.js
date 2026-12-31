import { bundled } from './resources.js';
import { icon, icons } from './icons.js';
import { defaults, modes, clamp, cloudPose, paths } from './geometry.js';
import { examples, openScene, importImage, sampleDepth, releaseScene } from './scenes.js';
import { createRenderer } from './render.js';
import {
  drawPanel,
  syncToggles,
  syncChoices,
  paintRange,
  setParam,
  updateLegend,
  countPoints,
} from './panel.js';
import { Tracker } from './tracking.js';
import * as ui from './dialog.js';

icons();
const $ = (id) => document.getElementById(id);
const stage = $('stage'),
  canvas = $('canvas'),
  frame = $('frame'),
  poster = $('poster');
const hasReducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const modeSettings = {
  spatial: defaults('spatial'),
  depth: defaults('depth'),
  cloud: defaults('cloud'),
};
const assets = [];
const phase = { spatial: 0, depth: 0, cloud: 0 };
const playback = { spatial: !hasReducedMotion, depth: false, cloud: !hasReducedMotion };
const manual = [0, 0],
  target = [0, 0];
let scene,
  renderer,
  mode = 'spatial',
  loop = true,
  comparing = false,
  split = 50,
  dirty = false;
let changing = false,
  requestID = 0,
  contextLost = false,
  lastDraw = 0,
  raf = 0;
let noteTimer,
  idleTimer,
  lastProbe,
  frameCount = 0,
  fpsAt = 0;
let lastTick = 0,
  previousPlaying = false;
let s = modeSettings.spatial;
const tracker = new Tracker((message) => {
  syncToggles(s, false);
  if (mode === 'spatial') setPlaying(previousPlaying);
  ui.notice('头部追踪已关闭', message);
});

function note(text, symbol = 'hand', ms = 2400) {
  if (!scene) return;
  const el = $('stage-note');
  el.hidden = false;
  el.innerHTML = icon(symbol, 16) + '<span></span>';
  el.querySelector('span').textContent = text;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => (el.hidden = true), ms);
}
function status(text, ok = true) {
  $('engine').textContent = text;
  $('status-dot').classList.toggle('ok', ok);
}
function setLoading(active) {
  changing = active;
  $('export').disabled = $('tour').disabled = active || !scene;
  $('panel-body').inert = !scene;
  stage.setAttribute('aria-busy', active);
  status(active ? '准备场景' : '本地渲染', !active);
}
function drawShelf() {
  $('manage').hidden = !assets.length;
  const list = $('scenes');
  list.classList.toggle('scroll', !!assets.length);
  list.replaceChildren();
  for (const item of [...assets, ...examples]) {
    const btn = document.createElement('button');
    btn.className = 'scene';
    btn.dataset.id = item.id;
    btn.setAttribute('aria-label', item.name);
    btn.innerHTML =
      '<img alt="" draggable="false"><span></span><i class="check">' + icon('check', 12) + '</i>';
    btn.querySelector('img').src = item.thumb;
    btn.querySelector('span').textContent = item.name;
    btn.onclick = () => select(item);
    list.append(btn);
  }
  markSelected();
}
function markSelected() {
  for (const el of $('scenes').children) {
    const on = el.dataset.id === (scene?.id || examples[0].id);
    el.setAttribute('aria-pressed', on);
    el.classList.toggle('active', on);
    if (on) {
      const list = $('scenes');
      const child = el.getBoundingClientRect(),
        box = list.getBoundingClientRect();
      if (child.left < box.left || child.right > box.right)
        list.scrollLeft += child.left - box.left - 4;
    }
  }
}
function fit() {
  if (!scene || contextLost) return;
  const rect = frame.getBoundingClientRect();
  const ratio = scene.width / scene.height;
  const w = Math.min(rect.width, rect.height * ratio);
  const h = w / ratio;
  $('display').style.width = w + 'px';
  $('display').style.height = h + 'px';
  const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
  const maxPixels = mode === 'cloud' ? 2160 : 2048;
  const k = Math.min(pixelRatio, maxPixels / Math.max(w, h));
  renderer.resize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  refresh();
}
new ResizeObserver(() => fit()).observe(frame);
function present(next) {
  const first = !scene;
  drag = pinch = null;
  pointers.clear();
  renderer.load(next);
  scene = next;
  target.fill(0);
  manual.fill(0);
  stopTracking();
  setComparison(false);
  hideProbe();
  stage.classList.toggle('portrait', scene.width < scene.height);
  frame.style.setProperty('--ratio', scene.width / scene.height);
  $('before').src = scene.src;
  $('scene-name').textContent = scene.name;
  $('scene-en').textContent = scene.en.toUpperCase();
  $('size').textContent = scene.width + ' × ' + scene.height;
  $('canvas').setAttribute('aria-label', scene.alt + '。' + modes[mode] + '，可拖动');
  phase.spatial = phase.cloud = 0;
  if (s === modeSettings.cloud) {
    s.yaw = -0.25;
    s.pitch = 0.085;
    s.zoom = 100;
  }
  if (!first && mode === 'spatial' && s.dof) s.focus = Math.round(sampleDepth(scene, 0.5, 0.5) * 100);
  if (!first && mode !== 'depth' && !hasReducedMotion) playback[mode] = true;
  setLoading(false);
  markSelected();
  buildView();
  fit();
  draw();
  poster.style.opacity = 0;
  poster.hidden = true;
  if (!hasReducedMotion && !first)
    canvas.animate([{ opacity: 0.65 }, { opacity: 1 }], { duration: 290 });
}
async function select(item) {
  if (item.id === scene?.id && !changing) return;
  stopTracking();
  const id = ++requestID;
  setLoading(true);
  try {
    const next = await openScene(item);
    if (id !== requestID) return;
    present(next);
  } catch (err) {
    if (id !== requestID) return;
    setLoading(false);
    if (!scene) status('未能打开场景', false);
    console.error(err);
    ui.notice('无法打开场景', err.message, () => select(item));
  }
}
function buildView() {
  if (!scene) return;
  s = modeSettings[mode];
  $('panel').dataset.mode = mode;
  for (const btn of document.querySelectorAll('[data-view]')) {
    const on = btn.dataset.view === mode;
    btn.classList.toggle('chosen', on);
    btn.setAttribute('aria-pressed', on);
  }
  stage.dataset.mode = mode;
  stage.classList.toggle('picking', !!s.dof);
  $('scene-text').hidden = mode !== 'spatial' || comparing;
  $('legend').hidden = mode !== 'depth';
  $('transport').hidden = mode === 'depth';
  frame.classList.toggle('plain', mode !== 'spatial' || comparing);
  $('after-label').textContent = modes[mode];
  $('canvas').setAttribute('aria-label', scene.alt + '。' + modes[mode] + '，可拖动');
  drawPanel(mode, s, scene, tracker.enabled);
  updateTransport();
  refresh();
}
function switchView(view, compare = false) {
  if (!scene) return;
  if (mode !== view) {
    drag = pinch = null;
    pointers.clear();
    stopTracking();
    target.fill(0);
    manual.fill(0);
    mode = view;
    hideProbe();
    $('stage-note').hidden = true;
  }
  setComparison(compare);
  buildView();
  fit();
}
function reset() {
  if (!scene) return;
  stopTracking();
  modeSettings[mode] = defaults(mode);
  phase[mode] = 0;
  target.fill(0);
  manual.fill(0);
  setComparison(false);
  if (mode !== 'depth') {
    loop = true;
    playback[mode] = !hasReducedMotion;
  }
  hideProbe();
  buildView();
  fit();
  ui.toast('已重置' + modes[mode] + '参数', 'rotate-ccw');
}
function updateTransport() {
  const p = playback[mode];
  $('play').setAttribute('aria-label', p ? '暂停' : '播放');
  $('play').innerHTML = icon(p ? 'pause' : 'play', 23);
  $('loop').setAttribute('aria-pressed', loop);
  if (mode !== 'depth') {
    $('duration').textContent = formatTime(s.duration);
    syncTimeline();
  }
  lastTick = 0;
}
function formatTime(t) {
  return '00:' + Math.floor(t).toString().padStart(2, '0');
}
function syncTimeline() {
  if (mode === 'depth') return;
  const v = phase[mode];
  const input = $('timeline');
  input.value = Math.round(v * 1000);
  input.style.setProperty('--pos', v * 100 + '%');
  const time = formatTime(v * s.duration);
  if ($('elapsed').textContent !== time) {
    $('elapsed').textContent = time;
    input.setAttribute('aria-valuetext', time + ' / ' + formatTime(s.duration));
  }
}
function setPlaying(value) {
  if (mode === 'depth') return;
  if (value && tracker.enabled) stopTracking(false);
  if (value && phase[mode] >= 1) phase[mode] = 0;
  playback[mode] = value;
  updateTransport();
  refresh();
}
function togglePlay() {
  setPlaying(!playback[mode]);
}
function refresh() {
  dirty = true;
  if (!raf && !document.hidden) raf = requestAnimationFrame(tick);
}
function draw() {
  if (!scene || contextLost) return;
  renderer.render(mode, s, phase[mode], manual);
  dirty = false;
}
function tick(time) {
  raf = 0;
  if (!scene || document.hidden || contextLost) return;
  const isMoving = playback[mode] && !changing && !ui.dialog.open;
  const dt = lastTick ? Math.min(0.1, (time - lastTick) * 0.001) : 0;
  lastTick = time;
  const goal = tracker.enabled ? tracker.target : target;
  let catching = false;
  if (mode === 'spatial') {
    for (let i = 0; i < 2; i++) {
      const diff = goal[i] - manual[i];
      if (Math.abs(diff) > 0.0006) {
        manual[i] += diff * (1 - Math.exp(-Math.max(0.001, dt) * 11));
        catching = true;
      } else {
        manual[i] = goal[i];
      }
    }
  }
  if (isMoving) {
    phase[mode] += dt / s.duration;
    if (phase[mode] >= 1) {
      if (loop) phase[mode] %= 1;
      else {
        phase[mode] = 1;
        setPlaying(false);
      }
    }
    syncTimeline();
  }
  const advancing = catching || isMoving || tracker.enabled;
  if (dirty || advancing) {
    const gap = renderer.name === 'Canvas 2D' ? 33 : 1000 / 60 - 1.0;
    if (dirty || time - lastDraw >= gap) {
      draw();
      lastDraw = time;
      frameCount++;
      if (!fpsAt) fpsAt = time;
      if (time - fpsAt > 850) {
        const fps = Math.round(((frameCount - 1) * 1000) / (time - fpsAt));
        $('fps').textContent = Math.max(1, fps) + ' FPS';
        frameCount = 1;
        fpsAt = time;
      }
    }
  }
  if (advancing && !raf) raf = requestAnimationFrame(tick);
  else if (!advancing) {
    frameCount = fpsAt = lastTick = 0;
    $('fps').textContent = mode === 'depth' ? '静态' : '已暂停';
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (tracker.enabled) stopTracking();
    cancelAnimationFrame(raf);
    raf = lastTick = frameCount = fpsAt = 0;
  } else refresh();
});
window.addEventListener('pagehide', () => stopTracking());
ui.dialog.addEventListener('close', refresh);

function setComparison(on) {
  comparing = on;
  $('curtain').hidden = !on;
  $('compare').setAttribute('aria-pressed', on);
  $('scene-text').hidden = on || mode !== 'spatial';
  frame.classList.toggle('plain', on || mode !== 'spatial');
  if (on) {
    stopTracking();
    hideProbe();
    setSplit(50);
    $('stage-note').hidden = true;
  }
  refresh();
}
function setSplit(x) {
  split = clamp(x, 3, 97);
  frame.style.setProperty('--split', split + '%');
  $('handle').setAttribute('aria-valuenow', Math.round(split));
  for (const tag of frame.querySelectorAll('.split-tag')) {
    tag.style.opacity =
      (tag.classList.contains('left') ? split : 100 - split) * frame.clientWidth < 10000 ? '0' : '1';
  }
}
$('handle').onpointerdown = (e) => {
  e.preventDefault();
  $('handle').setPointerCapture(e.pointerId);
};
$('handle').onpointermove = (e) => {
  if (!$('handle').hasPointerCapture(e.pointerId)) return;
  const rect = frame.getBoundingClientRect();
  setSplit(((e.clientX - rect.left) * 100) / rect.width);
};
$('handle').onkeydown = (e) => {
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  setSplit(e.key === 'Home' ? 3 : e.key === 'End' ? 97 : split + (e.key === 'ArrowRight' ? 2 : -2));
};
function fullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (stage.classList.contains('is-full')) stage.classList.remove('is-full');
  else if (stage.requestFullscreen)
    stage.requestFullscreen().catch(() => stage.classList.add('is-full'));
  else stage.classList.add('is-full');
  showHud();
}
function showHud() {
  frame.classList.remove('idle');
  clearTimeout(idleTimer);
  if (document.fullscreenElement || stage.classList.contains('is-full'))
    idleTimer = setTimeout(() => frame.classList.add('idle'), 2800);
}
frame.addEventListener('pointermove', showHud);
frame.addEventListener('pointerdown', showHud);
document.addEventListener('fullscreenchange', () => {
  showHud();
  fit();
});
function hideProbe() {
  lastProbe = null;
  $('probe').hidden = true;
}
function probe(x, y) {
  const p = $('probe');
  p.hidden = false;
  p.style.left = 100 * x + '%';
  p.style.top = 100 * y + '%';
  const bounds = canvas.getBoundingClientRect(),
    frameRect = frame.getBoundingClientRect();
  const px = bounds.left - frameRect.left + x * bounds.width;
  const py = bounds.top - frameRect.top + y * bounds.height;
  p.classList.toggle('flip', px > frameRect.width - 154);
  p.querySelector('b').style.top = clamp(py, 23, frameRect.height - 25) - py - 14 + 'px';
  const value = sampleDepth(scene, x, y);
  p.querySelector('b').textContent = '相对深度 ' + value.toFixed(3);
  lastProbe = [x, y];
}
function pointAt(event) {
  const rect = canvas.getBoundingClientRect();
  return [
    clamp((event.clientX - rect.left) / rect.width),
    clamp((event.clientY - rect.top) / rect.height),
  ];
}
function focus(x, y) {
  const focal = $('focal');
  s.focus = Math.round(clamp(renderer.sample(x, y)) * 100);
  setParam('focus', s.focus);
  focal.hidden = true;
  focal.style.left = 100 * x + '%';
  focal.style.top = 100 * y + '%';
  void focal.offsetWidth;
  focal.hidden = false;
  refresh();
}
const pointers = new Map();
let drag = null,
  pinch = null;
function distance() {
  const [a, b] = Array.from(pointers.values());
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
canvas.onpointerdown = (e) => {
  if (!scene || e.button !== 0) return;
  const [x, y] = pointAt(e);
  if (comparing && e.clientX < frame.getBoundingClientRect().left + split * 0.01 * frame.clientWidth)
    return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (mode === 'depth') {
    probe(x, y);
    return;
  }
  if (mode === 'cloud' && pointers.size === 2) {
    pinch = { start: distance(), zoom: s.zoom };
    drag = null;
    return;
  }
  if (mode === 'spatial' && tracker.enabled) return;
  if (mode === 'spatial' && s.follow && e.pointerType === 'touch') {
    target[0] = 2 * x - 1;
    target[1] = 2 * y - 1;
    refresh();
  }
  drag = { id: e.pointerId, start: [x, y], yaw: s.yaw, pitch: s.pitch, moved: false };
};
canvas.onpointermove = (e) => {
  if (!scene) return;
  const [x, y] = pointAt(e);
  if (
    comparing &&
    e.clientX < frame.getBoundingClientRect().left + split * 0.01 * frame.clientWidth &&
    !drag
  ) {
    hideProbe();
    return;
  }
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (mode === 'depth') {
    probe(x, y);
    return;
  }
  if (mode === 'cloud' && pinch && pointers.size === 2) {
    s.zoom = clamp(Math.round((pinch.zoom * distance()) / Math.max(pinch.start, 1)), 40, 240);
    setParam('zoom', s.zoom);
    refresh();
    return;
  }
  if (!drag || drag.id !== e.pointerId) {
    if (s.follow && e.pointerType !== 'touch') {
      target[0] = 2 * x - 1;
      target[1] = 2 * y - 1;
      refresh();
    }
    return;
  }
  const dx = x - drag.start[0],
    dy = y - drag.start[1];
  if (Math.abs(dx) * canvas.clientWidth + Math.abs(dy) * canvas.clientHeight > 4) drag.moved = true;
  if (!drag.moved) return;
  if (mode === 'cloud') {
    if (playback.cloud) {
      [drag.yaw, drag.pitch] = cloudPose(s, phase.cloud);
      phase.cloud = 0;
      setPlaying(false);
    }
    s.yaw = drag.yaw + dx * 3.6;
    s.pitch = clamp(drag.pitch + dy * 2.5, -1.49, 1.49);
  } else if (!tracker.enabled) {
    target[0] = s.follow ? 2 * x - 1 : clamp(dx * 3.6, -1, 1);
    target[1] = s.follow ? 2 * y - 1 : clamp(dy * 3.4, -1, 1);
  }
  refresh();
};
function releasePointer(e) {
  const [x, y] = pointAt(e);
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (drag?.id === e.pointerId) {
    if (!drag.moved && e.type === 'pointerup' && mode === 'spatial') {
      if (s.dof) focus(x, y);
      else if (!s.follow) note('拖动画面，探索不同视角', 'hand', 1500);
    }
    drag = null;
  }
  if (!s.follow || e.pointerType === 'touch') target.fill(0);
  refresh();
}
canvas.onpointerup = releasePointer;
canvas.onpointercancel = releasePointer;
canvas.onpointerleave = (ev) => {
  if (!drag) target.fill(0);
  if (ev.pointerType !== 'touch') hideProbe();
  refresh();
};
canvas.onkeydown = (e) => {
  if (!scene || tracker.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
  const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
  const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
  if (!dx && !dy && e.key !== 'Enter' && e.key !== 'Home') return;
  e.preventDefault();
  const home = e.key === 'Home';
  if (mode === 'cloud') {
    if (home || e.key === 'Enter') canvas.ondblclick();
    else {
      if (playback.cloud) {
        [s.yaw, s.pitch] = cloudPose(s, phase.cloud);
        phase.cloud = 0;
        setPlaying(false);
      }
      s.yaw += dx * 0.1;
      s.pitch = clamp(s.pitch + dy * 0.1, -1.49, 1.49);
    }
  } else if (mode === 'depth') {
    const [x, y] = lastProbe || [0.5, 0.5];
    const step = e.shiftKey ? 0.1 : 0.02;
    probe(home ? 0.5 : clamp(x + dx * step), home ? 0.5 : clamp(y + dy * step));
  } else if (e.key === 'Enter' && s.dof) focus(0.5, 0.5);
  else {
    target[0] = home ? 0 : clamp(target[0] + dx * 0.18, -1, 1);
    target[1] = home ? 0 : clamp(target[1] + dy * 0.18, -1, 1);
  }
  refresh();
};
canvas.onblur = () => {
  if (!drag) target.fill(0);
  hideProbe();
  refresh();
};
canvas.ondblclick = () => {
  if (mode === 'cloud') {
    Object.assign(s, { yaw: -0.25, pitch: 0.085, zoom: 100 });
    phase.cloud = 0;
    setParam('zoom', 100);
    updateTransport();
    refresh();
  }
};
canvas.addEventListener(
  'wheel',
  (e) => {
    if (mode !== 'cloud') return;
    e.preventDefault();
    s.zoom = Math.round(clamp(s.zoom * Math.exp(-e.deltaY * 0.0015), 40, 240));
    setParam('zoom', s.zoom);
    refresh();
  },
  { passive: false },
);
function stopTracking(resume = true) {
  if (!tracker.enabled) return;
  const shouldResume = resume && previousPlaying && mode === 'spatial';
  tracker.stop();
  target.fill(0);
  syncToggles(s, false);
  playback.spatial = shouldResume;
  updateTransport();
  refresh();
}
async function startTracking() {
  if (mode !== 'spatial') return;
  previousPlaying = playback.spatial;
  setPlaying(false);
  setComparison(false);
  s.follow = false;
  syncToggles(s, true);
  try {
    const promise = tracker.start();
    refresh();
    await promise;
  } catch (error) {
    tracker.stop();
    syncToggles(s, false);
    setPlaying(previousPlaying);
    ui.notice('摄像头不可用', error.message);
  }
}
$('center-face').onclick = () => tracker.calibrate();
$('stop-face').onclick = () => stopTracking();
$('panel-body').addEventListener('input', (e) => {
  const el = e.target,
    k = el.dataset.param;
  if (!k) return;
  s[k] = Number(el.value);
  paintRange(el);
  if (k === 'duration') updateTransport();
  if (k === 'amount') countPoints(scene, s);
  refresh();
});
$('panel-body').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const { path, toggle, choice, value } = btn.dataset;
  if (path) {
    if (tracker.enabled) stopTracking(false);
    s.path = path;
    phase.spatial = 0;
    target.fill(0);
    syncChoices(s);
    setPlaying(true);
  }
  if (choice) {
    s[choice] = value;
    syncChoices(s);
    if (mode === 'depth') updateLegend(s);
  }
  if (toggle === 'face') {
    if (tracker.enabled) stopTracking();
    else ui.confirmTracking(startTracking);
  } else if (toggle) {
    s[toggle] = !s[toggle];
    if (toggle === 'complete') countPoints(scene, s);
    if (toggle === 'dof') {
      stage.classList.toggle('picking', s.dof);
      if (s.dof) note('点击画面选择焦点', 'focus');
    }
    if (toggle === 'follow') {
      if (s.follow) {
        stopTracking(false);
        setPlaying(false);
        note(
          matchMedia('(pointer:coarse)').matches ? '轻拖画面控制视角' : '移动鼠标控制视角',
          'mouse-pointer-2',
        );
      } else target.fill(0);
    }
    syncToggles(s, tracker.enabled);
  }
  if (btn.id === 'slice') openSelection();
  if (btn.id === 'save-cloud') openExport('ply');
  if (btn.id === 'save-depth') openExport('map');
  refresh();
});
$('timeline').oninput = (e) => {
  if (tracker.enabled) stopTracking(false);
  const value = Number(e.target.value);
  setPlaying(false);
  phase[mode] = value / 1000;
  syncTimeline();
  refresh();
};
$('loop').onclick = () => {
  loop = !loop;
  updateTransport();
  note(loop ? '循环播放已开启' : '播放完本轮后暂停', 'repeat', 1400);
};
$('play').onclick = togglePlay;
$('reset').onclick = reset;
$('compare').onclick = () => setComparison(!comparing);
$('expand').onclick = $('leave-full').onclick = fullscreen;
document
  .querySelectorAll('[data-view]')
  .forEach((btn) => (btn.onclick = () => switchView(btn.dataset.view)));
const explain = () => {
  stopTracking();
  ui.explain(scene, switchView);
};
$('model').onclick = $('explain').onclick = explain;
$('help').onclick = () => {
  stopTracking();
  ui.help(explain);
};

async function openSelection() {
  if (!scene || changing) return;
  stopTracking();
  try {
    const { cutout } = await import('./cutout.js');
    if (!ui.dialog.open) cutout(scene);
  } catch (error) {
    console.error(error);
    ui.notice('无法打开深度选区', '请重试，或尝试尺寸较小的图像。', openSelection);
  }
}
async function openTour() {
  if (!scene || changing) return;
  stopTracking();
  try {
    const { tour } = await import('./tour.js');
    if (!ui.dialog.open) await tour(scene, { ...modeSettings.spatial });
  } catch (error) {
    console.error(error);
    ui.notice('无法播放演示', '请检查网络连接后重试。', openTour);
  }
}
$('tour').onclick = openTour;

async function openExport(kind) {
  if (!scene || changing) return;
  stopTracking();
  try {
    const { showExport } = await import('./export.js');
    if (!ui.dialog.open)
      showExport(
        {
          scene,
          mode,
          settings: { ...s },
          cloud: { ...modeSettings.cloud },
          time: phase[mode],
          manual: [...manual],
        },
        kind,
      );
  } catch (error) {
    console.error(error);
    ui.notice('无法加载导出工具', '请检查网络连接后重试。', () => openExport(kind));
  }
}
$('export').onclick = () => openExport();

$('upload').onclick = () => $('file').click();
$('file').onchange = (e) => {
  const input = e.target,
    file = input.files[0];
  if (file) insert(file);
  input.value = '';
};
async function insert(file) {
  if (ui.dialog.open) return;
  if (assets.length >= 8) {
    ui.notice('已导入 8 张图片', '请先在场景库的「管理导入」中移除一张图片。');
    return;
  }
  const id = ++requestID;
  stopTracking();
  setLoading(true);
  const control = new AbortController();
  const notify = ui.progress(
    '生成空间影像',
    'layers-3',
    bundled
      ? '正在使用内置的离线模型。照片仅在本机处理。'
      : '首次导入需加载约 25 MB 的模型和推理引擎。照片仅在本机处理，不会上传。',
    () => control.abort(),
  );
  try {
    const { scene: next, asset } = await importImage(file, notify, control.signal);
    if (requestID !== id) {
      releaseScene(asset);
      return;
    }
    assets.unshift(asset);
    drawShelf();
    mode = 'spatial';
    s = modeSettings.spatial;
    present(next);
    ui.close();
    ui.toast('已生成深度图 · 本机推理 ' + (asset.ms / 1000).toFixed(2) + ' 秒');
  } catch (error) {
    if (control.signal.aborted) return;
    console.error(error);
    ui.notice('无法导入图片', error.message, () => insert(file));
  } finally {
    if (id === requestID) setLoading(false);
    refresh();
  }
}
$('manage').onclick = () =>
  ui.managePhotos(assets, async (item) => {
    if (scene.id === item.id) {
      await select(assets.find((a) => a !== item) || examples[0]);
      if (scene.id === item.id) return false;
    }
    assets.splice(assets.indexOf(item), 1);
    releaseScene(item);
    drawShelf();
  });
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  if (!ui.dialog.open) {
    dragDepth++;
    $('drop').hidden = false;
  }
});
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('drop').hidden = true;
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('drop').hidden = true;
  if (e.dataTransfer.files[0] && !ui.dialog.open) insert(e.dataTransfer.files[0]);
});
document.addEventListener('paste', (e) => {
  if (!ui.dialog.open && e.clipboardData?.files[0]) {
    e.preventDefault();
    insert(e.clipboardData.files[0]);
  }
});
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || ui.dialog.open || !scene || e.repeat) return;
  if (e.key === 'Escape') {
    if (stage.classList.contains('is-full')) fullscreen();
    else if (comparing) setComparison(false);
    else if (tracker.enabled) stopTracking();
    return;
  }
  if (e.code === 'Space') {
    if (e.target.closest('button') && e.target.matches(':focus-visible') && e.target.id !== 'play')
      return;
    e.preventDefault();
    togglePlay();
    return;
  }
  switch (e.key.toLowerCase()) {
    case 'f':
      fullscreen();
      break;
    case 'r':
      reset();
      break;
    case 'c':
      setComparison(!comparing);
      break;
    case '1':
      switchView('spatial');
      break;
    case '2':
      switchView('depth');
      break;
    case '3':
      switchView('cloud');
      break;
    case '?':
      $('help').click();
      break;
    case 'd':
      openTour();
      break;
    case 's':
      openSelection();
      break;
  }
});
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  contextLost = true;
  poster.src = scene?.src || examples[0].src;
  poster.style.opacity = 1;
  poster.hidden = false;
  status('正在恢复渲染', false);
});
canvas.addEventListener('webglcontextrestored', () => {
  contextLost = false;
  renderer = createRenderer(canvas);
  if (scene) present(scene);
});
function boot() {
  drawShelf();
  try {
    drawPanel('spatial', modeSettings.spatial, null, false);
    renderer = createRenderer(canvas);
    $('api-name').textContent = renderer.name;
    // A shared presentation can only select a bundled scene and preset.
    const args = new URLSearchParams(location.hash.slice(1));
    const selected = examples.find((a) => a.id === args.get('scene')) || examples[0];
    const view = args.get('view'),
      path = args.get('path');
    if (paths.some((p) => p[0] === path)) modeSettings.spatial.path = path;
    for (const k of ['strength', 'depth', 'focus', 'blur']) {
      const value = args.get(k);
      if (value && /^\d{1,3}$/.test(value)) modeSettings.spatial[k] = clamp(Number(value), 0, 100);
    }
    modeSettings.spatial.dof = args.get('dof') === '1';
    if (selected.id !== examples[0].id) {
      poster.src = selected.src;
      poster.alt = selected.alt;
    }
    select(selected).then(() => {
      if (!scene || scene.id !== selected.id || changing) return;
      if (view === 'depth' || view === 'cloud') switchView(view);
      else if (view === 'demo') openTour();
    });
  } catch (error) {
    console.error(error);
    ui.notice('无法启动渲染器', '请使用支持 WebGL 2 的浏览器，或重新启用图形加速后刷新。');
  }
}
boot();
