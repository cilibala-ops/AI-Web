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
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const TAU = Math.PI * 2;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

// Keep the particle distribution stable across resizes and pause/resume.
export function createLights(fx: CanvasRenderingContext2D, scene: Scene) {
  const { width, height, cx, cy, unit, mobile, ratio } = scene;

  // Invert the radial distortion used by the static field for each light.
  // Writes into reusable scalars to avoid ~1,900 tuple allocations per frame.
  let projX = 0;
  let projY = 0;
  function projectTo(r: number, theta: number): void {
    const a = r * Math.cos(theta);
    const b = r * Math.sin(theta);
    let rho = r;
    let x = a;
    let y = b;
    for (let i = 0; i < 3; i++) {
      x = a - 0.19 * (rho - 0.26);
      y = b + 0.054 * Math.sin(rho * 4 - 1.04);
      rho = Math.sqrt(x * x + y * y);
    }
    y /= 1.34;
    projX = cx + unit * (0.955 * x + 0.297 * y);
    projY = cy + unit * (-0.297 * x + 0.955 * y);
  }

  const random = pseudo(7821);
  const n = Math.min(1800, Math.ceil((width * height) / 900));
  const stars = Array.from({ length: n }, () => ({
    x: random() * width,
    y: random() * height,
    size: 0.22 + random() ** 5 * 1.17,
    speed: random() * 0.65 + 0.24,
    phase: random() * TAU,
    power: 0.18 + random() * 0.76,
    gold: random() < 0.12,
  }));
  const rays = Array.from({ length: Math.min(340, Math.ceil(width * 0.24)) }, () => {
    const hero = random() < 0.28;
    return {
      a: random() * TAU,
      z: random(),
      hero,
      speed: hero ? 0.085 + random() * 0.125 : 0.055 + random() * 0.095,
      length: hero ? 0.11 + random() ** 1.4 * 0.26 : 0.045 + random() ** 1.8 * 0.155,
      gold: random() < 0.26,
      width: hero ? 1.15 + random() * 1.15 : 0.58 + random() ** 1.6 * 0.82,
      power: hero ? 0.82 + random() * 0.18 : 0.4 + random() ** 1.5 * 0.5,
    };
  });
  const sparks = Array.from({ length: 47 }, (_, i) => ({
    r: gates[i % gates.length],
    a: random() * TAU,
    speed: 0.009 + random() * 0.025,
    warm: isWarm(i % gates.length),
    size: 0.45 + random() * 0.7,
    phase: random() * TAU,
  }));

  // Dedicated deterministic seeds for the wormhole genesis intro (never alters existing RNG).
  const gRand = pseudo(9413);
  const genesisSeeds = Array.from({ length: 96 }, (_, i) => {
    const gate = gates[i % gates.length];
    return {
      rEnd: gate * (0.82 + gRand() * 0.42) + (i % 5 === 0 ? 0.42 * gRand() : 0),
      a0: gRand() * TAU,
      delay: gRand() * 0.28,
      dur: 0.36 + gRand() * 0.3,
      warm: isWarm(i % gates.length),
      size: 0.6 + gRand() ** 1.8 * 1.4,
      arcLen: 0.16 + gRand() * 0.26,
    };
  });

  function makeGlowSprite(color: string): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const s = 48;
    const h = s / 2;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const gctx = c.getContext('2d');
    if (!gctx) return null;
    const g = gctx.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, `rgba(245,253,255,1)`);
    g.addColorStop(0.14, `rgba(${color},0.92)`);
    g.addColorStop(0.36, `rgba(${color},0.38)`);
    g.addColorStop(1, `rgba(${color},0)`);
    gctx.fillStyle = g;
    gctx.fillRect(0, 0, s, s);
    return c;
  }

  const warmSprite = makeGlowSprite('255,204,122');
  const coldSprite = makeGlowSprite('120,232,255');

  function glowDot(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    color: string,
    alpha: number,
    sprite?: HTMLCanvasElement | null
  ) {
    const r = size * 7;
    if (sprite) {
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = Math.min(1, alpha * 1.08);
      ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = prevAlpha;
      return;
    }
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

  return function drawLights(
    time: number,
    parallaxX: number,
    parallaxY: number,
    flight: number,
    genesis = 1
  ) {
    fx.setTransform(ratio, 0, 0, ratio, 0, 0);
    fx.clearRect(0, 0, width, height);
    fx.globalCompositeOperation = 'lighter';
    const gNorm = clamp(genesis, 0, 1);
    const ambientGain = gNorm >= 1 ? 1 : 0.32 + 0.68 * (gNorm * gNorm * (3 - 2 * gNorm));
    let lastStarGold: boolean | null = null;
    for (const s of stars) {
      const alpha = s.power * (0.66 + 0.34 * Math.sin(time * s.speed + s.phase));
      const x = s.x + parallaxX * s.size * 0.45;
      const y = s.y + parallaxY * s.size * 0.45;
      if (s.size > 1.15) {
        fx.globalAlpha = 1;
        lastStarGold = null;
        glowDot(
          fx,
          x,
          y,
          s.size * 0.86,
          s.gold ? '255,201,118' : '156,219,255',
          alpha * 0.8,
          s.gold ? warmSprite : coldSprite
        );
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
        if (lastStarGold !== s.gold) {
          fx.fillStyle = s.gold ? 'rgb(255,218,160)' : 'rgb(204,229,255)';
          lastStarGold = s.gold;
        }
        fx.globalAlpha = alpha;
        fx.fillRect(x, y, s.size, s.size);
      }
    }
    fx.globalAlpha = 1;
    fx.lineCap = 'round';

    // Radial warp streaks accelerate briefly on scroll, matching the changelog wormhole's
    // three-layer luminous beam (outer bloom, saturated body, incandescent core).
    for (const s of rays) {
      const z = (s.z + time * s.speed + flight * 0.045) % 1;
      const r = 0.255 + 2.35 * (1 - z) ** 2;
      const sway = 0.008 * Math.sin(time * 0.2 + s.a);
      const a = s.a + 0.125 * Math.log(r) + sway;
      projectTo(r, a);
      const p0 = projX;
      const p1 = projY;
      if (p0 < -120 || p0 > width + 120 || p1 < -120 || p1 > height + 120) continue;
      const tail = Math.min(2.8, r + s.length * (0.58 + r * 0.78) * (1 + Math.abs(flight) * 0.5));
      const midR = r + (tail - r) * 0.45;
      projectTo(midR, s.a + 0.125 * Math.log(midR) + sway);
      const m0 = projX;
      const m1 = projY;
      projectTo(tail, s.a + 0.125 * Math.log(tail) + sway);
      const q0 = projX;
      const q1 = projY;
      let fade = clamp((r - 0.27) * 3.2, 0, 1) * clamp((2.6 - r) * 1.35, 0, 1);
      if (!mobile) fade *= 0.14 + 0.86 * clamp((p0 - cx) / unit + 1.52, 0, 1);
      const alpha = s.power * fade * ambientGain * (0.82 + 0.18 * Math.sin(s.a * 9 + time * 0.7));
      if (alpha < 0.025) continue;

      const depthScale = 0.52 + 0.48 * clamp((r - 0.25) / 1.4, 0, 1);
      const w = s.width * depthScale;
      const haloRgb = s.gold ? '255,118,28' : '58,196,255';
      const beamRgb = s.gold ? '255,182,78' : '120,234,255';
      const coreRgb = s.gold ? '255,245,220' : '242,253,255';
      const ctrlX = 2 * m0 - 0.5 * (p0 + q0);
      const ctrlY = 2 * m1 - 0.5 * (p1 + q1);

      fx.beginPath();
      fx.moveTo(p0, p1);
      fx.quadraticCurveTo(ctrlX, ctrlY, q0, q1);

      const halo = fx.createLinearGradient(p0, p1, q0, q1);
      halo.addColorStop(0, `rgba(${haloRgb},${Math.min(1, alpha * 0.52)})`);
      halo.addColorStop(0.06, `rgba(${haloRgb},${Math.min(1, alpha * 0.68)})`);
      halo.addColorStop(0.3, `rgba(${haloRgb},${alpha * 0.32})`);
      halo.addColorStop(0.68, `rgba(${haloRgb},${alpha * 0.08})`);
      halo.addColorStop(1, `rgba(${haloRgb},0)`);
      fx.strokeStyle = halo;
      fx.lineWidth = w * 5.2;
      fx.stroke();

      const beam = fx.createLinearGradient(p0, p1, q0, q1);
      beam.addColorStop(0, `rgba(${beamRgb},${Math.min(1, alpha * 0.82)})`);
      beam.addColorStop(0.05, `rgba(${beamRgb},${Math.min(1, alpha * 1.12)})`);
      beam.addColorStop(0.24, `rgba(${beamRgb},${alpha * 0.72})`);
      beam.addColorStop(0.58, `rgba(${beamRgb},${alpha * 0.2})`);
      beam.addColorStop(1, `rgba(${beamRgb},0)`);
      fx.strokeStyle = beam;
      fx.lineWidth = w * 1.55;
      fx.stroke();

      if (alpha > 0.2) {
        const core = fx.createLinearGradient(p0, p1, q0, q1);
        core.addColorStop(0, `rgba(${coreRgb},${Math.min(1, alpha * 0.88)})`);
        core.addColorStop(0.05, `rgba(${coreRgb},${Math.min(1, alpha * 1.2)})`);
        core.addColorStop(0.2, `rgba(${coreRgb},${alpha * 0.74})`);
        core.addColorStop(0.52, `rgba(${coreRgb},0)`);
        fx.strokeStyle = core;
        fx.lineWidth = Math.max(0.75, w * 0.7);
        fx.stroke();
      }

      if (s.hero && alpha > 0.48) {
        const flareR = w * 5.5;
        const flare = fx.createRadialGradient(p0, p1, 0, p0, p1, flareR);
        flare.addColorStop(0, `rgba(${coreRgb},${Math.min(0.9, alpha * 0.75)})`);
        flare.addColorStop(0.32, `rgba(${beamRgb},${alpha * 0.35})`);
        flare.addColorStop(1, `rgba(${haloRgb},0)`);
        fx.fillStyle = flare;
        fx.fillRect(p0 - flareR, p1 - flareR, flareR * 2, flareR * 2);
      }
    }

    // Sparks and short tails travel along the bright rings.
    for (const s of sparks) {
      const a = s.a + time * s.speed;
      projectTo(s.r, a);
      const p0 = projX;
      const p1 = projY;
      let power = 0.35 + 0.25 * Math.sin(time * 0.8 + s.phase);
      if (!mobile) power *= clamp((p0 - cx) / unit + 1.25, 0.12, 1);
      const rgb = s.warm ? '255,200,117' : '107,224,255';
      glowDot(fx, p0, p1, s.size, rgb, power, s.warm ? warmSprite : coldSprite);
      fx.beginPath();
      fx.moveTo(p0, p1);
      for (let j = 1; j <= 12; j++) {
        projectTo(s.r, a - j * 0.008);
        fx.lineTo(projX, projY);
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
        const a = 1.95 * Math.log(r) + (m * TAU) / 3 + 0.075 * Math.sin(r * 4 + time * 0.14 + m);
        projectTo(r, a);
        if (i === 0) fx.moveTo(projX, projY);
        else fx.lineTo(projX, projY);
      }
      fx.strokeStyle = `rgba(114,224,255,${(0.078 + 0.038 * Math.sin(time * 0.42 + m)) * ambientGain})`;
      fx.lineWidth = 1.3;
      fx.stroke();
      fx.lineWidth = 6;
      fx.globalAlpha = 0.24 * ambientGain;
      fx.stroke();
      fx.globalAlpha = 1;
    }

    // Cosmic genesis overlay (only while genesis < 1): singularity spark -> spiraling stardust trails.
    if (gNorm < 0.999) {
      // 1) Soft luminous singularity blooming at the wormhole throat center.
      if (gNorm < 0.64) {
        const corePhase = gNorm / 0.64;
        const coreBell = Math.sin(corePhase * Math.PI);
        const coreR = Math.max(8, unit * (0.06 + 0.42 * (1 - (1 - corePhase) ** 2)));
        const coreGrad = fx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
        coreGrad.addColorStop(0, `rgba(245,253,255,${(0.62 * coreBell).toFixed(3)})`);
        coreGrad.addColorStop(0.18, `rgba(145,232,255,${(0.42 * coreBell).toFixed(3)})`);
        coreGrad.addColorStop(0.45, `rgba(255,198,112,${(0.18 * coreBell).toFixed(3)})`);
        coreGrad.addColorStop(1, 'rgba(60,120,255,0)');
        fx.fillStyle = coreGrad;
        fx.fillRect(cx - coreR, cy - coreR, coreR * 2, coreR * 2);
      }

      // 2) 96 stardust seeds spiraling outward from the throat along the wormhole's true projection.
      fx.lineCap = 'round';
      for (const seed of genesisSeeds) {
        const u = clamp((gNorm - seed.delay) / seed.dur, 0, 1);
        if (u <= 0 || u >= 1) continue;
        const ease = 1 - (1 - u) ** 3;
        const env = Math.sin(u * Math.PI) * (1 - 0.25 * u);
        const r = 0.14 + (seed.rEnd - 0.14) * ease;
        const a = seed.a0 + 1.55 * Math.log(r + 0.12) - (1 - ease) * 1.45;
        projectTo(r, a);
        const hx = projX;
        const hy = projY;
        const rgb = seed.warm ? '255,204,122' : '120,232,255';

        // Silky curved luminous trail following behind the seed.
        fx.beginPath();
        fx.moveTo(hx, hy);
        for (let step = 1; step <= 4; step++) {
          const frac = step / 4;
          const rPrev = Math.max(0.12, r - seed.arcLen * frac * (0.4 + 0.6 * ease));
          const aPrev = a - frac * 0.34;
          projectTo(rPrev, aPrev);
          fx.lineTo(projX, projY);
        }
        fx.strokeStyle = `rgba(${rgb},${(env * 0.42).toFixed(3)})`;
        fx.lineWidth = seed.size * 1.15;
        fx.stroke();

        const sprite = seed.warm ? warmSprite : coldSprite;
        if (sprite) {
          const sr = seed.size * (0.75 + 0.35 * env) * 7;
          fx.globalAlpha = env * 0.85;
          fx.drawImage(sprite, hx - sr, hy - sr, sr * 2, sr * 2);
          fx.globalAlpha = 1;
        } else {
          glowDot(fx, hx, hy, seed.size * (0.75 + 0.35 * env), rgb, env * 0.78);
        }
      }
    }
    fx.globalCompositeOperation = 'source-over';
  };
}
