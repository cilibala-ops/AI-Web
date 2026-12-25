import { gates, isWarm, type Scene } from './wormholeScene';

// Precompute the deterministic 256x256 value-noise lattice (seed 217) once per worker
// and capture the exact post-lattice LCG seed so both preview and full-res passes share it
// with 100% byte-for-byte identical output.
const { STATIC_GRID, POST_GRID_SEED } = (() => {
  let seed = 217;
  const grid = new Float32Array(65536);
  for (let idx = 0; idx < 65536; idx++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    grid[idx] = seed / 4294967296;
  }
  return { STATIC_GRID: grid, POST_GRID_SEED: seed };
})();

const GATE_COUNT = gates.length;
const GATE_WARM = Uint8Array.from({ length: GATE_COUNT }, (_, m) => (isWarm(m) ? 1 : 0));

const { sin, cos, atan2, log, exp, sqrt, floor } = Math;

function fb(x: number, y: number): number {
  const grid = STATIC_GRID;
  let acc = 0;
  let amp = 0.52;
  for (let m = 0; m < 6; m++) {
    const ax = floor(x);
    const by = floor(y);
    const row0 = (by & 255) << 8;
    const row1 = ((by + 1) & 255) << 8;
    const col0 = ax & 255;
    const col1 = (ax + 1) & 255;
    let fx = x - ax;
    let fy = y - by;
    fx *= fx * (3 - 2 * fx);
    fy *= fy * (3 - 2 * fy);
    const nVal =
      (1 - fy) * ((1 - fx) * grid[row0 + col0] + fx * grid[row0 + col1]) +
      fy * ((1 - fx) * grid[row1 + col0] + fx * grid[row1 + col1]);
    acc += amp * nVal;
    const q = 1.64 * x + 1.22 * y;
    y = 1.64 * y - 1.22 * x + 18;
    x = q + 59;
    amp *= 0.514;
  }
  return acc - 0.5;
}

// Inverse of the light projection. Sample six octaves of noise in
// log-polar coordinates so the dust follows the spiral into the throat.
export function computeWormholeFieldPixels(
  scene: Scene,
  scale: number
): {
  width: number;
  height: number;
  data: Uint8ClampedArray;
} {
  const w = Math.max(1, Math.round(scene.width * scale));
  const h = Math.max(1, Math.round(scene.height * scale));
  const p = new Uint8ClampedArray(w * h * 4);
  const X = (scene.cx * w) / scene.width;
  const Y = (scene.cy * h) / scene.height;
  const U = (scene.unit * w) / scene.width;
  let seed = POST_GRID_SEED;

  let i = 0;
  for (let j = 0; j < h; j++) {
    const dy = (j - Y) / U;
    for (let k = 0; k < w; k++) {
      const dx = (k - X) / U;
      let x = 0.955 * dx - 0.297 * dy;
      let y = (0.297 * dx + 0.955 * dy) * 1.34;
      let r = sqrt(x * x + y * y) + 0.0001;
      x += 0.19 * (r - 0.26);
      y -= 0.054 * sin(r * 4 - 1.04);
      r = sqrt(x * x + y * y) + 0.0001;
      const a = atan2(y, x);
      const t = log(r);
      const b = a - 1.72 * t;
      const u = cos(b) * 2.45 + r * 0.74;
      const v = sin(b) * 2.45;
      const f = fb(u, v);
      const n = fb(u * 2.4 + f * 3, v * 2.4 + f * 3);
      const d = fb(u * 6 + 3 * n, v * 6 + f * 4);
      const warp = fb(x * 3 + f * 0.84, y * 3 + n * 0.84);
      const smoke = fb(7 * x + warp * 3.5 + f * 2, 7 * y + warp * 2.8 + n);
      const mist = fb(12 * x + warp * 5 + smoke * 2, 12 * y + warp * 6 + smoke * 2);
      const fogArg = (r - 0.72) / 0.66;
      const fog = 1 / (1 + fogArg * fogArg);
      const depthRaw = (r - 0.202) * 10;
      const depth = depthRaw < 0 ? 0 : depthRaw > 1 ? 1 : depthRaw;
      const cloudBase =
        0.5 + f * 0.84 + n * 0.63 + d * 0.52 + warp * 0.78 + smoke * 1.06 + mist * 0.55;
      const cloud = cloudBase * cloudBase;
      const cosA = cos(a);
      const sinA = sin(a);
      const dust = fb(r * 52 + f * 2 + n * 0.6, cosA * 1.7 + sinA * 2.9 + r * 6);
      const streak = fb(100 * r + f * 2, 4 * sinA + cosA * 3 + r * 8);
      const base = (0.17 + cloud * (1 + dust * 0.93) + dust * 0.46 + streak * 0.43) * fog * depth;
      const hue = 0.5 + 0.5 * sin(3 * b + f * 5);

      // Alternate gold and ice-blue light along the concentric gates.
      let cold = 0;
      let warm = 0;
      let white = 0;
      const gateMod = 1 + d * 1.06 + dust * 0.38 + smoke * 0.78;
      const threeA = 3 * a;
      for (let m = 0; m < GATE_COUNT; m++) {
        const z = r / gates[m] - 1;
        const intensity = (0.585 + 0.432 * cos(threeA + m * 2.4)) * gateMod;
        const z10 = z * 10;
        const z43 = z * 43;
        const z172 = z * 172;
        const zOff = (z + 0.021) * 241;
        const light =
          intensity *
          ((1 / (1 + z10 * z10)) * 0.4 +
            (1 / (1 + z43 * z43)) * 0.74 +
            (1 / (1 + z172 * z172)) * 1.42 +
            0.32 * (1 / (1 + zOff * zOff)));
        if (GATE_WARM[m]) {
          warm += light * 1.21;
          const z220 = z * 220;
          white += 0.45 * (1 / (1 + z220 * z220)) * intensity;
        } else {
          cold += light * 0.45;
        }
      }

      // Fine plasma filaments follow the logarithmic spiral.
      const twoA = 2 * a;
      const phase =
        a -
        1.95 * t +
        0.15 * sin(5 * r + twoA) +
        0.15 * f +
        0.054 * n +
        0.03 * d +
        0.044 * smoke +
        0.06 * warp +
        0.018 * mist;
      const dist = sin(1.5 * phase);
      const pulse = 0.76 + 0.57 * sin(3.1 * r + twoA);
      const plasma = pulse * fog * depth * (1.06 + smoke * 0.85 + mist * 0.65);
      const d3 = dist * 3;
      const d13 = dist * 13;
      const d55 = dist * 55;
      const pHi = sin(1.5 * (phase + 0.078 + n * 0.145)) * 100;
      const pLo = sin(1.5 * (phase - 0.156 + 0.065 * warp)) * 85;
      const d102 = dist * 102;
      cold +=
        plasma *
        ((1 / (1 + d3 * d3)) * 0.66 +
          (1 / (1 + d13 * d13)) * 1.14 +
          (1 / (1 + d55 * d55)) * 1.88 +
          (1 / (1 + pHi * pHi)) * 0.86 +
          (1 / (1 + pLo * pLo)) * 0.46);
      white += plasma * (1 / (1 + d102 * d102)) * 2.1;
      const filArg = (r - 1.39) / 0.8;
      const fil = (1 / (1 + filArg * filArg)) * (0.5 + 0.44 * sin(a * 4 - r));
      const f1 = 80 * sin(2 * phase + 0.88 + f * 0.5);
      const f2 = 160 * sin(phase * 2 - 0.35 + f * 0.16);
      cold += fil * (0.18 * (1 / (1 + f1 * f1)) + 0.4 * (1 / (1 + f2 * f2))) * depth;

      // Leave the left side dark behind the desktop hero copy.
      let left = 1;
      if (!scene.mobile) {
        const lRaw = dx + 1.445;
        left = lRaw < 0 ? 0 : lRaw > 1 ? 1 : lRaw;
      }
      left = left * left * (3 - 2 * left);
      const fadeArg = (r - 0.75) / 1.2;
      let fade = (0.114 + 0.886 * left) * (0.5 + 0.5 * (1 / (1 + fadeArg * fadeArg)));
      if (scene.mobile) fade *= 0.92;
      const spillSmoke = 0.63 + warp + smoke * 0.5;
      const spill =
        (0.38 + 0.62 * depth) * (0.65 + sin(1.8 * y - x) * 0.43) * (spillSmoke * spillSmoke);
      const red = 0.1 * spill + (0.135 + 0.32 * hue) * base + 0.15 * cold + warm + white;
      const green =
        0.2 * spill + (0.23 + 0.13 * (1 - hue)) * base + 0.72 * cold + 0.47 * warm + white;
      const blue = 0.58 * spill + (0.88 + 0.3 * hue) * base + 1.7 * cold + 0.195 * warm + white;

      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const s = seed / 4294967296;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const s2 = seed / 4294967296;
      const grain = (s > 0.996 ? (s - 0.996) * 210 : 0) * 148 + (s2 - 0.5) * 5;
      p[i++] = 4 + grain + 251 * (1 - exp(-red * fade));
      p[i++] = 8 + grain + 247 * (1 - exp(-green * fade));
      p[i++] = 23 + grain + 232 * (1 - exp(-blue * fade));
      p[i++] = 255;
    }
  }

  return { width: w, height: h, data: p };
}

function render(scene: Scene, scale: number) {
  const { width, height, data } = computeWormholeFieldPixels(scene, scale);
  const image = new ImageData(
    new Uint8ClampedArray(data.buffer) as Uint8ClampedArray<ArrayBuffer>,
    width,
    height
  );
  self.postMessage(image, {
    transfer: [image.data.buffer],
  });
}

// Show a small preview first, then replace it with a higher resolution texture.
// This worker only exists while the viewport's static texture is being painted.
if (typeof self !== 'undefined' && typeof ImageData !== 'undefined') {
  self.onmessage = ({ data }: MessageEvent<Scene>) => {
    const pixels = data.width * data.height;
    const full = Math.min(data.ratio, Math.sqrt(1_940_000 / pixels));
    const low = Math.sqrt(342_000 / pixels);
    if (full > low * 1.09) render(data, low);
    render(data, full);
    self.close();
  };
}
