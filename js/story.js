import { defaults, clamp, pointCount } from './geometry.js';
import { createRenderer } from './render.js';
import { surface } from './scenes.js';

export const DURATION = 22;
export const chapters = [
  { start: 0, label: '原始图像', title: '从一张照片开始', tag: 'IMAGE' },
  { start: 3, label: '深度估计', title: '估计每个像素的远近', tag: 'DEPTH' },
  { start: 8, label: '三维点云', title: '把像素投到三维空间', tag: 'POINT CLOUD' },
  { start: 15, label: '空间运镜', title: '让镜头沿轨迹运动', tag: 'PARALLAX' },
];
export const chapterAt = (t) => (t < 3 ? 0 : t < 8 ? 1 : t < 15 ? 2 : 3);
const smooth = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
const interp = (start, end, t) => start + (end - start) * t;
const span = (t, a, b) => smooth((t - a) / (b - a));
const type = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';

// Re-render the current scene for each frame. The same composition code
// drives playback and offline encoding, including the depth comparison and
// the transition from the frontal point cloud to an oblique camera.
export function makeStory(canvas, scene, settings, preferCPU = false) {
  const width = canvas.width,
    height = canvas.height;
  const ratio = scene.width / scene.height;
  const tw = Math.round(Math.min(width, height * ratio)),
    th = Math.round(Math.min(height, width / ratio));
  const portrait = ratio <= 0.96;
  const left = portrait ? Math.round(width * 0.965 - tw) : Math.round((width - tw) / 2),
    top = Math.round((height - th) / 2);
  const ctx = canvas.getContext('2d', { alpha: false });
  const backing = document.createElement('canvas');
  backing.width = tw;
  backing.height = th;
  const view = createRenderer(backing, preferCPU);
  view.isExport = true;
  view.load(scene);
  view.resize(tw, th);

  const depth = surface(tw, th);
  view.render('depth', { ...defaults('depth'), gamma: 63, palette: 'magma' });
  depth.drawImage(backing, 0, 0);
  const cloud = { ...defaults('cloud'), amount: 70, diameter: 76 };
  const total = pointCount(scene, cloud);
  const preset = { ...settings, follow: false };
  const label = [
    '单张彩色图像    /    ' + scene.width + ' × ' + scene.height,
    '颜色越亮，估计位置越靠近镜头',
    total.toLocaleString('en-US') +
      ' 个采样点' +
      (scene.layers ? '，含单独补绘的背景' : '，各自携带位置和颜色'),
    '近景移动得快，远景移动得慢，形成空间视差',
  ];
  const draw = (layer, opacity = 1) => {
    if (opacity <= 0) return;
    ctx.globalAlpha = clamp(opacity);
    ctx.drawImage(layer, left, top, tw, th);
    ctx.globalAlpha = 1;
  };
  function caption(t) {
    const index = chapterAt(t),
      item = chapters[index];
    const start = t - item.start,
      end = (chapters[index + 1]?.start ?? DURATION + 1) - t;
    const alpha = (index === 0 ? 1 : smooth(start / 0.32)) * smooth(end / 0.34);
    const base = width / 1600;
    ctx.save();
    ctx.scale(base, base);
    const shade = ctx.createLinearGradient(0, 595, 0, 900);
    shade.addColorStop(0, '#02030500');
    shade.addColorStop(0.7, '#0203057a');
    shade.addColorStop(1, '#020305c7');
    if (!portrait) {
      ctx.fillStyle = shade;
      ctx.fillRect(0, 595, 1600, 305);
    }
    const topShade = ctx.createLinearGradient(0, 0, 0, 180);
    topShade.addColorStop(0, '#0007');
    topShade.addColorStop(1, '#0000');
    ctx.fillStyle = topShade;
    ctx.fillRect(0, 0, 1600, 180);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'white';
    ctx.shadowColor = '#0003';
    ctx.shadowBlur = 6;
    ctx.font = '700 33px Grotesk,sans-serif';
    ctx.fillText('LAYR', 95, 75);
    ctx.fillStyle = '#ff814a';
    for (const y of [68, 61, 54]) {
      ctx.beginPath();
      ctx.moveTo(51, y);
      ctx.lineTo(68, y - 9);
      ctx.lineTo(85, y);
      ctx.lineTo(68, y + 9);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#1b140c66';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffffeb';
    ctx.font = '400 20px Plex,monospace';
    ctx.fillText(item.tag, portrait ? left / base - 40 : 1544, 70);
    ctx.textAlign = 'left';
    ctx.globalAlpha = alpha;
    ctx.translate(0, (1 - alpha) * 12);
    if (portrait) {
      const space = left / base - 120;
      ctx.fillStyle = '#ff804f';
      ctx.font = '400 24px Plex,monospace';
      ctx.fillText('0' + (index + 1) + '   /   04', 69, 360);
      ctx.font = '600 52px ' + type;
      ctx.fillStyle = 'white';
      ctx.fillText(item.title, 67, 450, space);
      ctx.font = '400 28px ' + type;
      ctx.fillStyle = '#d2d4da';
      ctx.fillText(label[index], 69, 518, space);
      for (let j = 0; j < 4; j++) {
        ctx.fillStyle = j === index ? '#ff8249' : '#36373e';
        ctx.fillRect(70 + j * 67, 577, 56, 4);
      }
      ctx.restore();
      return;
    }
    ctx.fillStyle = '#ff804f';
    ctx.fillRect(62, 715, 5, 51);
    ctx.fillStyle = '#fff';
    ctx.font = '600 51px ' + type;
    ctx.fillText(item.title, 87, 760);
    ctx.font = '400 28px ' + type;
    ctx.fillStyle = '#f6f6f6ee';
    ctx.fillText(label[index], 89, 817);
    ctx.restore();
  }
  function paint(t) {
    ctx.fillStyle = '#07080a';
    ctx.fillRect(0, 0, width, height);
    if (t < 4.9) {
      draw(scene.image);
      const f = span(t, 2.24, 4.9);
      if (f > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, f * tw, th);
        ctx.clip();
        draw(depth.canvas);
        ctx.restore();
        const x = left + f * tw,
          glow = ctx.createLinearGradient(x - 32, 0, x + 1, 0);
        glow.addColorStop(0, '#ffd78b00');
        glow.addColorStop(1, '#fff6d85c');
        ctx.fillStyle = glow;
        ctx.fillRect(x - 32, top, 32, th);
        ctx.fillStyle = '#fff6e7';
        ctx.fillRect(x - 1.25, top, 2.5, th);
      }
    } else if (t < 7.25) {
      draw(depth.canvas);
    } else if (t < 15.95) {
      const reveal = span(t, 7.25, 8.7);
      const spin = span(t, 8.1, 10.35) - span(t, 10.65, 13.6) * 1.83 + span(t, 13.6, 15.6) * 0.83;
      const pull = span(t, 8.04, 10.24) - span(t, 13.53, 15.61);
      const angleLimit = clamp(ratio, 0.43, 1);
      cloud.yaw = -spin * 0.53 * angleLimit;
      cloud.pitch = 0.126 * Math.sin(pull * 1.7) * Math.min(1, 1.95 / ratio);
      cloud.zoom = interp(123.45679, 89, pull);
      cloud.diameter = interp(110, 58, pull);
      cloud.depth = interp(10, 78, pull);
      view.render('cloud', cloud, 0);
      if (reveal < 1) draw(depth.canvas);
      draw(backing, reveal);
      const exit = span(t, 14.85, 15.95);
      if (exit > 0) {
        view.render('spatial', preset, (t - 15.95) / 6.05);
        draw(backing, exit);
      }
    } else {
      view.render('spatial', preset, (t - 15.95) / 6.05);
      draw(backing);
    }
    caption(t);
  }
  const destroy = () => {
    view.destroy();
    view.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    backing.width = depth.canvas.width = 1;
  };
  return { paint, destroy };
}
