import { icon } from './icons.js';
import { makeStory, chapters, DURATION, chapterAt } from './story.js';
import { paintRange } from './panel.js';
import * as ui from './dialog.js';

const time = (n) => '00:' + String(Math.floor(n)).padStart(2, '0');

export async function tour(scene, preset) {
  let playing = true,
    t = 0,
    frame,
    clock,
    chapter = -1,
    closed = false,
    story;
  const canLink = scene.example && /^https?:$/.test(location.protocol);
  const dialog = ui.show(
    '视觉演示',
    'film',
    `
    <div class="film-screen">
      <canvas aria-label="从图像到点云再到空间运镜的实时演示"></canvas>
      <button class="replay" hidden>${icon('rotate-ccw', 22)}重新播放</button>
    </div>
    <div class="chapter-list" role="group" aria-label="跳转到演示章节">
      ${chapters.map((ch) => `<button class="chapter" data-start="${ch.start}"><span>${time(ch.start)}</span>${ch.label}</button>`).join('')}
    </div>
    <div class="film-controls">
      <button id="film-play" class="square" aria-label="暂停演示">${icon('pause', 23)}</button>
      <span id="film-time" class="time">00:00</span>
      <input aria-label="演示进度" id="film-range" type="range" min="0" max="${DURATION * 100}" value="0">
      <span class="time">${time(DURATION)}</span>
      ${canLink ? '<button class="square" id="film-link" title="复制此示例的演示链接" aria-label="复制演示链接">' + icon('link') + '</button>' : ''}
      <button id="film-save" class="button primary">${icon('download')}导出演示</button>
    </div>`,
    {
      cancel: () => {
        closed = true;
        cancelAnimationFrame(frame);
        story?.destroy();
        dialog.classList.remove('film');
        dialog.onkeydown = null;
      },
    },
  );
  dialog.classList.add('film');
  const $ = (q) => dialog.querySelector(q);
  const input = $('#film-range'),
    play = $('#film-play'),
    replay = $('.replay');
  const list = Array.from(dialog.querySelectorAll('.chapter'));
  const canvas = $('canvas');
  canvas.width = window.innerWidth < 650 ? 960 : 1440;
  canvas.height = (canvas.width * 9) / 16;
  try {
    story = makeStory(canvas, scene, preset);
  } catch (e) {
    console.error(e);
    ui.notice('当前环境无法生成演示', '请刷新后重试。');
    return;
  }
  function paint() {
    story.paint(t);
    input.value = Math.round(t * 100);
    paintRange(input);
    $('#film-time').textContent = time(t);
    input.setAttribute('aria-valuetext', time(t));
    if (chapter !== chapterAt(t)) {
      chapter = chapterAt(t);
      list.forEach((b, i) => {
        b.setAttribute('aria-pressed', i === chapter);
        b.classList.toggle('on', i === chapter);
      });
    }
    replay.hidden = t < DURATION;
  }
  function setPlay(on) {
    playing = on;
    if (playing && t >= DURATION) t = 0;
    play.setAttribute('aria-label', on ? '暂停演示' : '播放演示');
    play.innerHTML = icon(on ? 'pause' : 'play', 23);
    clock = performance.now();
    cancelAnimationFrame(frame);
    if (on) frame = requestAnimationFrame(update);
  }
  function update(now) {
    if (closed || !playing) return;
    if (now - clock >= 1000 / 30 - 1) {
      t = Math.min(DURATION, t + Math.min(0.115, (now - clock) / 1000));
      clock = now;
      paint();
      if (t === DURATION) {
        setPlay(false);
        return;
      }
    }
    frame = requestAnimationFrame(update);
  }
  play.onclick = canvas.onclick = () => setPlay(!playing);
  replay.onclick = () => setPlay(true);
  input.oninput = () => {
    setPlay(false);
    t = Number(input.value) / 100;
    paint();
  };
  list.forEach(
    (b) =>
      (b.onclick = () => {
        t = +b.dataset.start;
        paint();
        setPlay(true);
      }),
  );
  dialog.onkeydown = (e) => {
    if (
      e.code === 'Space' &&
      e.target !== input &&
      (!e.target.closest('button') || e.target === play || !e.target.matches(':focus-visible'))
    ) {
      e.preventDefault();
      e.stopPropagation();
      setPlay(!playing);
    }
  };
  if (canLink)
    $('#film-link').onclick = async () => {
      const url = new URL(location.href);
      url.search = '';
      const params = new URLSearchParams({ scene: scene.id, view: 'demo', path: preset.path });
      for (const k of ['strength', 'depth', 'focus', 'blur']) params.set(k, preset[k]);
      if (preset.dof) params.set('dof', '1');
      url.hash = params.toString();
      try {
        await navigator.clipboard.writeText(url.href);
        if (closed) return;
        const button = $('#film-link');
        button.innerHTML = icon('check');
        button.title = '链接已复制';
        setTimeout(() => {
          button.innerHTML = icon('link');
          button.title = '复制此示例的演示链接';
        }, 1900);
      } catch {
        if (!closed) window.prompt('复制演示链接', url.href);
      }
    };
  $('#film-save').onclick = async () => {
    setPlay(false);
    try {
      const { exportStory } = await import('./export.js');
      if (!closed) exportStory(scene, preset);
    } catch {
      if (!closed) ui.notice('无法打开导出工具', '请检查网络连接后重试。');
    }
  };
  play.focus({ preventScroll: true });
  paint();
  setPlay(true);
}
