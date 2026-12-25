// Generative point -> filament -> surface emergence for the wormhole nebula.
// Precomputes a per-pixel birth timeline driven by radial distance from the
// wormhole throat, pixel luminance (bright stars & plasma veins ignite first),
// spiral phase, and two-octave organic noise so the nebula materializes
// organically from scattered starlight points into glowing rings and full cloud.

export const REVEAL_DURATION_MS = 3000;
const PIXEL_WINDOW = 0.24;
const INV_PIXEL_WINDOW = 1 / PIXEL_WINDOW;
const NOISE_SIZE = 64;
const NOISE_MASK = NOISE_SIZE - 1;

const NOISE_GRID = (() => {
  let seed = 409;
  const grid = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  for (let i = 0; i < grid.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    grid[i] = seed / 4294967296;
  }
  return grid;
})();

function sampleNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = xi & NOISE_MASK;
  const x1 = (xi + 1) & NOISE_MASK;
  const y0 = (yi & NOISE_MASK) * NOISE_SIZE;
  const y1 = ((yi + 1) & NOISE_MASK) * NOISE_SIZE;
  const top = NOISE_GRID[y0 + x0] + (NOISE_GRID[y0 + x1] - NOISE_GRID[y0 + x0]) * sx;
  const bot = NOISE_GRID[y1 + x0] + (NOISE_GRID[y1 + x1] - NOISE_GRID[y1 + x0]) * sx;
  return top + (bot - top) * sy;
}

export interface NebulaRevealController {
  readonly width: number;
  readonly height: number;
  readonly output: Uint8ClampedArray;
  renderFrame: (normalizedTime: number) => void;
}

export function createNebulaReveal(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number
): NebulaRevealController {
  const count = width * height;
  const birth = new Float32Array(count);
  const glow = new Float32Array(count);
  const output = new Uint8ClampedArray(count * 4);
  const maxR = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy)) || 1;
  const invMaxR = 1 / maxR;

  let k = 0;
  for (let y = 0; y < height; y++) {
    const dy = y - cy;
    const nyCoarse = y * 0.032;
    const nyFine = y * 0.115;
    for (let x = 0; x < width; x++, k++) {
      const p = k << 2;
      const r = src[p];
      const g = src[p + 1];
      const b = src[p + 2];

      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const peak = (r > g ? (r > b ? r : b) : (g > b ? g : b)) / 255;

      const dx = x - cx;
      const dist = Math.hypot(dx, dy) * invMaxR;
      const angle = Math.atan2(dy, dx);
      const spiral = 0.5 + 0.5 * Math.sin(3 * angle - 4.2 * Math.log(dist + 0.045));

      const nCoarse = sampleNoise(x * 0.032, nyCoarse);
      const nFine = sampleNoise(x * 0.115, nyFine);
      const organic = nCoarse * 0.65 + nFine * 0.35;

      // 1) Core & brightest starlight points ignite first
      // 2) Glowing cyan/gold filaments & spiral arcs connect next
      // 3) Swirling nebula clouds & outer dark dust fill in last
      const radial = Math.pow(dist, 0.78) * 0.36;
      const lumOrder = Math.pow(1 - Math.min(1, lum * 1.18), 1.48) * 0.31;
      const cloudOrder = organic * 0.15 + spiral * 0.06;
      const starBoost = peak > 0.62 ? (peak - 0.62) * 0.46 : 0;
      const seedBoost = nFine > 0.74 && peak > 0.18 ? (nFine - 0.74) * 0.48 : 0;

      let t0 = radial + lumOrder + cloudOrder - starBoost - seedBoost;
      if (t0 < 0) t0 = 0;
      else if (t0 > 1 - PIXEL_WINDOW) t0 = 1 - PIXEL_WINDOW;
      birth[k] = t0;
      // Gentle crystallization gleam as points and veins materialize.
      glow[k] = 0.3 + peak * 1.25;
    }
  }

  function renderFrame(normalizedTime: number) {
    const clamped = normalizedTime <= 0 ? 0 : normalizedTime >= 1 ? 1 : normalizedTime;
    // Smoothstep pacing: unhurried opening so points appear first, then smooth sweep to full surface.
    const t = clamped * clamped * (3 - 2 * clamped);

    for (let i = 0; i < count; i++) {
      const p = i << 2;
      const d = t - birth[i];
      if (d <= 0) {
        output[p + 3] = 0;
        continue;
      }
      if (d >= PIXEL_WINDOW) {
        output[p] = src[p];
        output[p + 1] = src[p + 1];
        output[p + 2] = src[p + 2];
        output[p + 3] = 255;
        continue;
      }
      const u = d * INV_PIXEL_WINDOW;
      const s = u * u * (3 - 2 * u);
      const shimmer = 1 + u * (1 - u) * glow[i];
      const r = src[p] * shimmer;
      const g = src[p + 1] * shimmer;
      const b = src[p + 2] * shimmer;
      output[p] = r > 255 ? 255 : r;
      output[p + 1] = g > 255 ? 255 : g;
      output[p + 2] = b > 255 ? 255 : b;
      output[p + 3] = (s * 255 + 0.5) | 0;
    }
  }

  return { width, height, output, renderFrame };
}
