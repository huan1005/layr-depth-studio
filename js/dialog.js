import { icon } from './icons.js';
import { cloudPoint } from './geometry.js';
export const dialog = document.getElementById('dialog');
const find = (q) => dialog.querySelector(q);
const toastEl = document.querySelector('#toast');
let toastTimer, cancelHandler;
export function toast(text, symbol = 'circle-check') {
  clearTimeout(toastTimer);
  toastEl.innerHTML = icon(symbol);
  const label = document.createElement('span');
  label.textContent = text;
  toastEl.append(label);
  toastEl.hidden = false;
  toastTimer = setTimeout(() => (toastEl.hidden = true), 3000);
}
export function close() {
  const handler = cancelHandler;
  cancelHandler = null;
  handler?.();
  if (dialog.open) dialog.close();
  dialog.querySelector('video')?.pause();
  dialog.replaceChildren();
}
dialog.addEventListener('cancel', (ev) => {
  ev.preventDefault();
  close();
});
dialog.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) {
    close();
    return;
  }
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientY < r.top || e.clientX > r.right || e.clientY > r.bottom) close();
  }
});
export function show(title, symbol, content, options = {}) {
  const handler = cancelHandler;
  cancelHandler = null;
  handler?.();
  toastEl.hidden = true;
  dialog.classList.toggle('large', !!options.large);
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${icon(symbol, 21)}${title}</h2>
    <button class="square" data-close aria-label="关闭">${icon('x', 20)}</button></div>
    <div class="dialog-body">${content}</div>`;
  cancelHandler = options.cancel;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  find('[data-close]')?.focus({ preventScroll: true });
  return dialog;
}
export function notice(title, text, retry) {
  show(
    title,
    'circle-alert',
    `<p id="notice"></p><div class="dialog-buttons"><button class="button neutral" data-close>关闭</button>${retry ? '<button class="button primary" id="retry">重试</button>' : ''}</div>`,
  );
  find('#notice').textContent = text;
  if (retry)
    find('#retry').onclick = () => {
      close();
      retry();
    };
}
export function progress(title, symbol, info, cancel) {
  show(
    title,
    symbol,
    `<div class="form-row"><strong id="task">准备中</strong><span id="progress-text"></span></div>
    <div role="progressbar" aria-label="任务进度" aria-valuemin="0" aria-valuemax="100" class="progress-bar"><b></b></div>
    <p></p><div class="dialog-buttons"><button class="button neutral" data-close>取消</button></div>`,
    { cancel },
  );
  find('p').textContent = info;
  const task = find('#task'),
    value = find('#progress-text'),
    bar = find('.progress-bar'),
    fill = bar.firstChild;
  return (msg, fraction) => {
    if (!task.isConnected) return;
    task.textContent = msg;
    const n = Math.round(fraction * 100);
    value.textContent = n + '%';
    bar.setAttribute('aria-valuenow', n);
    fill.style.width = n + '%';
  };
}
export function help(explain) {
  const shortcuts = [
    ['播放或暂停', 'Space'],
    ['原图对比', 'C'],
    ['切换视图', '1 / 2 / 3'],
    ['全屏预览', 'F'],
    ['一键演示', 'D'],
    ['深度选区', 'S'],
    ['画布内移动', '方向键'],
    ['重置当前视图', 'R'],
    ['关闭弹窗或退出全屏', 'Esc'],
  ];
  show(
    '使用指南',
    'circle-help',
    `<div class="info-block"><h3>${icon('image-plus')}从一张照片开始</h3>
    <p>选择下方场景，或导入一张有清晰前景和远景的照片。也可以拖入或粘贴图片，单张最大 40 MB。照片只在本机处理，刷新后清除。点「一键演示」可用当前图片生成一段 22 秒的讲解短片。</p></div>
    <div class="info-block"><h3>${icon('move-3d')}给镜头一条路径</h3>
    <p>在画面上拖动，或选择运镜轨迹后按播放。打开景深虚化，再点击想看清的物体。打开头部追踪时，请正对镜头，缓慢向两侧移动。</p></div>
    <div class="info-block"><h3>${icon('box')}看见照片的空间结构</h3>
    <p>在深度图上移动指针或轻触取样，拖动分割线对照原图。点「深度选区」可用远近范围导出透明图片。进入三维点云后拖动旋转，滚轮或双指缩放。导出时可选视频、图片和带颜色的点云。</p></div>
    <div class="keylist">${shortcuts.map(([name, key]) => `<div>${name}<kbd>${key}</kbd></div>`).join('')}</div>
    <div class="dialog-buttons"><button class="button neutral" id="how-link">${icon('book-open')}视觉原理</button><button class="button primary" data-close>开始体验</button></div>`,
    { large: true },
  );
  find('#how-link').onclick = explain;
}

function previewCloud(scene) {
  const canvas = find('#point-image'),
    ctx = canvas.getContext('2d');
  const { w, h, rgb, depth } = scene.mesh;
  const a = scene.width / scene.height;
  const size = 340;
  ctx.fillStyle = '#090a0c';
  ctx.fillRect(0, 0, 400, 250);
  for (let y = 0; y < h; y += 4)
    for (let x = 0; x < w; x += 4) {
      const i = y * w + x;
      const [px, py, pz] = cloudPoint(x / (w - 1), y / (h - 1), depth[i] / 255, a, 70);
      const z = 0.9 * pz + 0.436 * px;
      const row = 0.9 * px - 0.436 * pz;
      const k = size / (1 - z * 0.55);
      ctx.fillStyle = 'rgb(' + rgb[4 * i] + ' ' + rgb[4 * i + 1] + ' ' + rgb[4 * i + 2] + ')';
      ctx.fillRect(195 + k * row, 125 - k * (py + 0.1 * z), 1.6, 1.6);
    }
}
export function explain(scene, switchTo) {
  if (!scene) return;
  show(
    '一张图如何产生视差',
    'book-open',
    `
    <div class="how"><div><img id="color-photo" alt="场景原图"><strong>原始图像</strong></div><div><img id="depth-photo" alt="黑白相对深度图"><strong>相对深度</strong></div>
      <div><canvas id="point-image" width="400" height="250"></canvas><strong>空间点云</strong></div></div>
    <div class="info-block"><h3>先估计远近</h3>
      <p>Depth Anything V2 Small 从单张照片推测每个像素的相对深度。灰度图中，越亮的地方通常离相机越近。数值只适合在同一张图中比较，不能换算成米。</p>
      <div class="caption" id="inference-stats"></div>
    </div>
    <div class="info-block"><h3>再把像素放回空间</h3>
      <p>用虚拟针孔相机沿每条视线放置彩色采样点。空间预览会在深度变化大的位置细分网格，让近景移动得更快。现在的画面用了 ${(scene.mesh.indices.length / 3).toLocaleString('en-US')} 个三角形。</p>
    </div>
    <div class="info-block"><h3>哪些是照片里看不到的？</h3>
      <p>${scene.layers ? '星环示例还用 BiRefNet 分离宇航员，用单独补绘的背景和它的深度图填补遮挡。在点云中关闭「补全遮挡区」可以看原始结果。其他照片从邻近远景取色。' : '人物背后的纹理只能用周围的远景近似补齐。'}透明物体、发丝和大幅转动可能露出接缝。调低运镜幅度，或切到点云视图，可以观察这些边界。</p></div>
    <div class="dialog-buttons"><button class="button neutral" id="see-cloud">${icon('points')}查看点云</button><button class="button primary" id="see-depth">${icon('compare')}对照深度图</button></div>`,
    { large: true },
  );
  find('#color-photo').src = scene.src;
  find('#depth-photo').src = scene.depthSrc;
  find('#inference-stats').textContent = scene.example
    ? '示例预计算 · FP32 · 多尺度融合'
    : '浏览器实时推理 · 8 位量化 · ' + scene.inputSize.join(' × ') + ' · ' + scene.ms + ' ms';
  previewCloud(scene);
  find('#see-cloud').onclick = () => {
    close();
    switchTo('cloud');
  };
  find('#see-depth').onclick = () => {
    close();
    switchTo('depth', true);
  };
}
export function confirmTracking(accept) {
  show(
    '让画面跟随头部',
    'scan-face',
    `
    <p>正对摄像头，等画面显示跟随中，再缓慢左右移动。镜头会根据脸部在画面中的位置改变视角。</p>
    <div class="info-block"><h3>${icon('shield-check')}仅在此设备定位</h3><p>只使用摄像头，不录音。YuNet 在浏览器里定位人脸，画面不上传、不保存，也不会出现在导出作品里。关闭追踪或切到其他标签页时停止摄像头。</p></div>
    <div class="dialog-buttons"><button class="button neutral" data-close>取消</button><button class="button primary" id="start-track">${icon('video')}开启摄像头</button></div>`,
  );
  find('#start-track').onclick = () => {
    close();
    accept();
  };
}
export function managePhotos(list, remove) {
  show(
    '管理导入的图片',
    'images',
    '<p>导入的图片只保留在当前页面。移除图片不会删除本地文件。</p><div class="info-block" id="import-list"></div><div class="dialog-buttons"><button class="button neutral" data-close>完成</button></div>',
  );
  for (const item of list) {
    const row = document.createElement('div');
    row.className = 'card-line';
    row.innerHTML =
      '<img alt=""><div><h3></h3></div><button class="square">' + icon('trash-2') + '</button>';
    row.querySelector('img').src = item.thumb;
    row.querySelector('h3').textContent = item.name;
    row.querySelector('button').setAttribute('aria-label', '移除' + item.name);
    row.querySelector('button').onclick = async () => {
      row.querySelector('button').disabled = true;
      const ok = await remove(item);
      if (ok === false) return;
      row.remove();
      if (!find('#import-list')?.children.length) close();
    };
    find('#import-list').append(row);
  }
}
