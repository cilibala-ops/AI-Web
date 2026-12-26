import { Crosshair, Hand, Radio, RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, type GlobePoint, type VisitorGlobeData } from '../../lib/api';
import { usePresence } from '../../lib/presence';
import { arc, geometry, type Vector, vector } from './globeGeometry';

const home = {
  city: '上海',
  country: '中国',
  lat: 31.2304,
  lon: 121.4737,
  visits: 0,
  uniqueIps: 0,
};
const normalize = (city: string) => city.replace(/市$/, '').toLowerCase();
const formatCoord = (value: number, pos: string, neg: string) =>
  `${value >= 0 ? pos : neg} ${Math.abs(value).toFixed(2)}°`;

const tau = Math.PI * 2;
const haloScale = 1.32;
const pingDuration = 1800;
const gold = '#ffd27d',
  mint = '#6ef7d8',
  ice = '#eaf6ff',
  cyan = '#68daff';
const initialView = { yaw: 1.56, pitch: 0.36 };

function buildSceneData(data: VisitorGlobeData | null) {
  const base = data?.home ?? home;
  const origin = vector(base.lat, base.lon);
  const cities = (data?.points ?? []).map((point) => ({
    point,
    v: vector(point.lat, point.lon),
    label: normalize(point.city),
    size: Math.min(4.8, 1.9 + Math.log10(point.visits + 1)),
  }));
  const arcs = cities
    .slice(0, 64)
    .map(({ v }) => arc(v, origin))
    .filter((path) => path.length);
  return { base, origin, cities, arcs };
}

const starColors = ['#dcefff', '#9bcaff', '#dcefff', '#ffe8c2', '#d8ccff'];
function starRandom(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

// Both stationary layers are painted at display resolution only on resize.
function paintStage(ctx: CanvasRenderingContext2D, width: number, height: number, r: number) {
  const w = width / 2,
    h = height / 2;
  const random = starRandom(73);
  ctx.save();
  // Normalized coordinates keep the dust lane on the same diagonal on mobile.
  ctx.scale(w, h);
  const space = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.32);
  space.addColorStop(0, '#081329');
  space.addColorStop(1, '#020611');
  ctx.fillStyle = space;
  ctx.fillRect(-1, -1, 2, 2);

  const slope = -0.56,
    angle = Math.atan(slope);
  function cloud(x: number, y: number, rx: number, ry: number, rgb: string, opacity: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(rx, ry);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, `rgba(${rgb},${opacity})`);
    glow.addColorStop(0.55, `rgba(${rgb},${opacity * 0.38})`);
    glow.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  cloud(-0.69, 0.34, 1.04, 0.56, '26,52,118', 0.28);
  cloud(0.67, -0.45, 0.93, 0.51, '54,34,108', 0.18);
  cloud(0.82, -0.25, 0.86, 0.45, '18,74,106', 0.16);
  cloud(-0.81, 0.59, 0.66, 0.31, '88,52,76', 0.09);

  // Break up the band with wisps of light and a narrower, winding dust shadow.
  const band = (x: number) => slope * x + 0.04 * Math.sin(12 * x);
  for (let i = 0; i < 150; i++) {
    const x = random() * 2 - 1;
    const spread = random() - random();
    cloud(
      x,
      band(x) + spread * 0.24,
      0.06 + random() * 0.22,
      0.016 + random() * 0.1,
      '104,135,208',
      0.038
    );
  }
  for (let x = -1; x <= 1; x += 0.055) {
    cloud(x, band(x) + 0.045, 0.15, 0.025 + random() * 0.05, '2,6,17', 0.21);
  }
  const vignette = ctx.createRadialGradient(0, 0, 1.13, 0, 0, 1.4);
  vignette.addColorStop(0, 'rgba(2,6,17,0)');
  vignette.addColorStop(1, '#020611');
  ctx.fillStyle = vignette;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();

  for (let i = 0; i < 280; ) {
    const x = random() * 2 - 1;
    const y = i < 80 ? band(x) + (random() - random()) * 0.36 : random() * 2 - 1;
    if ((x * w) ** 2 + (y * h) ** 2 < (r * 1.015) ** 2) continue;
    const light = random() ** 2;
    ctx.globalAlpha = 0.25 + 0.58 * light;
    ctx.fillStyle = starColors[Math.floor(random() * starColors.length)];
    ctx.beginPath();
    ctx.arc(x * w, y * h, 0.35 + 0.6 * light, 0, tau);
    ctx.fill();
    i++;
  }
  ctx.globalAlpha = 1;
}

function paintGlobeBody(ctx: CanvasRenderingContext2D, width: number, height: number, r: number) {
  const halo = ctx.createRadialGradient(0, 0, r, 0, 0, r * haloScale);
  halo.addColorStop(0, 'rgba(56,178,255,.24)');
  halo.addColorStop(0.35, 'rgba(28,92,210,.08)');
  halo.addColorStop(1, 'rgba(28,92,210,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(-width / 2, -height / 2, width, height);

  const ocean = ctx.createRadialGradient(-0.42 * r, -0.49 * r, 0, -0.15 * r, -0.2 * r, r * 1.22);
  ocean.addColorStop(0, '#122d5a');
  ocean.addColorStop(0.65, '#061126');
  ocean.addColorStop(1, '#020713');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, tau);
  ctx.fillStyle = ocean;
  ctx.fill();

  const limb = ctx.createRadialGradient(0, 0, r * 0.81, 0, 0, r);
  limb.addColorStop(0, 'rgba(40,132,255,0)');
  limb.addColorStop(0.68, 'rgba(40,132,255,.09)');
  limb.addColorStop(0.93, 'rgba(75,191,255,.23)');
  limb.addColorStop(1, 'rgba(120,224,255,.45)');
  ctx.fillStyle = limb;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(142,231,255,.56)';
  ctx.stroke();
}

// Reuse small radial sprites instead of running a shadow blur per city per frame.
function bloom(color: string) {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 96;
  const ctx = sprite.getContext('2d')!;
  const light = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  light.addColorStop(0, color + 'b0');
  light.addColorStop(0.36, color + '47');
  light.addColorStop(1, color + '00');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 96, 96);
  return sprite;
}

function createStars() {
  const random = starRandom(1789);
  // Keep the brightest stars apart and clear of the initial limb, even on a square canvas.
  const anchors = [
    [-0.88, -0.17],
    [-0.56, -0.68],
    [-0.77, 0.49],
    [0.29, -0.86],
    [0.81, -0.42],
    [0.9, 0.23],
    [0.52, 0.75],
  ];
  return Array.from({ length: 45 }, (_, i) => {
    const hero = i < anchors.length;
    const [x, y] = anchors[i] ?? [random() * 2 - 1, random() * 2 - 1];
    const depth = 10 + random() * 16;
    return {
      x,
      y,
      depth,
      hero,
      size: (hero ? 1.05 : 0.5) + depth * 0.026,
      color: starColors[Math.floor(random() * starColors.length)],
      phase: random() * tau,
      speed: 0.00085 + random() * 0.0015,
    };
  });
}
const stars = createStars();

function diffractionFlare() {
  const sprite = bloom('#89bcff');
  const ctx = sprite.getContext('2d')!;
  ctx.translate(48, 48);
  ctx.fillStyle = 'rgba(220,239,255,.8)';
  ctx.beginPath();
  ctx.moveTo(0, -48);
  ctx.lineTo(4, -4);
  ctx.lineTo(42, 0);
  ctx.lineTo(4, 4);
  ctx.lineTo(0, 48);
  ctx.lineTo(-4, 4);
  ctx.lineTo(-42, 0);
  ctx.lineTo(-4, -4);
  ctx.fill();
  return sprite;
}

// Wrap beyond the edge so the entire flare can leave before reappearing.
function wrapStar(value: number, span: number) {
  const period = span + 20;
  return value - period * Math.round(value / period);
}

function drawStars(
  ctx: CanvasRenderingContext2D,
  flare: HTMLCanvasElement,
  width: number,
  height: number,
  yaw: number,
  pitch: number,
  now: number,
  motion: boolean
) {
  const dx = motion ? initialView.yaw - yaw : 0;
  const dy = motion ? pitch - initialView.pitch : 0;
  for (const star of stars) {
    const x = wrapStar((star.x * width) / 2 + dx * star.depth, width);
    const y = wrapStar((star.y * height) / 2 + dy * star.depth, height);
    const t = now * star.speed + star.phase;
    const twinkle = motion ? 0.2 * Math.sin(t) + 0.09 * Math.sin(t * 2.37 + star.phase) : 0;
    ctx.globalAlpha = (star.hero ? 0.71 : 0.59) + twinkle;
    if (star.hero) {
      const r = star.size * 5.5;
      ctx.drawImage(flare, x - r, y - r, 2 * r, 2 * r);
    }
    ctx.fillStyle = star.color;
    ctx.beginPath();
    ctx.arc(x, y, star.size, 0, tau);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawMeteor(ctx: CanvasRenderingContext2D, width: number, height: number, elapsed: number) {
  // Jitter each nine-second slot by up to a second without scheduling timers.
  const slot = Math.floor(elapsed / 9000);
  const t = ((elapsed % 9000) - 1000 * (1 + Math.sin(slot * 2.4))) / 1100;
  if (slot < 1 || t < 0 || t >= 1) return;

  const side = slot % 2 ? 1 : -1;
  const dx = -side * width * 0.32,
    dy = height * (0.18 + 0.06 * Math.cos(slot));
  const x = side * width * 0.5 + dx * t;
  const y = height * (-0.34 + 0.06 * Math.sin(slot * 4)) + dy * t;
  const tx = x - dx * 0.36,
    ty = y - dy * 0.36;
  const trail = ctx.createLinearGradient(tx, ty, x, y);
  trail.addColorStop(0, 'rgba(129,180,255,0)');
  trail.addColorStop(0.8, 'rgba(155,211,255,.48)');
  trail.addColorStop(1, ice);
  ctx.globalAlpha = 0.85 * Math.sin(Math.PI * t);
  ctx.strokeStyle = trail;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(x, y);
  ctx.stroke();
  ctx.fillStyle = ice;
  ctx.beginPath();
  ctx.arc(x, y, 1.35, 0, tau);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function homeBadge(
  ctx: CanvasRenderingContext2D,
  city: string,
  x: number,
  y: number,
  width: number,
  height: number
) {
  ctx.font =
    '600 11px Menlo, Consolas, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", monospace';
  const text = `${city} · 观测站`;
  const w = ctx.measureText(text).width + 22;
  const left = Math.min(x + 28, width / 2 - w - 8);
  const top = y + 94 < height / 2 ? y + 17 : y - 41;
  const target = Math.min(left + w - 12, Math.max(left + 12, x));
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,210,125,.55)';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(target, top + 12);
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(left, top, w, 24, 12);
  ctx.fillStyle = 'rgba(5,13,29,.93)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,125,.38)';
  ctx.stroke();
  ctx.fillStyle = gold;
  ctx.fillText(text, left + 11, top + 16);
}

function GlobeCanvas({ data }: { data: VisitorGlobeData | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const { locations, lastPing } = usePresence();
  const live = useRef(new Set<string>());
  const seenPing = useRef(lastPing?.id);
  const pulse = useRef({ label: '', start: -5000 });
  const reset = useRef(() => {});
  const scene = useRef<ReturnType<typeof buildSceneData> | null>(null);
  const repaint = useRef(() => {});
  useLayoutEffect(() => {
    scene.current = buildSceneData(data);
    repaint.current();
  }, [data]);
  useEffect(() => {
    live.current = new Set(locations.map((p) => normalize(p.label)));
    repaint.current();
  }, [locations]);
  useEffect(() => {
    if (!lastPing || seenPing.current === lastPing.id) return;
    seenPing.current = lastPing.id;
    pulse.current = { label: normalize(lastPing.label), start: performance.now() };
    repaint.current();
    // Clear the static ping highlight even when reduced motion stops the loop.
    const timer = setTimeout(() => repaint.current(), pingDuration);
    return () => clearTimeout(timer);
  }, [lastPing]);

  const view = useRef(initialView);
  useLayoutEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext('2d')!;
    const hint = tooltip.current!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const { dots, grid } = geometry();
    const skyCanvas = document.createElement('canvas');
    const globeBodyCanvas = document.createElement('canvas');
    const flare = diffractionFlare();
    const started = performance.now();
    const lights = { gold: bloom(gold), mint: bloom(mint), cyan: bloom(cyan) };
    let landLight: CanvasGradient;
    let bodyWidth = 0,
      bodyHeight = 0;
    let width = 0,
      height = 0,
      radius = 0,
      vx = 0,
      vy = 0;
    let { yaw, pitch } = view.current;
    let x = -100,
      y = -100,
      drag = false,
      hover = false,
      frame = 0,
      previous = 0;
    let inViewport = true;
    let disposed = false;
    reset.current = () => {
      ({ yaw, pitch } = initialView);
      vx = vy = 0;
      render(performance.now());
    };

    function render(now: number, advance = false) {
      if (!radius) return;
      const { base, origin, cities, arcs } = scene.current!;
      const motion = !reduced.matches;
      if (advance) {
        const dt = previous ? Math.min(2, (now - previous) / 33) : 1;
        previous = now;
        if (!drag && motion && !hover) {
          yaw += (vx + 0.00135) * dt;
          pitch = Math.max(-1.5, Math.min(1.5, pitch + vy * dt));
          vx *= 0.91 ** dt;
          vy *= 0.91 ** dt;
        }
      }

      // Return view-space depth and reuse the projected coordinates in hot loops.
      const sy = Math.sin(yaw),
        cy = Math.cos(yaw),
        sp = Math.sin(pitch),
        cp = Math.cos(pitch);
      let u = 0,
        v = 0;
      function project([a, b, c]: Vector) {
        const z = a * sy + c * cy;
        u = radius * (a * cy - c * sy);
        v = radius * (z * sp - b * cp);
        return z * cp + b * sp;
      }
      function disc(r: number, color: string) {
        ctx.beginPath();
        ctx.arc(u, v, r, 0, tau);
        ctx.fillStyle = color;
        ctx.fill();
      }
      function glow(sprite: HTMLCanvasElement, r: number) {
        ctx.drawImage(sprite, u - r, v - r, r * 2, r * 2);
      }
      function ring(cx: number, cy: number, r: number, color: string, alpha: number) {
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, tau);
        ctx.lineWidth = 1.15;
        ctx.strokeStyle = color;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.drawImage(skyCanvas, -width / 2, -height / 2, width, height);
      drawStars(ctx, flare, width, height, yaw, pitch, now, motion);
      if (motion) drawMeteor(ctx, width, height, now - started);
      ctx.drawImage(globeBodyCanvas, -bodyWidth / 2, -bodyHeight / 2, bodyWidth, bodyHeight);
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, tau);
      ctx.clip();
      ctx.beginPath();
      for (const path of grid) {
        let active = false;
        for (const point of path) {
          const visible = project(point) >= 0;
          if (visible) active ? ctx.lineTo(u, v) : ctx.moveTo(u, v);
          active = visible;
        }
      }
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = 'rgba(110,195,255,.07)';
      ctx.stroke();

      const size = Math.max(1.2, radius * 0.0088);
      ctx.fillStyle = landLight;
      for (const group of dots) {
        for (const point of group) {
          const z = project(point);
          if (z <= 0) continue;
          ctx.globalAlpha = 0.12 + 0.84 * z;
          ctx.beginPath();
          ctx.arc(u, v, size * (0.32 + 0.68 * Math.sqrt(z)), 0, tau);
          ctx.fill();
        }
      }
      ctx.restore();

      // Elevated routes can peek beyond the horizon even on the far side.
      function visibleFlight(point: Vector) {
        return project(point) >= 0 || u * u + v * v > radius * radius;
      }
      ctx.beginPath();
      for (const path of arcs) {
        let visible = visibleFlight(path[0]);
        if (visible) ctx.moveTo(u, v);
        for (let i = 1; i < path.length; i++) {
          const px = u,
            py = v;
          const next = visibleFlight(path[i]);
          // Intersect the crossing segment with the limb so routes don't
          // hang a whole sample away from the surface as the Earth turns.
          if (visible !== next) {
            const start = Math.hypot(px, py),
              end = Math.hypot(u, v);
            const t = Math.min(1, Math.max(0, (radius - start) / (end - start || 1)));
            const edgeX = px + t * (u - px),
              edgeY = py + t * (v - py);
            if (visible) ctx.lineTo(edgeX, edgeY);
            else ctx.moveTo(edgeX, edgeY);
          }
          if (next) ctx.lineTo(u, v);
          visible = next;
        }
      }
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(56,178,255,.055)';
      ctx.stroke();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(104,218,255,.20)';
      ctx.stroke();

      // Interpolate between samples to avoid stepping the head along the 42 vertices.
      if (motion) {
        const sample: Vector = [0, 0, 0];
        for (const [i, path] of arcs.entries()) {
          const t = (now / (3200 + 230 * (i % 7)) + i * 0.618034) % 1;
          if (t >= 0.78) continue;
          const head = (t / 0.78) * (path.length - 1);
          const index = Math.floor(head),
            f = head - index;
          for (let j = 0; j < 3; j++) sample[j] = path[index][j] * (1 - f) + path[index + 1][j] * f;
          if (!visibleFlight(sample)) continue;
          const hx = u,
            hy = v;
          ctx.beginPath();
          ctx.moveTo(hx, hy);
          let tx = hx,
            ty = hy;
          for (let j = index; j >= 0 && j > head - 8; j--) {
            if (!visibleFlight(path[j])) break;
            ctx.lineTo(u, v);
            tx = u;
            ty = v;
          }
          const tail = ctx.createLinearGradient(tx, ty, hx, hy);
          tail.addColorStop(0, 'rgba(76,195,255,0)');
          tail.addColorStop(0.7, 'rgba(105,225,255,.54)');
          tail.addColorStop(1, '#d6f8ff');
          ctx.globalAlpha = Math.min(1, head / 3, (path.length - 1 - head) / 3);
          ctx.strokeStyle = tail;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          u = hx;
          v = hy;
          glow(lights.cyan, 8);
          disc(1.65, '#d6f8ff');
          ctx.globalAlpha = 1;
        }
      }

      const age = now - pulse.current.start;
      const wave = age / pingDuration;
      const pinging = wave >= 0 && wave < 1;
      if (motion && pinging) ring(0, 0, radius * (1 + 0.2 * wave), cyan, 0.95 * (1 - wave));

      let nearest = 15;
      let tip = '';
      function marker(point: GlobePoint, label: string, r: number, baseMarker = false) {
        const ping = pinging && pulse.current.label === label;
        const online = live.current.has(label);
        const color = baseMarker ? gold : online || ping ? mint : ice;
        glow(
          baseMarker ? lights.gold : online || ping ? lights.mint : lights.cyan,
          r * (baseMarker ? 5.5 : 3.6)
        );
        if (baseMarker || online) {
          const beat = motion ? (now / 2300 + (baseMarker ? 0 : point.lon / 360 + 0.5)) % 1 : 0.35;
          ring(u, v, r + 3, color, 0.55);
          ring(u, v, r + 4 + 16 * beat, color, 0.72 * (1 - beat));
        }
        if (ping && motion) ring(u, v, r + radius * 0.48 * wave, cyan, 1 - wave);
        disc(r + 1, '#09203a');
        disc(r, color);
        if (baseMarker) homeBadge(ctx, base.city, u, v, width, height);

        const distance = Math.hypot(x - width / 2 - u, y - height / 2 - v);
        if (distance < nearest && !drag) {
          nearest = distance;
          tip =
            [point.country, point.city].filter(Boolean).join(' · ') +
            '\n' +
            (baseMarker ? '观测站' : `${point.visits} 次访问 · ${point.uniqueIps} 位访客`) +
            (online ? ' · 在线' : '');
        }
      }
      const scale = Math.min(1, Math.max(0.72, radius / 205));
      for (const item of cities) {
        if (project(item.v) >= 0) marker(item.point, item.label, item.size * scale);
      }
      if (project(origin) >= 0) marker(base, normalize(base.city), 4.8 * scale, true);
      if (hover !== Boolean(tip)) {
        hover = Boolean(tip);
        hint.hidden = !hover;
      }
      if (hover) {
        const tx = Math.round(Math.max(6, Math.min(x + 12, width - 184)));
        const ty = Math.round(Math.max(8, y < 80 ? y + 16 : y - 76));
        hint.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
        if (hint.textContent !== tip) hint.textContent = tip;
      }
    }

    function requestDraw() {
      if (!disposed && !frame && inViewport && !document.hidden)
        frame = requestAnimationFrame(draw);
    }
    function draw(now: number) {
      frame = 0;
      if (disposed) return;
      render(now, true);
      if (!reduced.matches && inViewport && !document.hidden) requestDraw();
    }
    function syncVisibility() {
      if (disposed) return;
      if (inViewport && !document.hidden) {
        previous = 0;
        requestDraw();
      } else if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    }
    repaint.current = requestDraw;
    reduced.addEventListener('change', requestDraw);
    document.addEventListener('visibilitychange', syncVisibility);
    const viewportObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            const last = entries[entries.length - 1];
            inViewport = last ? last.isIntersecting : true;
            syncVisibility();
          })
        : null;
    viewportObserver?.observe(el);

    function resize() {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const nextWidth = el.clientWidth;
      const nextHeight = el.clientHeight;
      if (!nextWidth || !nextHeight) return;
      const pixelW = Math.round(nextWidth * ratio);
      const pixelH = Math.round(nextHeight * ratio);
      if (
        width === nextWidth &&
        height === nextHeight &&
        el.width === pixelW &&
        el.height === pixelH
      )
        return;
      width = nextWidth;
      height = nextHeight;
      radius = Math.min(width, height) * 0.414;
      const scaleX = pixelW / width,
        scaleY = pixelH / height;
      function sizeLayer(layer: CanvasRenderingContext2D, w: number, h: number) {
        layer.canvas.width = w;
        layer.canvas.height = h;
        layer.setTransform(scaleX, 0, 0, scaleY, w / 2, h / 2);
      }
      sizeLayer(ctx, pixelW, pixelH);
      const sky = skyCanvas.getContext('2d')!;
      sizeLayer(sky, pixelW, pixelH);
      paintStage(sky, width, height, radius);

      // Trim transparent margins in whole device pixels to keep the blit aligned 1:1.
      const body = globeBodyCanvas.getContext('2d')!;
      const padX = Math.max(0, Math.floor(pixelW / 2 - radius * haloScale * scaleX));
      const padY = Math.max(0, Math.floor(pixelH / 2 - radius * haloScale * scaleY));
      sizeLayer(body, pixelW - 2 * padX, pixelH - 2 * padY);
      bodyWidth = globeBodyCanvas.width / scaleX;
      bodyHeight = globeBodyCanvas.height / scaleY;
      paintGlobeBody(body, bodyWidth, bodyHeight, radius);
      landLight = ctx.createLinearGradient(
        -radius * 0.6,
        -radius * 0.8,
        radius * 0.6,
        radius * 0.8
      );
      landLight.addColorStop(0, '#cbeaff');
      landLight.addColorStop(0.55, '#9ad8ff');
      landLight.addColorStop(1, '#509eea');
      render(performance.now());
    }
    let cachedRect: DOMRect | null = null;
    const refreshRect = () => {
      cachedRect = el.getBoundingClientRect();
    };
    const observer = new ResizeObserver(() => {
      resize();
      refreshRect();
    });
    observer.observe(el);
    resize();
    refreshRect();
    const pointer = (event: PointerEvent) => {
      const rect = cachedRect ?? el.getBoundingClientRect();
      cachedRect = rect;
      const px = event.clientX - rect.left,
        py = event.clientY - rect.top;
      if (drag) {
        vx = (x - px) * 0.006;
        vy = (py - y) * 0.006;
        yaw += vx;
        pitch = Math.max(-1.5, Math.min(1.5, pitch + vy));
      }
      x = px;
      y = py;
      requestDraw();
    };
    el.onpointerenter = refreshRect;
    el.onpointerdown = (event) => {
      refreshRect();
      pointer(event);
      el.setPointerCapture(event.pointerId);
      drag = true;
      vx = vy = 0;
    };
    el.onpointermove = pointer;
    el.onlostpointercapture = (event) => {
      drag = false;
      if (event.pointerType === 'touch') pointer(event);
      requestDraw();
    };
    el.onpointerleave = (event) => {
      if (!drag && event.pointerType !== 'touch') {
        x = -100;
        requestDraw();
      }
    };

    requestDraw();
    return () => {
      disposed = true;
      view.current = { yaw, pitch };
      repaint.current = () => {};
      reduced.removeEventListener('change', requestDraw);
      document.removeEventListener('visibilitychange', syncVisibility);
      viewportObserver?.disconnect();
      cancelAnimationFrame(frame);
      observer.disconnect();
      el.onpointerenter =
        el.onpointerdown =
        el.onpointermove =
        el.onlostpointercapture =
        el.onpointerleave =
          null;
    };
  }, []);

  const activeHome = data?.home ?? home;
  const glass = 'absolute border border-[#a3d8ff]/20 text-[#d4ebff] backdrop-blur-md';
  const hud = `${glass} rounded-full bg-[#060e20]/75 shadow-sm`;
  return (
    <div className="lab-panel relative min-h-[clamp(320px,min(58vh,100vw),600px)] overflow-hidden border border-line">
      <canvas
        ref={canvas}
        aria-label="三维访客星球，可拖动旋转"
        className="absolute inset-0 h-full w-full touch-none cursor-grab bg-[#030712] active:cursor-grabbing"
      />
      <div
        className={`${hud} pointer-events-none left-3 top-3 flex h-8 items-center gap-2 px-3 font-mono text-[11px] tracking-wide sm:left-5 sm:top-5`}
      >
        <Crosshair size={13} color={cyan} />
        {formatCoord(activeHome.lat, '北纬', '南纬')} &nbsp;{' '}
        {formatCoord(activeHome.lon, '东经', '西经')}
      </div>
      <button
        type="button"
        aria-label="复位星球"
        onClick={() => reset.current()}
        className={`${hud} right-3 top-3 grid size-8 place-items-center transition-colors hover:border-[#91dfff]/60 hover:bg-[#142e4d] focus-visible:outline-[#91dfff]! sm:right-5 sm:top-5`}
      >
        <RotateCcw size={15} />
      </button>
      <span
        className={`${hud} pointer-events-none bottom-3 left-3 flex items-center gap-2 px-3 py-1.5 text-xs sm:bottom-5 sm:left-5`}
      >
        <Hand size={13} />
        拖动旋转 · 悬停或轻触查看城市
      </span>
      <div
        hidden
        ref={tooltip}
        className={`${glass} pointer-events-none left-0 top-0 w-44 whitespace-pre-line rounded-xl bg-[#061126]/90 px-3 py-2 text-xs leading-5 shadow-lg will-change-transform`}
      />
    </div>
  );
}

export function VisitorGlobe() {
  const { onlineCount, locations, connected, lastPing, sendPing } = usePresence();
  const [data, setData] = useState<VisitorGlobeData | null>(
    () => api.readCachedVisitorGlobe?.() ?? null
  );
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    let active = true;
    const load = (silent: boolean) =>
      api
        .getVisitorGlobe({ silent })
        .then((result) => {
          if (active) {
            setData(result);
            setFailed(false);
          }
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    void load(Boolean(api.readCachedVisitorGlobe?.()));
    const timer = setInterval(() => {
      if (!document.hidden) void load(true);
    }, 61000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(''), 2100);
    return () => clearTimeout(timer);
  }, [status]);

  return (
    <section className="lab-split">
      <GlobeCanvas data={data} />
      <div className="lab-panel flex min-w-0 flex-col gap-5 border border-line bg-surface p-4 sm:p-6">
        <div>
          <div className="font-mono text-xs tracking-[0.14em] text-ink-dim">访客雷达</div>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">访客星球</h2>
        </div>
        <div className="flex justify-between gap-2 border-y border-line py-4">
          {[
            [data?.points.length, '城市'],
            [data?.uniqueIps, '访客数量'],
            [data?.totalVisits, '访问次数'],
          ].map(([n, label]) => (
            <div key={label} className="min-w-0">
              <strong className="block break-words font-mono text-base text-ink sm:text-lg">
                {n?.toLocaleString() ?? '—'}
              </strong>
              <span className="text-xs text-ink-muted">{label}</span>
            </div>
          ))}
        </div>
        <p className="text-xs leading-5 text-ink-muted">
          {failed
            ? '分布读取失败，稍后自动重试。'
            : !data?.points.length && data
              ? '暂时没有可定位的公开访问。'
              : `仅统计可定位的公网访问，位置按城市或地区聚合。亮线连接访问最频繁的 64 个城市与${data?.home?.city || home.city}。`}
        </p>
        <div className="flex items-center gap-2 text-sm">
          <Radio size={17} className={connected ? 'text-status-open' : 'text-ink-dim'} />
          {connected ? `${onlineCount} 人同频` : '正在连接观测站…'}
        </div>
        <div className="flex max-h-32 flex-wrap gap-2 overflow-auto empty:hidden">
          {locations.map(({ label, count }) => (
            <span
              key={label}
              className="lab-chip border border-line bg-surface-2 px-2 py-1 text-xs text-ink-body"
            >
              {label} · {count}
            </span>
          ))}
        </div>
        <div className="mt-auto text-xs text-ink-muted" aria-live="polite">
          {lastPing ? '✦ 最近的脉冲来自 ' + lastPing.label : '等待第一束星光…'}
        </div>
        <button
          className="primary bg-accent text-accent-ink"
          disabled={!!status}
          onClick={async () => {
            setStatus('正在发送…');
            try {
              await sendPing(0.15 + Math.random() * 0.7, 0.2 + Math.random() * 0.6);
              setStatus('✦ 脉冲已发送');
            } catch (e) {
              setStatus(e instanceof Error ? e.message : '发送失败');
            }
          }}
        >
          {status || '发送星光脉冲'}
        </button>
      </div>
    </section>
  );
}
