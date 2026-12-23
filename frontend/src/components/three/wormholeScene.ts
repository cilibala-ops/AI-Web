export interface Scene {
  width: number;
  height: number;
  cx: number;
  cy: number;
  unit: number;
  ratio: number;
  mobile: boolean;
}
export const gates = [0.263, 0.345, 0.465, 0.617, 0.803, 1.052, 1.52];
export const isWarm = (index: number) => index === 0 || index === 2 || index === 5 || index === 6;
export function pseudo(seed: number) {
  return () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
}
const TAU = Math.PI * 2;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

// Keep the particle distribution stable across resizes and pause/resume.
export function createLights(fx: CanvasRenderingContext2D, scene: Scene) {
  const { width, height, cx, cy, unit, mobile, ratio } = scene;

  // Invert the radial distortion used by the static field for each light.
  function project(r: number, theta: number): [number, number] {
    let a = r * Math.cos(theta),
      b = r * Math.sin(theta),
      rho = r,
      x = a,
      y = b;
    for (let i = 0; i < 3; i++) {
      x = a - 0.19 * (rho - 0.26);
      y = b + 0.054 * Math.sin(rho * 4 - 1.04);
      rho = Math.sqrt(x * x + y * y);
    }
    y /= 1.34;
    return [cx + unit * (0.955 * x + 0.297 * y), cy + unit * (-0.297 * x + 0.955 * y)];
  }

  const random = pseudo(7821);
  const n = Math.min(1800, Math.ceil(width * height / 900));
  const stars = Array.from({
    length: n
  }, () => ({
    x: random() * width,
    y: random() * height,
    size: 0.22 + random() ** 5 * 1.17,
    speed: random() * 0.65 + 0.24,
    phase: random() * TAU,
    power: 0.18 + random() * 0.76,
    gold: random() < 0.12
  }));
  const rays = Array.from({
    length: Math.min(470, Math.ceil(width * 0.31))
  }, () => ({
    a: random() * TAU,
    z: random(),
    speed: 0.012 + random() * 0.025,
    length: 0.012 + random() ** 2 * 0.117,
    gold: random() < 0.19,
    width: 0.32 + random() ** 2 * 0.95,
    power: 0.16 + random() ** 2 * 0.69
  }));
  const sparks = Array.from({
    length: 47
  }, (_, i) => ({
    r: gates[i % gates.length],
    a: random() * TAU,
    speed: 0.009 + random() * 0.025,
    warm: isWarm(i % gates.length),
    size: 0.45 + random() * 0.7,
    phase: random() * TAU
  }));

  function glowDot(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, alpha: number) {
    const r = size * 7;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${color},${alpha})`);
    g.addColorStop(0.2, `rgba(${color},${alpha * 0.45})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.fillStyle = `rgba(240,252,255,${Math.min(1, alpha * 1.6)})`;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TAU);
    ctx.fill();
  }

  return function drawLights(time: number, parallaxX: number, parallaxY: number, flight: number) {
    fx.setTransform(ratio, 0, 0, ratio, 0, 0);
    fx.clearRect(0, 0, width, height);
    fx.globalCompositeOperation = 'lighter';
    for (const s of stars) {
      const alpha = s.power * (0.66 + 0.34 * Math.sin(time * s.speed + s.phase));
      const x = s.x + parallaxX * s.size * 0.45,
        y = s.y + parallaxY * s.size * 0.45;
      if (s.size > 1.15) {
        glowDot(fx, x, y, s.size * 0.86, s.gold ? '255,201,118' : '156,219,255', alpha * 0.8);
        if (s.power > 0.77) {
          fx.strokeStyle = `rgba(193,232,255,${alpha * 0.55})`;
          fx.lineWidth = 0.55;
          fx.beginPath();
          fx.moveTo(x - 4.5, y);
          fx.lineTo(x + 4.5, y);
          fx.moveTo(x, y - 5.5);
          fx.lineTo(x, y + 5.5);
          fx.stroke();
        }
      } else {
        fx.fillStyle = s.gold ? `rgba(255,218,160,${alpha})` : `rgba(204,229,255,${alpha})`;
        fx.fillRect(x, y, s.size, s.size);
      }
    }
    fx.lineCap = 'round';

    // Radial rays accelerate briefly on scroll.
    for (const s of rays) {
      const z = (s.z + time * s.speed + flight * 0.026) % 1;
      const r = 0.255 + 2.35 * (1 - z) ** 2;
      const a = s.a + 0.125 * Math.log(r) + 0.008 * Math.sin(time * 0.2 + s.a);
      const p = project(r, a);
      if (p[0] < -80 || p[0] > width + 80 || p[1] < -80 || p[1] > height + 80) continue;
      const tail = r + s.length * (0.48 + r * 0.8) * (1 + Math.abs(flight) * 0.25);
      const q = project(tail, a + 0.035 * (tail - r));
      let fade = clamp((r - 0.27) * 3, 0, 1) * clamp((2.6 - r) * 1.3, 0, 1);
      if (!mobile) fade *= 0.17 + 0.83 * clamp((p[0] - cx) / unit + 1.52, 0, 1);
      const alpha = s.power * fade * (0.79 + 0.21 * Math.sin(s.a * 9 + time * 0.5));
      if (alpha < 0.018) continue;
      const rgb = s.gold ? '255,178,103' : '112,222,255';
      const gradient = fx.createLinearGradient(p[0], p[1], q[0], q[1]);
      gradient.addColorStop(0, `rgba(${rgb},${alpha})`);
      gradient.addColorStop(1, `rgba(${rgb},0)`);
      fx.strokeStyle = gradient;
      fx.beginPath();
      fx.moveTo(p[0], p[1]);
      fx.lineTo(q[0], q[1]);
      fx.globalAlpha = 0.18;
      fx.lineWidth = s.width * 4.1;
      fx.stroke();
      fx.globalAlpha = 1;
      fx.lineWidth = s.width;
      fx.stroke();
    }

    // Sparks and short tails travel along the bright rings.
    for (const s of sparks) {
      const a = s.a + time * s.speed;
      const p = project(s.r, a);
      let power = 0.35 + 0.25 * Math.sin(time * 0.8 + s.phase);
      if (!mobile) power *= clamp((p[0] - cx) / unit + 1.25, 0.12, 1);
      const rgb = s.warm ? '255,200,117' : '107,224,255';
      glowDot(fx, p[0], p[1], s.size, rgb, power);
      fx.beginPath();
      for (let j = 0; j <= 12; j++) {
        const q = project(s.r, a - j * 0.008);
        if (j === 0) fx.moveTo(...q);
        else fx.lineTo(...q);
      }
      fx.strokeStyle = `rgba(${rgb},${power * 0.35})`;
      fx.lineWidth = 0.9;
      fx.stroke();
    }

    // Three plasma ribbons drift over the static gas field.
    for (let m = 0; m < 3; m++) {
      fx.beginPath();
      for (let i = 0; i <= 95; i++) {
        const r = 0.33 + i * 0.0112;
        const a = 1.95 * Math.log(r) + m * TAU / 3 + 0.075 * Math.sin(r * 4 + time * 0.14 + m);
        const p = project(r, a);
        if (i === 0) fx.moveTo(...p);
        else fx.lineTo(...p);
      }
      fx.strokeStyle = `rgba(114,224,255,${0.078 + 0.038 * Math.sin(time * 0.42 + m)})`;
      fx.lineWidth = 1.3;
      fx.stroke();
      fx.lineWidth = 6;
      fx.globalAlpha = 0.24;
      fx.stroke();
      fx.globalAlpha = 1;
    }
    fx.globalCompositeOperation = 'source-over';
  };
}
