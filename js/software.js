import { camera, clamp, makeLut, cloudPose, pointGrid, pointLayers } from './geometry.js';

// Canvas fallback for environments without WebGL. It uses the same depth
// and projection, with inverse sampling at a smaller preview resolution.
export class SoftwareView {
  constructor(canvas) {
    this.name = 'Canvas 2D';
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.layer = document.createElement('canvas');
    this.tmp = this.layer.getContext('2d');
  }
  load(scene) {
    this.scene = scene;
    const { mesh } = scene;
    this.q = new Float32Array(mesh.depth.length);
    this.q.forEach((_, i) => {
      this.q[i] = (mesh.depth[i] / 255) ** 0.64 - 0.43;
    });
  }
  resize(w, h) {
    const scale = this.isExport ? 1 : Math.min(1, 800 / Math.max(w, h));
    this.width = this.canvas.width = Math.round(w * scale);
    this.height = this.canvas.height = Math.round(h * scale);
    this.layer.width = this.width;
    this.layer.height = this.height;
    this.output = this.ctx.createImageData(this.width, this.height);
    this.z = new Float32Array(this.width * this.height);
  }
  render(mode, s, phase, manual = [0, 0]) {
    const { width: W, height: H, scene, ctx } = this;
    const { w, h, rgb, depth } = scene.mesh;
    const out = this.output.data;
    const ratio = scene.width / scene.height;
    if (mode === 'cloud') {
      out.fill(8);
      this.z.fill(-100);
      const [nx, ny] = pointGrid(s, ratio);
      const [yaw, pitch] = cloudPose(s, phase);
      const cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        cx = Math.cos(pitch),
        sx = Math.sin(pitch);
      const a = Math.min(1, ratio),
        b = Math.min(1, 1 / ratio);
      const px = Math.max(1, Math.floor(((0.24 + s.diameter * 0.0106) * W) / nx));
      const lut = makeLut('ice');
      for (const { depth, rgb, mask, continuous } of pointLayers(scene, s))
        for (let j = 0; j < ny; j++)
          for (let i = 0; i < nx; i++) {
            const u = (i + 0.5) / nx,
              v = (j + 0.5) / ny;
            const k = Math.floor(v * h) * w + Math.floor(u * w);
            if (mask && mask[k] < 128) continue;
            const z =
              1 / (0.82 + (continuous ? continuous[k] : depth[k] / 255) ** 0.64 * s.depth * 0.012);
            const x = (u - 0.5) * z * a,
              y = (0.5 - v) * z * b;
            const t = (1 - z) * cy - x * sy;
            const zp = y * sx + t * cx;
            const size = (0.81 * s.zoom) / 100 / Math.max(0.32, 1 - zp);
            const left = Math.floor((0.5 + ((x * cy + (1 - z) * sy) / a) * size) * W);
            const top = Math.floor((0.5 - ((y * cx - t * sx) / b) * size) * H);
            for (let iy = top; iy < top + px; iy++)
              for (let ix = left; ix < left + px; ix++) {
                if (ix < 0 || ix >= W || iy < 0 || iy >= H) continue;
                const n = iy * W + ix;
                if (this.z[n] >= zp) continue;
                this.z[n] = zp;
                for (let c = 0; c < 3; c++)
                  out[n * 4 + c] =
                    s.color === 'rgb'
                      ? rgb[k * 4 + c] * 1.21 + 12
                      : s.color === 'white'
                        ? rgb[k * 4] * 0.66 + 86
                        : lut[4 * depth[k] + c];
              }
          }
      for (let i = 3; i < out.length; i += 4) out[i] = 255;
      ctx.putImageData(this.output, 0, 0);
      return;
    }
    const lut = mode === 'depth' ? makeLut(s.palette) : null;
    const p = lut ? null : camera(s, phase, manual, ratio);
    const ca = p ? Math.cos(p.roll) / p.crop : 1,
      sa = p ? Math.sin(p.roll) / p.crop : 0;
    const alpha = lut ? s.mix / 100 : 0;
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const u = (i + 0.5) / W,
          v = (j + 0.5) / H;
        const ox = (u - 0.5) * ca + ((v - 0.5) * sa) / ratio;
        const oy = (v - 0.5) * ca - (u - 0.5) * sa * ratio;
        let k = Math.floor(v * h) * w + Math.floor(u * w);
        if (p) {
          for (let pass = 0; pass < 3; pass++) {
            const q = this.q[k],
              z = 1 - p.zoom * (0.78 + (0.37 + p.depth * 0.74) * q);
            const x = clamp(Math.floor((ox * z + 0.5 - p.x * q * 1.16) * w), 0, w - 1);
            const y = clamp(Math.floor((oy * z + 0.5 - p.y * q * 1.16) * h), 0, h - 1);
            k = y * w + x;
          }
        }
        const n = j * W + i;
        this.z[n] = depth[k] / 255;
        if (lut) {
          const f = Math.round(this.z[n] ** (s.gamma / 100) * 255);
          const idx = (s.invert ? 255 - f : f) * 4;
          for (let c = 0; c < 3; c++)
            out[n * 4 + c] = rgb[k * 4 + c] * (1 - alpha) + lut[idx + c] * alpha;
        } else {
          for (let c = 0; c < 3; c++) out[n * 4 + c] = rgb[k * 4 + c];
        }
        out[n * 4 + 3] = 255;
      }
    ctx.putImageData(this.output, 0, 0);
    if (p && s.dof && s.blur > 0) {
      this.tmp.filter = 'blur(' + Math.max(W, H) * s.blur * 0.000069 + 'px)';
      this.tmp.drawImage(this.canvas, 0, 0);
      for (let i = 0; i < W * H; i++)
        out[i * 4 + 3] = clamp(1 - Math.abs(this.z[i] - s.focus / 100) * 1.65) * 255;
      ctx.drawImage(this.layer, 0, 0);
      this.tmp.putImageData(this.output, 0, 0);
      ctx.drawImage(this.layer, 0, 0);
    }
  }
  sample(x, y) {
    return this.z[
      Math.min(this.height - 1, Math.floor(y * this.height)) * this.width +
        Math.min(this.width - 1, Math.floor(x * this.width))
    ];
  }
  destroy() {
    this.scene = null;
    this.layer.width = 0;
  }
}
