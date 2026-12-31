import { clamp } from './geometry.js';

// Multilevel Otsu thresholding. Search all pairs of cuts in a 64-bin
// histogram using prefix sums. A leaf near the lens, a face and its
// background can then occupy different ranges even when the leaf is small.
export function autoBands(bins) {
  const n = bins.length;
  const mass = new Float64Array(n + 1),
    moment = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    mass[i + 1] = mass[i] + bins[i];
    moment[i + 1] = moment[i] + (i + 0.5) * bins[i];
  }
  const minimum = Math.max(1, 0.008 * mass[n]);
  const quality = (left, right) => {
    const area = mass[right] - mass[left];
    if (area < minimum) return -Infinity;
    const m = moment[right] - moment[left];
    return (m * m) / area;
  };
  let best = -Infinity,
    lo = -1,
    hi = -1;
  for (let i = 1; i < n - 1; i++)
    for (let j = i + 1; j < n; j++) {
      const score = quality(0, i) + quality(i, j) + quality(j, n);
      if (score > best) {
        best = score;
        lo = i;
        hi = j;
      }
    }
  if (lo < 0) return { far: [0, 33], mid: [33, 67], near: [67, 100] };
  function midgap(bound) {
    let from = bound,
      to = bound;
    while (from > 0 && !bins[from - 1]) from--;
    while (to < n && !bins[to]) to++;
    return Math.round(((from + to) * 50) / n);
  }
  const x = clamp(midgap(lo), 1, 98);
  const y = clamp(midgap(hi), x + 1, 99);
  return { far: [0, x], mid: [x, y], near: [y, 100] };
}
export function chooseBand(bands, depth, w, h) {
  // Prefer the nearest layer unless it is a small out-of-centre element.
  const threshold = bands.near[0] / 100,
    middle = bands.mid[0] / 100;
  let near = 0,
    mid = 0,
    totalMid = 0,
    count = 0;
  for (let y = 0; y < h; y += 4)
    for (let x = 0; x < w; x += 4) {
      const d = depth[y * w + x];
      if (d >= threshold) near++;
      else if (d >= middle) totalMid++;
      if (Math.abs(x / w - 0.5) < 0.2 && Math.abs(y / h - 0.5) < 0.23) {
        if (d >= middle && d < threshold) mid++;
        count++;
      }
    }
  if (!near) return totalMid ? 'mid' : 'far';
  return near < Math.ceil(w / 4) * Math.ceil(h / 4) * 0.16 && mid > count * 0.34 ? 'mid' : 'near';
}

// Two linear-time running sums, normalized at the borders.
function average(a, tmp, w, h, r) {
  for (let j = 0; j < h; j++) {
    const start = j * w;
    let sum = 0;
    for (let x = 0; x < r; x++) sum += a[start + x];
    for (let i = 0; i < w; i++) {
      if (i + r < w) sum += a[start + i + r];
      if (i > r) sum -= a[start + i - r - 1];
      tmp[start + i] = sum / (Math.min(w - 1, i + r) - Math.max(0, i - r) + 1);
    }
  }
  for (let i = 0; i < w; i++) {
    let sum = 0;
    for (let y = 0; y < r; y++) sum += tmp[y * w + i];
    for (let j = 0; j < h; j++) {
      if (j + r < h) sum += tmp[(j + r) * w + i];
      if (j > r) sum -= tmp[(j - r - 1) * w + i];
      a[j * w + i] = sum / (Math.min(h - 1, j + r) - Math.max(0, j - r) + 1);
    }
  }
}

// Local linear guided filtering couples the predicted depth boundary to
// the photo's luminance. Work on a capped preview grid, then interpolate
// its alpha channel at export. The input colour and depth are untouched.
export function guidedDepth(rgba, gray, w, h) {
  const n = w * h;
  const radius = Math.min(w - 1, h - 1, Math.max(1, Math.round(Math.max(w, h) / 180)));
  const tmp = new Float32Array(n);
  const I = new Float32Array(n),
    p = new Float32Array(n);
  const a = new Float32Array(n),
    b = new Float32Array(n);
  const luma = (i) =>
    (rgba[i * 4] * 0.2126 + rgba[i * 4 + 1] * 0.7152 + rgba[i * 4 + 2] * 0.0722) / 255;
  for (let i = 0; i < n; i++) {
    I[i] = luma(i);
    p[i] = gray[i * 4] / 255;
    a[i] = I[i] * I[i];
    b[i] = I[i] * p[i];
  }
  for (const channel of [I, p, a, b]) average(channel, tmp, w, h, radius);
  for (let i = 0; i < n; i++) {
    const variance = Math.max(0, a[i] - I[i] * I[i]);
    a[i] = (b[i] - I[i] * p[i]) / (variance + 0.0017);
    b[i] = p[i] - a[i] * I[i];
  }
  average(a, tmp, w, h, radius);
  average(b, tmp, w, h, radius);
  for (let i = 0; i < n; i++) p[i] = clamp(0.8 * (a[i] * luma(i) + b[i]) + (0.2 * gray[4 * i]) / 255);
  return p;
}
function soft(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}
// Values nearer than 'high' or farther than 'low' fade to transparency.
// A full-width selection always includes the range endpoints 0 and 1.
export function alphaForDepth(d, low, high, edge) {
  if (!edge) return d >= low && d <= high ? 1 : 0;
  const start = low <= 0 ? 1 : soft(0.5 + (d - low) / edge);
  const end = high >= 1 ? 1 : soft(0.5 + (high - d) / edge);
  return start * end;
}

export function applySelection(target, rgb, depth, settings, style) {
  const { low, high, edge } = settings;
  let coverage = 0;
  for (let i = 0; i < depth.length; i++) {
    const k = 4 * i,
      alpha = alphaForDepth(depth[i], low / 100, high / 100, edge / 100);
    coverage += alpha;
    if (style === 'mask') {
      target[k] = target[k + 1] = target[k + 2] = alpha * 255;
      target[k + 3] = 255;
    } else {
      target[k] = rgb[k];
      target[k + 1] = rgb[k + 1];
      target[k + 2] = rgb[k + 2];
      target[k + 3] = style === 'photo' ? 255 : alpha * 255;
    }
  }
  return coverage / depth.length;
}
