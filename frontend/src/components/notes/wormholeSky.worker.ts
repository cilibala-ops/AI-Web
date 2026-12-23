interface SkySize {
  width: number;
  height: number;
  ratio: number;
}

function sequence(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const random = sequence(9128);
const lattice = Float32Array.from({ length: 256 * 256 }, () => random() * 2 - 1);
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const bell = (x: number) => Math.exp(-x * x);

function noise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const left = ix & 255, right = (ix + 1) & 255;
  const top = (iy & 255) << 8, bottom = ((iy + 1) & 255) << 8;
  x -= ix;
  y -= iy;
  x *= x * (3 - 2 * x);
  y *= y * (3 - 2 * y);
  return (1 - y) * ((1 - x) * lattice[top + left] + x * lattice[top + right])
    + y * ((1 - x) * lattice[bottom + left] + x * lattice[bottom + right]);
}

// Rotate between octaves so the lattice disappears even in the stretched dust.
function fbm(x: number, y: number, octaves = 6) {
  let sum = 0, amplitude = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * noise(x, y);
    const nextX = 1.61 * x - 1.27 * y + 37;
    y = 1.27 * x + 1.61 * y + 81;
    x = nextX;
    amplitude *= 0.56;
  }
  return sum;
}

function exposeClouds(image: ImageData) {
  const { width, height, data } = image;
  const aspect = width / height;
  const slope = 0.84 / aspect;
  const tilt = 1 / Math.hypot(1, slope);
  const density = new Uint8ClampedArray(width * height);
  const grain = sequence(391);
  for (let y = 0, i = 0; y < height; y++) {
    const v = (y + 0.5) / height - 0.5;
    for (let x = 0; x < width; x++, i++) {
      const u = (x + 0.5) / width - 0.5;
      // Galactic longitude and latitude in units of the frame height.
      const s = (u * aspect - v * slope) * tilt;
      const t = (v + u * 0.84) * tilt + 0.026 * Math.sin(s * 5);
      const curl = fbm(3 * s + 18, 4 * t, 4);
      const drift = fbm(3 * s, 4 * t + 27, 4);
      const gas = fbm(5 * s + curl, 7 * t + drift * 1.5);
      const folds = fbm(11 * s + gas * 1.4, 17 * t + curl + drift);
      const filaments = fbm(29 * s + folds, 53 * t + gas * 2, 5);
      const grains = fbm(113 * s, 153 * t, 4);
      const turbulence = gas * 0.61 + folds * 0.44 + filaments * 0.26 + grains * 0.14;

      const latitude = t + 0.09 * drift + 0.055 * gas + 0.018 * folds;
      const haze = bell(latitude * 3.4);
      const disk = bell(latitude * 7.5);
      const bulge = bell((u + 0.19) * 6) + 0.75 * bell((u - 0.24) * 8);
      const structure = Math.max(0, 0.88 + turbulence * 1.65);
      const light = (0.34 * haze + disk * (0.53 + bulge * 0.7)) * structure ** 2;

      // Two broken sheets of absorbing dust in front of the luminous disk.
      const rift = t + 0.105 * curl + 0.068 * folds + 0.025 * filaments + 0.013 * grains;
      const spur = latitude - 0.09 + drift * 0.13 + filaments * 0.03;
      const dust = bell(rift * 19) * (2.6 + 2 * drift) + bell(spur * 34) * (1.3 - gas);
      const transmission = Math.exp(-dust * Math.max(0, 1 - 1.4 * turbulence + grains * 0.4));
      const stars = light * transmission;
      density[i] = 255 * stars;

      // Backlit edges and hot H-II regions break through in separate pockets.
      const rim = bell((Math.abs(rift) - 0.052) * 43);
      const thread = bell((Math.abs(rift) - 0.059) * 149);
      const ice = (0.13 * disk + rim + 0.55 * thread) * clamp(0.43 - curl + folds * 0.8)
        * (0.23 + structure ** 2) * transmission;
      const nurseries = bell((u + 0.216) * 19) + 0.94 * bell((u - 0.302) * 24);
      const amber = nurseries * bell((rift - 0.03) * 21)
        * Math.max(0, 0.81 + folds + filaments * 0.83 + grains * 0.45) ** 2;
      const violet = clamp(0.45 + curl * 1.5 - drift);
      const veil = (0.16 + haze * 0.55) * (0.6 + drift + gas * 0.35) ** 2;
      // Roll off the brightest gas behind the graph, keeping the rift dark.
      const framing = 1 - 0.42 * bell(u * 5) * bell(v * 3.5);
      const cloud = stars + veil;
      const speckle = (grain() - 0.5) * (3 + 13 * Math.min(1, stars));
      const red = (14 + 36 * violet) * cloud + 39 * ice + 306 * amber;
      const green = (23 + 6 * violet) * cloud + 167 * ice + 155 * amber;
      const blue = (88 + 15 * violet) * cloud + 175 * ice + 36 * amber;
      data[i * 4] = 3 + framing * red / (1 + red / 250) + speckle;
      data[i * 4 + 1] = 6 + framing * green / (1 + green / 192) + speckle;
      data[i * 4 + 2] = 17 + framing * blue / (1 + blue / 270) + speckle;
      data[i * 4 + 3] = 255;
    }
  }
  return density;
}

// Cool blue giants, frost white, solar and amber stars, in decreasing temperature.
const colors = [[0.43, 0.84, 1], [0.71, 0.87, 1], [0.94, 0.97, 1], [1, 0.9, 0.75], [1, 0.72, 0.36]];

function exposeStars(image: ImageData, density: Uint8ClampedArray, scale: number, area: number) {
  const { width, height, data } = image;
  const rng = sequence(2387);

  // Approximate a pixel's response by broadening the Gaussian point spread
  // by 1 / sqrt(12) pixels and compensating the peak to preserve flux.
  function star(x: number, y: number, radius: number, flux: number, color: number[], spikes = 0) {
    const sigma = Math.hypot(radius * scale, 0.29);
    const peak = flux * (radius * scale / sigma) ** 2;
    const halo = flux > 170;
    const reach = Math.ceil(Math.max(sigma * (halo ? 10 : 3), spikes * scale));
    for (let j = Math.max(0, Math.floor(y) - reach); j <= Math.min(height - 1, y + reach); j++) {
      const dy = j + 0.5 - y;
      for (let i = Math.max(0, Math.floor(x) - reach); i <= Math.min(width - 1, x + reach); i++) {
        const dx = i + 0.5 - x;
        const r2 = (dx * dx + dy * dy) / (sigma * sigma);
        let light = peak * Math.exp(-0.5 * r2);
        if (halo) light += peak * (0.12 * Math.exp(-0.09 * r2) + 0.027 * Math.exp(-0.012 * r2));
        if (spikes) {
          const axis = Math.min(Math.abs(dx + dy * 0.16), Math.abs(dy - dx * 0.16));
          light += 136 * bell(axis / (0.46 * scale + 0.25))
            * Math.max(0, 1 - Math.hypot(dx, dy) / (spikes * scale)) ** 2;
        }
        const index = (j * width + i) * 4;
        data[index] += light * color[0];
        data[index + 1] += light * color[1];
        data[index + 2] += light * color[2];
      }
    }
  }

  // Use CSS area and a fixed number of random draws per candidate so both
  // exposures share one star catalogue, even as the canvas changes size.
  for (let i = 0; i < area * 0.29; i++) {
    const x = rng() * width, y = rng() * height;
    const visibility = density[Math.floor(y) * width + Math.floor(x)] / 255;
    const magnitude = rng() ** 5;
    const tint = rng();
    const threshold = rng();
    const color = colors[tint < 0.12 ? 0 : tint < 0.49 ? 1 : tint < 0.81 ? 2 : tint < 0.94 ? 3 : 4];
    if (i < area * 0.013) {
      star(x, y, 0.31 + 0.33 * magnitude, 60 + 216 * magnitude ** 2, color);
    } else if (threshold < 0.06 + 0.92 * visibility) {
      star(x, y, 0.22 + 0.18 * magnitude, 34 + 93 * magnitude, color);
    }
  }

  // A young blue association and a much more distant compact cluster.
  const cluster = sequence(951);
  for (const [u, v, size] of [[0.74, 0.39, 12], [0.17, 0.52, 6]]) {
    for (let i = 0; i < 155; i++) {
      const angle = cluster() * 2 * Math.PI;
      const r = size * scale * Math.sqrt(-2 * Math.log(1 - cluster()));
      star(
        u * width + r * Math.cos(angle), v * height + r * Math.sin(angle) * 0.73,
        0.25 + cluster() ** 4 * 0.38, 40 + cluster() ** 4 * 188, colors[i % 3]
      );
    }
  }
  for (const [u, v, tint, length] of [
    [0.114, 0.3, 1, 14], [0.253, 0.756, 4, 11], [0.41, 0.185, 2, 9],
    [0.639, 0.706, 0, 13], [0.767, 0.357, 1, 17], [0.89, 0.57, 3, 10],
  ]) {
    star(u * width, v * height, 0.83 + length * 0.023, 495, colors[tint], length);
  }
}

async function render(size: SkySize, scale: number) {
  const image = new ImageData(Math.round(size.width * scale), Math.round(size.height * scale));
  const density = exposeClouds(image);
  exposeStars(image, density, scale, size.width * size.height);
  const bitmap = await createImageBitmap(image);
  self.postMessage(bitmap, { transfer: [bitmap] });
}

self.onmessage = async ({ data }: MessageEvent<SkySize>) => {
  const pixels = data.width * data.height;
  const full = Math.min(Math.max(1.5, data.ratio), Math.sqrt(2_800_000 / pixels));
  const preview = Math.sqrt(112_000 / pixels);
  if (preview < full * 0.8) await render(data, preview);
  await render(data, full);
  self.close();
};
