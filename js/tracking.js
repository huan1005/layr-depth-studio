import { worker } from './resources.js';
import { clamp } from './geometry.js';
import { surface } from './scenes.js';

export class Tracker {
  constructor(onError) {
    this.onError = onError;
    this.video = document.getElementById('webcam');
    this.overlay = document.getElementById('face-layer').getContext('2d');
    this.frame = document.getElementById('tracker');
    this.text = document.getElementById('face-status');
    this.target = [0, 0];
    this.enabled = false;
    this.version = 0;
  }
  calibrate() {
    this.center = null;
    this.target = [0, 0];
    this.text.textContent = '正在校准';
  }
  async start() {
    if (!navigator.mediaDevices?.getUserMedia)
      throw Error('此环境不支持摄像头。请在 HTTPS 或 localhost 中打开页面。');
    this.stop();
    this.enabled = true;
    const version = this.version;
    this.ctx ??= surface(640, 640, true);
    this.center = null;
    this.text.textContent = '正在连接';
    this.frame.hidden = false;
    const stale = () => this.version !== version;
    const fail = (message) => {
      if (stale()) return;
      this.stop();
      this.onError(message);
    };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      if (stale()) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      stream.getVideoTracks()[0].onended = () => fail('摄像头已断开');
      this.video.srcObject = stream;
      await this.video.play();
      if (stale()) return;
      this.text.textContent = '加载模型';
      const net = (this.worker = worker('vision'));
      net.onmessage = ({ data }) => {
        if (stale()) return;
        clearTimeout(this.deadline);
        if (data.kind === 'error') {
          fail('头部定位模型启动失败，请检查网络并重试');
          return;
        }
        if (data.kind === 'face') this.location(data.face);
        this.timer = setTimeout(() => this.nextFrame(net, fail), 47);
      };
      net.onerror = () => fail('头部定位模型未能加载');
      this.deadline = setTimeout(() => fail('启动超时，已关闭摄像头'), 60000);
      net.postMessage({ kind: 'loadFace' });
    } catch (e) {
      const message = {
        NotAllowedError: '没有摄像头权限。可在浏览器地址栏允许访问后重试。',
        NotFoundError: '未找到摄像头，可使用鼠标或触屏拖动视角。',
        NotReadableError: '摄像头可能正被其他应用占用，请稍后重试。',
      };
      fail(message[e.name] || '暂时无法打开摄像头。可以随时用鼠标或触屏控制镜头。');
    }
  }
  nextFrame(net, fail) {
    if (!this.enabled) return;
    try {
      const v = this.video,
        w = v.videoWidth,
        h = v.videoHeight,
        n = Math.min(w, h);
      if (!n) throw Error();
      this.ctx.drawImage(v, (w - n) / 2, (h - n) / 2, n, n, 0, 0, 640, 640);
      const pixels = this.ctx.getImageData(0, 0, 640, 640).data;
      net.postMessage({ kind: 'detect', pixels }, [pixels.buffer]);
      this.deadline = setTimeout(() => fail('头部定位超时'), 10000);
    } catch {
      fail('读取摄像头画面失败');
    }
  }
  location(face) {
    const ctx = this.overlay;
    ctx.clearRect(0, 0, 160, 160);
    if (!face) {
      this.text.textContent = '寻找人脸';
      this.target = [0, 0];
      return;
    }
    this.text.textContent = '跟随中';
    const { cx, cy, w, h } = face;
    const center = (this.center ??= [cx, cy]);
    this.target = [clamp((center[0] - cx) * 4.2, -1, 1), clamp((cy - center[1]) * 4.2, -1, 1)];
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ff8952';
    ctx.beginPath();
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        const x = (cx + a * w * 0.52) * 160,
          y = (cy + b * h * 0.52) * 160;
        ctx.moveTo(x - a * 10, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y - b * 10);
      }
    ctx.stroke();
  }
  stop() {
    this.version++;
    this.enabled = false;
    clearTimeout(this.deadline);
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
    this.stream?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    this.stream = null;
    this.video.pause();
    this.video.srcObject = null;
    this.overlay.clearRect(0, 0, 160, 160);
    if (this.ctx) {
      this.ctx.clearRect(0, 0, 640, 640);
    }
    this.frame.hidden = true;
    this.target = [0, 0];
    this.center = null;
  }
}
