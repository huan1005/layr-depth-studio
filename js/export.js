import * as ui from './dialog.js';
import { icon } from './icons.js';
import { modes, pointCount } from './geometry.js';
import { generate, movieSize } from './output.js';
const find = (q) => ui.dialog.querySelector(q);

const labels = {
  movie: ['循环短片', 'film', 'MP4 / WebM'],
  frame: ['当前画面', 'camera', 'PNG'],
  map: ['原始灰度深度图', 'stack', 'PNG'],
  ply: ['彩色点云', 'points', 'PLY'],
};
export function showExport(data, initial) {
  const { scene, mode, settings, cloud } = data;
  let kind = initial || (mode === 'depth' ? 'frame' : 'movie'),
    limit = 1920;
  const keys = Object.keys(labels).filter((k) => mode !== 'depth' || k !== 'movie');
  const large = Math.max(scene.width, scene.height) > 1280;
  ui.show(
    '导出作品',
    'download',
    `
    <div class="export-preview">
      <img class="preview-img" alt=""><div class="export-cards"><h3></h3><p class="caption"></p></div>
    </div>
    <div class="export-options">${keys.map((k) => `<button class="export-item" data-output="${k}">${icon(labels[k][1])}${labels[k][0]}<span>${labels[k][2]}</span><em></em></button>`).join('')}</div>
    <div id="quality" class="form-row">
      <span>输出长边</span>
      <div class="buttonrow">
        <button class="choice" data-limit="1280">1280 px</button>
        <button class="choice on" data-limit="1920">${Math.min(1920, Math.floor(Math.max(scene.width, scene.height) / 2) * 2)} px</button>
      </div>
    </div>
    <div class="micro" id="export-note"></div>
    <div class="dialog-buttons"><button class="button neutral" data-close>取消</button><button class="button primary" id="make">${icon('download', 17)}开始导出</button></div>`,
  );
  find('.preview-img').src = scene.thumb;
  find('.export-preview h3').textContent = scene.name;
  const refresh = () => {
    const movie = kind === 'movie';
    const [width, height] = movie ? movieSize(scene, limit) : [scene.width, scene.height];
    const count = pointCount(scene, cloud);
    find('.export-preview .caption').textContent =
      kind === 'ply'
        ? count.toLocaleString('en-US') + ' 点 · XYZ + RGB'
        : width + ' × ' + height + (movie ? ' · ' + settings.duration + ' 秒' : '');
    find('#quality').hidden = !movie || !large;
    find('#export-note').textContent = {
      movie:
        '以当前' +
        (mode === 'cloud' ? '点云视角' : '运镜轨迹') +
        '导出一轮无声动画。优先使用 MP4，浏览器不支持时会改用 WebM。不会录入界面或摄像头画面。',
      frame: '保存「' + modes[mode] + '」当前帧，保留画面效果，不含控件、字幕或对比分割线。',
      map: '保存未着色的相对深度图，近处偏白，远处偏黑。深度值没有实际距离单位。',
      ply:
        '导出当前采样密度、纵深和 RGB 颜色。' +
        (scene.layers && cloud.complete ? '包含单独补绘的背景。' : '') +
        '可用 MeshLab 或 CloudCompare 打开。',
    }[kind];
    ui.dialog
      .querySelectorAll('[data-output]')
      .forEach((btn) => btn.setAttribute('aria-pressed', btn.dataset.output === kind));
    ui.dialog.querySelectorAll('[data-limit]').forEach((btn) => {
      const on = +btn.dataset.limit === limit;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on);
    });
  };
  for (const b of ui.dialog.querySelectorAll('[data-output]'))
    b.onclick = () => {
      kind = b.dataset.output;
      refresh();
    };
  for (const b of ui.dialog.querySelectorAll('[data-limit]'))
    b.onclick = () => {
      limit = +b.dataset.limit;
      refresh();
    };
  refresh();
  find('#make').onclick = () => exportOne(data, kind, limit);
}

export function exportSelection(scene, matte, kind, retry) {
  return exportOne({ scene, matte, retry }, kind);
}
export function exportStory(scene, settings) {
  return exportOne({ scene, settings }, 'story', window.innerWidth < 650 ? 1280 : 1920);
}

async function exportOne(data, kind, limit) {
  const control = new AbortController(),
    { signal } = control;
  const progress = ui.progress('正在导出', 'download', '文件在此设备上生成，可随时取消。', () =>
    control.abort(),
  );
  progress('准备渲染', 0);
  try {
    const { blob, ext } = await generate(data, kind, limit, signal, progress);
    signal.throwIfAborted();
    if (!blob.size) throw Error('文件为空，请重试或选择其他格式。');
    const url = URL.createObjectURL(blob);
    const filename =
      'LAYR-' + data.scene.name.replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]+/g, '_') + '-' + kind + '.' + ext;
    const total =
      blob.size >= 1048576
        ? (blob.size / 1048576).toFixed(2) + ' MB'
        : Math.ceil(blob.size / 1024) + ' KB';
    ui.show(
      '作品已生成',
      'circle-check',
      `
      ${kind === 'ply' ? '' : kind === 'movie' || kind === 'story' ? '<video class="out-preview" controls autoplay muted loop playsinline></video>' : '<img class="out-preview" alt="导出图片预览">'}
      <div class="info-block"><h3 style="overflow-wrap:anywhere"></h3><span class="caption">${ext.toUpperCase()} · ${total}</span></div>
      <div class="dialog-buttons"><button class="button neutral" data-close>完成</button><a id="download-file" class="button primary">${icon('download')}保存到本机</a></div>`,
      { cancel: () => setTimeout(() => URL.revokeObjectURL(url), 30000) },
    );
    find('h3').textContent = filename;
    if (kind !== 'ply') find('.out-preview').src = url;
    if (kind === 'cutout') find('.out-preview').classList.add('checkerboard');
    const link = find('a');
    link.href = url;
    link.download = filename;
    link.onclick = () => {
      link.innerHTML = icon('download') + '再次保存';
    };
  } catch (error) {
    if (signal.aborted) return;
    console.error(error);
    ui.notice(
      '导出失败',
      error.message || '此浏览器暂不支持该格式。',
      data.retry ||
        (() => (kind === 'story' ? exportStory(data.scene, data.settings) : showExport(data, kind))),
    );
  }
}
