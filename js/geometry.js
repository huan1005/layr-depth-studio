// Work in normalized image coordinates. The depth model estimates relative
// inverse depth, with bright pixels nearer. No metric scale is inferred.
export const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
export const paths = [
  ['orbit', '环绕', 'M6 20C6 7 65 3 66 16C67 29 7 34 6 20Z', 'M35 3v30M4 23 68 13'],
  [
    'push',
    '推进',
    'M13 29 52 11 M41 10 52 11 46 19',
    'M9 13v18h31V13ZM35 4v16h29V4ZM9 13 35 4M40 31l24-11',
  ],
  ['slide', '横移', 'M7 22 65 14 M56 9 65 14 58 21', 'M7 10v23M65 3v23M7 10 65 3M7 33 65 26'],
  [
    'rise',
    '升降',
    'M35 32 35 5 M28 12 35 5 42 12',
    'M10 28 36 22 62 28 36 34ZM10 10 36 4 62 10 36 16Z',
  ],
  ['swing', '摇移', 'M7 11Q34 40 65 11 M55 11H65L63 21', 'M7 11 36 4 65 11M36 4v19M12 7Q36 25 60 7'],
  [
    'infinity',
    '漫游',
    'M36 18C27 9 21 6 15 7C2 9 4 29 16 29C29 29 42 7 55 7C69 7 68 28 56 29C48 30 43 25 36 18Z',
    'M4 18h64M36 4v28',
  ],
];
export const modes = { spatial: '空间预览', depth: '深度图', cloud: '三维点云' };
export const palettes = [
  ['magma', '熔岩', ['#0b0826', '#342373', '#803b99', '#c54f79', '#f77b55', '#ffc66b', '#ffface']],
  ['ice', '冰川', ['#0a102c', '#244082', '#157db8', '#1eb6bc', '#8ce7cf', '#fcffef']],
  ['gray', '灰度', ['#000000', '#ffffff']],
  [
    'turbo',
    '光谱',
    ['#280d50', '#404dfa', '#169eff', '#0ee0bd', '#8cf550', '#efd135', '#ff6f1f', '#9a1a0c'],
  ],
];
export function defaults(mode) {
  if (mode === 'depth') return { palette: 'magma', gamma: 68, mix: 100, invert: false };
  if (mode === 'cloud')
    return {
      color: 'rgb',
      complete: true,
      amount: 66,
      diameter: 54,
      depth: 67,
      zoom: 100,
      yaw: -0.25,
      pitch: 0.085,
      duration: 12,
    };
  return {
    path: 'orbit',
    strength: 52,
    depth: 70,
    duration: 8,
    focus: 76,
    blur: 50,
    dof: false,
    follow: false,
  };
}

// x and y are off-axis camera offsets, z is the distance moved towards
// the subject. All paths share a closed period and a continuous seam.
export function pathPose(path, phase) {
  const t = phase * Math.PI * 2;
  const a = Math.sin(t),
    b = Math.cos(t);
  switch (path) {
    case 'slide':
      return [a, 0, 0, 0];
    case 'push':
      return [0, 0, (1 - b) * 0.5, 0];
    case 'rise':
      return [0, -a * 0.87, 0.14 * (1 - b), 0];
    case 'swing':
      return [a * 0.79, (0.5 - a * a) * 0.43, 0.12 * a * a, a];
    case 'infinity':
      return [a, 0.54 * Math.sin(t * 2), 0.22 * (1 - b), -0.15 * Math.sin(t * 2)];
    default:
      return [a, 0.56 * b, 0.09 * (1 - b), 0];
  }
}

export function camera(s, phase, manual, ratio) {
  const [mx, my, mz, turn] = pathPose(s.path, phase);
  const amp = s.strength / 100;
  const z = s.depth / 100;
  const x = (0.066 * amp * mx + 0.05 * manual[0]) * z;
  const y = (0.076 * amp * my + 0.05 * manual[1]) * z;
  const roll = turn * amp * 0.062;
  const swing = s.path === 'swing' ? Math.max(ratio, 1 / ratio) * 0.065 * amp : 0;
  const motion = s.path === 'push' ? 0 : 0.106 * amp * z;
  const extra = Math.max(Math.abs(manual[0]), Math.abs(manual[1])) * 0.073 * z;
  // The fixed overscan keeps the frame border outside the visible frustum.
  return { x, y, zoom: mz * 0.216 * amp, roll, crop: 1 + motion + swing + extra, depth: z };
}

export function pointGrid(settings, aspect) {
  const n = Math.round(175 + settings.amount * 7.45);
  return aspect >= 1
    ? [n, Math.max(2, Math.round(n / aspect))]
    : [Math.max(2, Math.round(n * aspect)), n];
}
// For the opening scene only, the viewer may include a separately
// reconstructed plate. The mask test is identical in the PLY exporter,
// inspector and GPU shader (integer sample at the unjittered cell centre).
export function pointLayers(scene, settings) {
  const m = scene.mesh;
  if (settings.complete && m.plate) {
    return [
      { depth: m.geometry, continuous: m.plate.continuous, rgb: m.plate.color },
      { depth: m.subject, rgb: m.rgb, mask: m.plate.mask },
    ];
  }
  return [{ depth: m.depth, continuous: m.continuous, rgb: m.rgb }];
}
export function pointCount(scene, settings) {
  const [nx, ny] = pointGrid(settings, scene.width / scene.height);
  const { plate, w, h } = scene.mesh;
  let n = nx * ny;
  if (plate && settings.complete) {
    for (let j = 0; j < ny; j++) {
      const row = Math.floor(((j + 0.5) / ny) * h) * w;
      for (let i = 0; i < nx; i++) if (plate.mask[row + Math.floor(((i + 0.5) / nx) * w)] >= 128) n++;
    }
  }
  return n;
}
export function cloudPose(c, phase) {
  return [
    c.yaw + 0.315 * Math.sin(phase * 2 * Math.PI),
    c.pitch + 0.07 * Math.sin(phase * 4 * Math.PI),
  ];
}
export function cloudPoint(u, v, depth, ratio, volume) {
  const scale = 1 / Math.max(1, ratio);
  const q = 0.82 + Math.pow(depth, 0.64) * volume * 0.012;
  const z = 1 / q;
  return [(u - 0.5) * z * ratio * scale, (0.5 - v) * z * scale, 1 - z];
}
export function makeLut(paletteName) {
  const stops = (palettes.find((p) => p[0] === paletteName) || palettes[0])[2];
  const rgb = stops.map((hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)));
  const result = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const v = (i / 255) * (stops.length - 1);
    const k = Math.min(Math.floor(v), rgb.length - 2),
      f = v - k;
    for (let c = 0; c < 3; c++) result[i * 4 + c] = Math.round(rgb[k][c] * (1 - f) + rgb[k + 1][c] * f);
    result[i * 4 + 3] = 255;
  }
  return result;
}
export function feedSize(w, h) {
  const scale = 518 / Math.max(w, h);
  return [w, h].map((v) => Math.max(28, 14 * Math.round((v * scale) / 14)));
}
export function normalDepth(values) {
  const sorted = values.slice().sort();
  const near = sorted[Math.floor(sorted.length * 0.997)];
  const far = sorted[Math.floor(sorted.length * 0.003)];
  const output = new Uint8ClampedArray(values.length);
  if (!Number.isFinite(far + near)) throw Error('模型返回了无效的深度值');
  if (near <= far) return output.fill(127);
  for (let i = 0; i < values.length; i++) output[i] = clamp((values[i] - far) / (near - far)) * 255;
  return output;
}
export function gridSize(width, height, low = false) {
  const n = low ? 256 : 512;
  const ratio = width / height;
  return ratio > 1.42 ? [n * 2 + 1, n + 1] : ratio < 0.704 ? [n + 1, n * 2 + 1] : [n + 1, n + 1];
}

// Hard depth jumps are excluded from the textured surface so a nearby
// silhouette never extrudes into a long, stretched triangle. A second,
// concealed layer fills the resulting gaps when the camera moves.
export function triangulate(disparity, w, h, splitSeams = true) {
  // Right-triangulated irregular network. Neighbouring triangles share a
  // midpoint error, so splitting one side cannot create a T-junction.
  const errors = new Float32Array(w * h);
  const root = Math.min(w, h) - 1;
  function measure(ax, ay, bx, by, cx, cy) {
    if (Math.abs(ax - cx) + Math.abs(ay - cy) <= 1) return 0;
    const mx = (ax + bx) >> 1,
      my = (ay + by) >> 1,
      mid = my * w + mx;
    const e = Math.abs((disparity[ay * w + ax] + disparity[by * w + bx]) * 0.5 - disparity[mid]);
    const l = measure(cx, cy, ax, ay, mx, my);
    const r = measure(bx, by, cx, cy, mx, my);
    return (errors[mid] = Math.max(e, l, r, errors[mid]));
  }
  let n = 0;
  let ids = new Uint32Array(Math.floor(w * h * 0.55) + 3);
  function split(ax, ay, bx, by, cx, cy) {
    const mx = (ax + bx) >> 1,
      my = (ay + by) >> 1;
    const s = Math.abs(ax - cx) + Math.abs(ay - cy);
    if (s > 1 && (s > 32 || errors[my * w + mx] > 0.0085)) {
      split(cx, cy, ax, ay, mx, my);
      split(bx, by, cx, cy, mx, my);
      return;
    }
    const a = ay * w + ax,
      b = by * w + bx,
      c = cy * w + cx;
    const lo = Math.min(disparity[a], disparity[b], disparity[c]);
    const hi = Math.max(disparity[a], disparity[b], disparity[c]);
    if (splitSeams && hi - lo > 0.062 && s <= 2) return;
    if (n + 3 > ids.length) {
      const next = new Uint32Array(ids.length * 2);
      next.set(ids);
      ids = next;
    }
    ids[n++] = a;
    ids[n++] = b;
    ids[n++] = c;
  }
  function visit(fn) {
    for (let y = 0; y < h - 1; y += root)
      for (let x = 0; x < w - 1; x += root) {
        fn(x, y, x + root, y + root, x + root, y);
        fn(x + root, y + root, x, y, x, y + root);
      }
  }
  visit(measure);
  visit(split);
  return ids.slice(0, n);
}

// Detect the far side of a silhouette. Spread its coordinates with a
// two-pass nearest-seed transform. Only near pixels are extended; far
// pixels retain the measured RGB and depth. This is a local approximation
// to unseen texture, not newly recovered evidence from the scene.
export function hiddenLayer(rgba, depth, disparity, w, h) {
  const count = w * h;
  const seed = new Int32Array(count).fill(-1);
  const dist = new Float32Array(count).fill(1e7);
  const radius = Math.max(3, Math.round(Math.min(w, h) * 0.009));
  const steps = [1, -1, w, -w];
  for (let y = radius; y < h - radius; y++) {
    for (let x = radius; x < w - radius; x++) {
      const i = y * w + x,
        d = disparity[i];
      for (const dir of steps) {
        if (
          disparity[i + dir * radius] - d > 0.085 &&
          Math.abs(d - disparity[i - dir * radius]) < 0.028
        ) {
          seed[i] = i;
          dist[i] = 0;
          break;
        }
      }
    }
  }
  function take(i, j, delta) {
    const alt = dist[j] + delta;
    if (alt < dist[i]) {
      dist[i] = alt;
      seed[i] = seed[j];
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    const dx = pass ? -1 : 1,
      dy = dx * w;
    for (let y = pass ? h - 1 : 0; y >= 0 && y < h; y += dx) {
      for (let x = pass ? w - 1 : 0; x >= 0 && x < w; x += dx) {
        const i = y * w + x;
        if (x !== (pass ? w - 1 : 0)) take(i, i - dx, 1);
        if (y !== (pass ? h - 1 : 0)) {
          take(i, i - dy, 1);
          if (x > 0) take(i, i - dy - 1, 1.4142);
          if (x < w - 1) take(i, i - dy + 1, 1.4142);
        }
      }
    }
  }
  const rgba2 = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const k = seed[i];
    let from = i;
    if (
      k >= 0 &&
      disparity[i] > disparity[k] + 0.016 &&
      dist[i] < 5 + Math.max(w, h) * 0.17 * (disparity[i] - disparity[k])
    ) {
      const x = i % w,
        y = (i / w) | 0,
        sx = k % w,
        sy = (k / w) | 0;
      const weight = 0.48 + Math.min(0.65, 2.8 / (dist[i] + 0.01));
      const px = clamp(Math.round(sx + (sx - x) * weight), 0, w - 1);
      const py = clamp(Math.round(sy + (sy - y) * weight), 0, h - 1);
      const other = py * w + px;
      from = disparity[other] < disparity[k] + 0.04 ? other : k;
    }
    const b = i * 4,
      a = from * 4;
    rgba2[b] = rgba[a];
    rgba2[b + 1] = rgba[a + 1];
    rgba2[b + 2] = rgba[a + 2];
    rgba2[b + 3] = depth[from];
  }
  return rgba2;
}
// Joint depth / RGB refinement near discontinuities. Mixed depth at an
// edge creates a "curtain" between objects. Estimate which surface the
// local colour belongs to and pin only ambiguous pixels to that surface.
function refineDepth(rgb, depth, w, h) {
  const out = depth.slice();
  const r = Math.max(3, Math.round(Math.min(w, h) / 100));
  const taps = [1, -1, w, -w, w - 1, 1 - w, w + 1, -w - 1];
  const diff = (a, b, img = rgb) =>
    Math.abs(rgb[4 * a] - img[4 * b]) +
    Math.abs(rgb[4 * a + 1] - img[4 * b + 1]) +
    Math.abs(rgb[4 * a + 2] - img[4 * b + 2]);
  for (let y = r; y < h - r; y++)
    for (let x = r; x < w - r; x++) {
      const k = y * w + x,
        d = depth[k];
      let lo = d,
        hi = d;
      for (const step of taps) {
        const z = depth[k + step * r];
        if (z > hi) hi = z;
        if (z < lo) lo = z;
      }
      if (hi - lo < 32) continue;
      const near = (d - lo) / (hi - lo);
      let farScore = 1e4,
        nearScore = 1e4;
      let z0 = lo,
        z1 = hi;
      for (const step of taps)
        for (let i = 2; i <= r; i++) {
          const j = k + step * i,
            z = depth[j],
            f = (z - lo) / (hi - lo);
          const cost = diff(k, j) + i * 1.6;
          if (f < 0.16 && cost < farScore) {
            farScore = cost;
            z0 = z;
          }
          if (f > 0.84 && cost < nearScore) {
            nearScore = cost;
            z1 = z;
          }
        }
      let weight = nearScore - farScore + (0.5 - near) * 125;
      const picked = weight < 0 ? z1 : z0;
      out[k] = Math.round(Math.abs(d - picked) < 9 ? (d + picked) * 0.5 : picked);
    }
  return out;
}

// A closed, smoothly extrapolated subject surface. The probability mask
// is applied at full colour resolution in the shader, never as grid cells.
function subjectSurface(depth, mask, w, h) {
  let prev = new Float32Array(w * h),
    next = new Float32Array(w * h);
  const confident = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (mask[i] > 202 && depth[i] > 148) {
      confident[i] = 1;
      prev[i] = depth[i];
    } else prev[i] = 205;
  }
  for (let iteration = 0; iteration < 28; iteration++) {
    for (let i = 0; i < w * h; i++) {
      const t = i >= w ? i - w : i,
        b = i + w < w * h ? i + w : i;
      const avg =
        (prev[t] + prev[b] + prev[i % w > 0 ? i - 1 : i] + prev[i % w < w - 1 ? i + 1 : i]) * 0.25;
      next[i] = confident[i] ? depth[i] * 0.33 + avg * 0.67 : avg;
    }
    [next, prev] = [prev, next];
  }
  return Uint8Array.from(prev, Math.round);
}

// Quantized far depths can turn a flat sky into several disjoint sheets
// when viewed sideways. A symmetric domain filter redistributes tiny steps
// inside each surface, keeping depth discontinuities and raw PNGs intact.
export function smoothCloud(depth, w, h) {
  const y = Float32Array.from(depth, (d) => d / 255);
  function line(start, stride, n) {
    let prev = y[start];
    for (let k = 1, i = start + stride; k < n; k++, i += stride) {
      const v = y[i],
        delta = Math.abs(prev - v);
      const range = Math.max(0, 1 - delta * 22);
      const mix = (0.956 - 0.38 * Math.min(1, v * 4)) * range;
      prev = y[i] = v + mix * (prev - v);
    }
  }
  for (let k = 0; k < 2; k++) {
    for (let j = 0; j < h; j++) {
      line(j * w, 1, w);
      line(j * w + w - 1, -1, w);
    }
    for (let i = 0; i < w; i++) {
      line(i, w, h);
      line(i + w * (h - 1), -w, h);
    }
  }
  return y;
}

export function prepareMesh(rgb, depth, w, h, plate = null) {
  const n = w * h;
  const disp = new Float32Array(n);
  const count = new Uint32Array(64);
  const geometry = plate ? plate.depth : refineDepth(rgb, depth, w, h);
  for (let i = 0; i < n; i++) {
    disp[i] = (geometry[i] / 255) ** 0.64;
    count[depth[i] >> 2]++;
  }
  const back = hiddenLayer(plate?.color || rgb, geometry, disp, w, h);
  let indices = triangulate(disp, w, h);
  const baseCount = indices.length;
  let subject = null;
  if (plate) {
    subject = subjectSurface(depth, plate.mask, w, h);
    for (let i = 0; i < n; i++) disp[i] = (subject[i] / 255) ** 0.64;
    const top = triangulate(disp, w, h, false);
    const all = new Uint32Array(baseCount + top.length);
    all.set(indices);
    all.set(top, baseCount);
    indices = all;
  }
  return {
    w,
    h,
    indices,
    back,
    hist: count,
    depth,
    geometry,
    rgb,
    subject,
    baseCount,
    continuous: smoothCloud(depth, w, h),
    plate: plate
      ? { mask: plate.mask, color: plate.color, continuous: smoothCloud(geometry, w, h) }
      : null,
  };
}
