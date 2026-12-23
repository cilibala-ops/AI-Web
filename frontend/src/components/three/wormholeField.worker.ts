import { gates, isWarm, pseudo, type Scene } from './wormholeScene';

// Inverse of the light projection. Sample six octaves of noise in
// log-polar coordinates so the dust follows the spiral into the throat.
function render(scene: Scene, scale: number) {
  const w = Math.max(1, Math.round(scene.width * scale));
  const h = Math.max(1, Math.round(scene.height * scale));
  const image = new ImageData(w, h);
  const p = image.data;
  const X = scene.cx * w / scene.width,
    Y = scene.cy * h / scene.height,
    U = scene.unit * w / scene.width;
  const rnd = pseudo(217);
  const grid = Float32Array.from({ length: 65536 }, rnd);
  const { sin, cos, atan2, log, exp, sqrt, floor } = Math;

  function noise(x: number, y: number) {
    const a = floor(x),
      b = floor(y),
      i = (b & 255) << 8,
      j = (b + 1 & 255) << 8,
      k = a & 255,
      l = a + 1 & 255;
    x -= a;
    y -= b;
    x *= x * (3 - 2 * x);
    y *= y * (3 - 2 * y);
    return (1 - y) * ((1 - x) * grid[i + k] + x * grid[i + l]) + y * ((1 - x) * grid[j + k] + x * grid[j + l]);
  }

  function fb(x: number, y: number) {
    let a = 0,
      b = 0.52;
    for (let m = 0; m < 6; m++) {
      a += b * noise(x, y);
      const q = 1.64 * x + 1.22 * y;
      y = 1.64 * y - 1.22 * x + 18;
      x = q + 59;
      b *= 0.514;
    }
    return a - 0.5;
  }

  const G = (x: number) => 1 / (1 + x * x),
    sat = (x: number) => Math.min(1, Math.max(0, x));
  let i = 0;
  for (let j = 0; j < h; j++) {
    for (let k = 0; k < w; k++) {
      const dx = (k - X) / U,
        dy = (j - Y) / U;
      let x = 0.955 * dx - 0.297 * dy,
        y = (0.297 * dx + 0.955 * dy) * 1.34;
      let r = sqrt(x * x + y * y) + 0.0001;
      x += 0.19 * (r - 0.26);
      y -= 0.054 * sin(r * 4 - 1.04);
      r = sqrt(x * x + y * y) + 0.0001;
      const a = atan2(y, x),
        t = log(r),
        b = a - 1.72 * t;
      const u = cos(b) * 2.45 + r * 0.74,
        v = sin(b) * 2.45;
      const f = fb(u, v),
        n = fb(u * 2.4 + f * 3, v * 2.4 + f * 3),
        d = fb(u * 6 + 3 * n, v * 6 + f * 4);
      const warp = fb(x * 3 + f * 0.84, y * 3 + n * 0.84),
        smoke = fb(7 * x + warp * 3.5 + f * 2, 7 * y + warp * 2.8 + n);
      const mist = fb(12 * x + warp * 5 + smoke * 2, 12 * y + warp * 6 + smoke * 2);
      const fog = G((r - 0.72) / 0.66),
        depth = sat((r - 0.202) * 10);
      const cloud = (0.5 + f * 0.84 + n * 0.63 + d * 0.52 + warp * 0.78 + smoke * 1.06 + mist * 0.55) ** 2;
      const dust = fb(r * 52 + f * 2 + n * 0.6, cos(a) * 1.7 + sin(a) * 2.9 + r * 6);
      const streak = fb(100 * r + f * 2, 4 * sin(a) + cos(a) * 3 + r * 8);
      const base = (0.17 + cloud * (1 + dust * 0.93) + dust * 0.46 + streak * 0.43) * fog * depth;
      const hue = 0.5 + 0.5 * sin(3 * b + f * 5);

      // Alternate gold and ice-blue light along the concentric gates.
      let cold = 0,
        warm = 0,
        white = 0;
      for (let m = 0; m < gates.length; m++) {
        const z = r / gates[m] - 1;
        const intensity = (0.585 + 0.432 * cos(3 * a + m * 2.4)) * (1 + d * 1.06 + dust * 0.38 + smoke * 0.78);
        const light = intensity * (G(z * 10) * 0.4 + G(z * 43) * 0.74 + G(z * 172) * 1.42 + 0.32 * G((z + 0.021) * 241));
        if (isWarm(m)) {
          warm += light * 1.21;
          white += 0.45 * G(z * 220) * intensity;
        } else cold += light * 0.45;
      }

      // Fine plasma filaments follow the logarithmic spiral.
      const phase = a - 1.95 * t + 0.15 * sin(5 * r + 2 * a) + 0.15 * f + 0.054 * n + 0.03 * d + 0.044 * smoke + 0.06 * warp + 0.018 * mist;
      const dist = sin(1.5 * phase),
        pulse = 0.76 + 0.57 * sin(3.1 * r + 2 * a);
      const plasma = pulse * fog * depth * (1.06 + smoke * 0.85 + mist * 0.65);
      cold += plasma * (G(dist * 3) * 0.66 + G(dist * 13) * 1.14 + G(dist * 55) * 1.88 + G(sin(1.5 * (phase + 0.078 + n * 0.145)) * 100) * 0.86 + G(sin(1.5 * (phase - 0.156 + 0.065 * warp)) * 85) * 0.46);
      white += plasma * G(dist * 102) * 2.1;
      const fil = G((r - 1.39) / 0.8) * (0.5 + 0.44 * sin(a * 4 - r));
      cold += fil * (0.18 * G(80 * sin(2 * phase + 0.88 + f * 0.5)) + 0.4 * G(160 * sin(phase * 2 - 0.35 + f * 0.16))) * depth;

      // Leave the left side dark behind the desktop hero copy.
      let left = scene.mobile ? 1 : sat((k - X) / U + 1.445);
      left = left * left * (3 - 2 * left);
      let fade = (0.114 + 0.886 * left) * (0.5 + 0.5 * G((r - 0.75) / 1.2));
      if (scene.mobile) fade *= 0.92;
      const spill = (0.38 + 0.62 * depth) * (0.65 + sin(1.8 * y - x) * 0.43) * (0.63 + warp + smoke * 0.5) ** 2;
      const red = 0.1 * spill + (0.135 + 0.32 * hue) * base + 0.15 * cold + warm + white;
      const green = 0.2 * spill + (0.23 + 0.13 * (1 - hue)) * base + 0.72 * cold + 0.47 * warm + white;
      const blue = 0.58 * spill + (0.88 + 0.3 * hue) * base + 1.7 * cold + 0.195 * warm + white;
      const s = rnd(),
        grain = (s > 0.996 ? (s - 0.996) * 210 : 0) * 148 + (rnd() - 0.5) * 5;
      p[i++] = 4 + grain + 251 * (1 - exp(-red * fade));
      p[i++] = 8 + grain + 247 * (1 - exp(-green * fade));
      p[i++] = 23 + grain + 232 * (1 - exp(-blue * fade));
      p[i++] = 255;
    }
  }
  self.postMessage(image, {
    transfer: [image.data.buffer]
  });
}

// Show a small preview first, then replace it with a higher resolution texture.
// This worker only exists while the viewport's static texture is being painted.
self.onmessage = ({ data }: MessageEvent<Scene>) => {
  const pixels = data.width * data.height;
  const full = Math.min(data.ratio, Math.sqrt(1_940_000 / pixels));
  const low = Math.sqrt(342_000 / pixels);
  if (full > low * 1.09) render(data, low);
  render(data, full);
  self.close();
};
