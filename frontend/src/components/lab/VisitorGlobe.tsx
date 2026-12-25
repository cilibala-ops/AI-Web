import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Radio, RotateCcw } from 'lucide-react';
import { api, type GlobePoint, type VisitorGlobeData } from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { usePresence } from '../../lib/presence';
import { arc, geometry, vector, type Vector } from './globeGeometry';

const home = { city: '上海', country: '中国', lat: 31.2304, lon: 121.4737, visits: 0, uniqueIps: 0 };
const normalize = (city: string) => city.replace(/市$/, '').toLowerCase();
const formatCoord = (value: number, pos: string, neg: string) =>
  `${Math.abs(value).toFixed(2)}° ${value >= 0 ? pos : neg}`;
let cachedGlobeData: VisitorGlobeData | null = null;

function buildSceneData(data: VisitorGlobeData | null) {
  const base = data?.home ?? home;
  const origin = vector(base.lat, base.lon);
  const cities = (data?.points ?? []).map(point => ({ point, v: vector(point.lat, point.lon), label: normalize(point.city) }));
  const arcs = cities.slice(0, 64).map(({ v }) => arc(v, origin));
  return { base, origin, cities, arcs };
}

function globePalette() {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    ocean: token('--bg'), grid: token('--line'), dots: token('--ink-dim'),
    accent: token('--accent'), glow: token('--accent-soft'), ink: token('--ink'),
    home: token('--gold') || token('--accent'), live: token('--status-open'),
  };
}

function GlobeCanvas({ data }: { data: VisitorGlobeData | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const { locations, lastPing } = usePresence();
  const live = useRef(new Set<string>());
  const seenPing = useRef(lastPing?.id);
  const pulse = useRef({ label: '', start: -5000 });
  const reset = useRef(() => {});
  const { themeId } = useTheme();
  const palette = useRef<ReturnType<typeof globePalette> | null>(null);
  const scene = useRef(buildSceneData(data));
  const repaint = useRef(() => {});
  // Switching skins only repaints the current view, preserving the drag and animation loop.
  useLayoutEffect(() => {
    palette.current = globePalette();
    repaint.current();
  }, [themeId]);
  useEffect(() => {
    scene.current = buildSceneData(data);
    repaint.current();
  }, [data]);
  useEffect(() => { live.current = new Set(locations.map(p => normalize(p.label))); }, [locations]);
  useEffect(() => {
    if (!lastPing || seenPing.current === lastPing.id) return;
    seenPing.current = lastPing.id;
    pulse.current = { label: normalize(lastPing.label), start: performance.now() };
  }, [lastPing]);

  const view = useRef({ yaw: 1.76, pitch: .45 });
  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext('2d')!;
    const hint = tooltip.current!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const { dots, grid } = geometry();
    let width = 0, height = 0, radius = 0, vx = 0, vy = 0;
    let { yaw, pitch } = view.current;
    let x = -100, y = -100, drag = false, hover = false, frame = 0, previous = 0;
    reset.current = () => { yaw = 1.76; pitch = .45; vx = vy = 0; render(performance.now()); };

    function render(now: number, advance = false) {
      if (!radius || !palette.current) return;
      const colors = palette.current;
      const { base, origin, cities, arcs } = scene.current;
      if (advance) {
        const dt = previous ? Math.min(2, (now - previous) / 33) : 1;
        previous = now;
        if (!drag && !reduced.matches && !hover) {
          yaw += (vx + .0019) * dt;
          pitch = Math.max(-1.5, Math.min(1.5, pitch + vy * dt));
          vx *= .91 ** dt; vy *= .91 ** dt;
        }
      }
      const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
      let u = 0, v = 0;
      function project([a, b, c]: Vector) {
        const z = a * sy + c * cy;
        u = radius * (a * cy - c * sy);
        v = radius * (z * sp - b * cp);
        return z * cp + b * sp >= 0;
      }
      function circle(cx: number, cyPos: number, r: number, color: string, ring = false) {
        ctx.beginPath(); ctx.arc(cx, cyPos, r, 0, 2 * Math.PI);
        if (ring) { ctx.strokeStyle = color; ctx.stroke(); }
        else { ctx.fillStyle = color; ctx.fill(); }
      }
      ctx.clearRect(-width / 2, -height / 2, width, height);
      ctx.shadowColor = colors.glow; ctx.shadowBlur = 34;
      circle(0, 0, radius, colors.ocean);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = .5;
      circle(0, 0, radius, colors.accent, true);
      ctx.globalAlpha = 1;
      const age = now - pulse.current.start;
      if (!reduced.matches && age < 1800) {
        ctx.globalAlpha = 1 - age / 1800;
        circle(0, 0, radius * (1 + age / 8500), colors.accent, true);
        ctx.globalAlpha = 1;
      }
      for (const [i, paths] of [grid, arcs].entries()) {
        ctx.beginPath();
        for (const path of paths) {
          let active = false;
          for (const point of path) {
            const visible = project(point) || u*u + v*v > radius*radius;
            if (visible) active ? ctx.lineTo(u, v) : ctx.moveTo(u, v);
            active = visible;
          }
        }
        ctx.shadowBlur = i ? 6 : 0;
        ctx.globalAlpha = i ? .75 : .65;
        ctx.strokeStyle = i ? colors.accent : colors.grid;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      dots.forEach((group, i) => {
        ctx.globalAlpha = i ? .62 : .42;
        ctx.fillStyle = i ? colors.accent : colors.dots;
        const d = Math.min(2.6, radius / 85) * (i ? 1 : .62);
        for (const point of group) if (project(point)) ctx.fillRect(u - d/2, v - d/2, d, d);
      });
      ctx.globalAlpha = 1;
      let nearest = 15;
      hover = false;
      function marker(point: GlobePoint, label: string, baseMarker = false) {
        const ping = age < 2000 && pulse.current.label === label;
        const online = live.current.has(label);
        const color = baseMarker ? colors.home : online || ping ? colors.live : colors.ink;
        const r = baseMarker ? 4.4 : Math.min(5, 2 + Math.log10(point.visits + 1));
        circle(u, v, r + 1.5, colors.ocean);
        ctx.shadowBlur = 6; ctx.shadowColor = colors.glow;
        circle(u, v, r, color);
        ctx.shadowBlur = 0;
        if (baseMarker || online || ping) {
          const t = reduced.matches ? .4 : (ping ? age : now) % 1500 / 1500;
          ctx.globalAlpha = 1 - t;
          circle(u, v, r + 3 + t * 18, color, true);
          ctx.globalAlpha = 1;
        }
        if (baseMarker) {
          ctx.fillStyle = color; ctx.font = '11px monospace';
          const text = `${point.city} · HOME`;
          const left = Math.max(8 - width / 2, Math.min(u - 36, width / 2 - ctx.measureText(text).width - 8));
          ctx.lineWidth = 3;
          ctx.strokeStyle = colors.ocean;
          ctx.strokeText(text, left, v - 15);
          ctx.lineWidth = 1;
          ctx.fillText(text, left, v - 15);
        }
        const distance = Math.hypot(x - width / 2 - u, y - height / 2 - v);
        if (distance < nearest && !drag) {
          nearest = distance;
          hover = true;
          hint.style.left = Math.max(6, Math.min(x + 12, width - 184)) + 'px';
          hint.style.top = Math.max(8, y - 70) + 'px';
          hint.textContent = [point.country, point.city].filter(Boolean).join(' · ') + '\n' +
            (baseMarker ? '观测站' : `${point.visits} 次访问 · ${point.uniqueIps} 位访客`) + (online ? ' · 在线' : '');
        }
      }
      for (const item of cities) if (project(item.v)) marker(item.point, item.label);
      if (project(origin)) marker(base, normalize(base.city), true);
      hint.hidden = !hover;
    }

    repaint.current = () => render(performance.now());

    function resize() {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const nextWidth = el.clientWidth;
      const nextHeight = el.clientHeight;
      if (!nextWidth || !nextHeight) return;
      const pixelW = Math.round(nextWidth * ratio);
      const pixelH = Math.round(nextHeight * ratio);
      if (width === nextWidth && height === nextHeight && el.width === pixelW && el.height === pixelH) return;
      width = nextWidth;
      height = nextHeight;
      radius = Math.min(width, height) * .414;
      el.width = pixelW;
      el.height = pixelH;
      ctx.setTransform(ratio, 0, 0, ratio, width / 2 * ratio, height / 2 * ratio);
      render(performance.now());
    }
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();
    const pointer = (event: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const px = event.clientX - rect.left, py = event.clientY - rect.top;
      if (drag) {
        vx = (x - px) * .006;
        vy = (py - y) * .006;
        yaw += vx;
        pitch = Math.max(-1.5, Math.min(1.5, pitch + vy));
      }
      x = px; y = py;
    };
    el.onpointerdown = event => {
      pointer(event);
      el.setPointerCapture(event.pointerId);
      drag = true;
      vx = vy = 0;
    };
    el.onpointermove = pointer;
    el.onlostpointercapture = event => {
      drag = false;
      if (event.pointerType === 'touch') pointer(event);
    };
    el.onpointerleave = event => { if (!drag && event.pointerType !== 'touch') x = -100; };

    function draw(now: number) {
      frame = requestAnimationFrame(draw);
      if (!radius || now - previous < (reduced.matches && !drag ? 100 : 32)) return;
      render(now, true);
    }
    frame = requestAnimationFrame(draw);
    return () => {
      view.current = { yaw, pitch };
      repaint.current = () => {};
      cancelAnimationFrame(frame);
      observer.disconnect();
      el.onpointerdown = el.onpointermove = el.onlostpointercapture = el.onpointerleave = null;
    };
  }, []);

  const activeHome = data?.home ?? home;
  return (
    <div className="lab-panel relative min-h-[clamp(320px,min(58vh,100vw),600px)] overflow-hidden border border-line bg-surface bg-[radial-gradient(ellipse_at_center,var(--accent-soft),transparent_75%)]">
      <canvas ref={canvas} aria-label="三维访客星球，可拖动旋转" className="absolute inset-0 h-full w-full touch-none cursor-grab active:cursor-grabbing" />
      <div className="pointer-events-none absolute left-4 top-6 font-mono text-[11px] tracking-wider text-ink-muted sm:left-6">{formatCoord(activeHome.lat, 'N', 'S')} &nbsp; {formatCoord(activeHome.lon, 'E', 'W')}</div>
      <button className="choice absolute right-4 top-4" aria-label="复位星球" onClick={() => reset.current()}><RotateCcw size={15} /></button>
      <span className="pointer-events-none absolute bottom-4 left-4 text-xs text-ink-muted sm:bottom-6 sm:left-6">拖动旋转 · 悬停或轻触查看城市</span>
      <div hidden ref={tooltip} className="lab-tooltip pointer-events-none absolute w-44 whitespace-pre-line border border-line-strong bg-bg p-2 text-xs text-ink" />
    </div>
  );
}

export function VisitorGlobe() {
  const { onlineCount, locations, connected, lastPing, sendPing } = usePresence();
  const [data, setData] = useState<VisitorGlobeData | null>(() => cachedGlobeData);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => api.getVisitorGlobe().then(result => {
      cachedGlobeData = result;
      if (active) { setData(result); setFailed(false); }
    }).catch(() => { if (active) setFailed(true); });
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 61000);
    return () => { active = false; clearInterval(timer); };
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
          <div className="font-mono text-xs tracking-[0.14em] text-ink-dim">01 / VISITOR RADAR</div>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">访客星球</h2>
        </div>
        <div className="flex justify-between gap-2 border-y border-line py-4">
          {[[data?.points.length, '城市'], [data?.uniqueIps, '访客数量'], [data?.totalVisits, '访问次数']].map(([n, label]) => (
            <div key={label} className="min-w-0">
              <strong className="block break-words font-mono text-base text-ink sm:text-lg">{n?.toLocaleString() ?? '—'}</strong>
              <span className="text-xs text-ink-muted">{label}</span>
            </div>
          ))}
        </div>
        <p className="text-xs leading-5 text-ink-muted">{failed ? '分布读取失败，稍后自动重试。' : !data?.points.length && data ? '暂时没有可定位的公开访问。' : `仅统计可定位的公网访问，位置按城市或地区聚合。亮线连接访问最频繁的 64 个城市与${data?.home?.city || home.city}。`}</p>
        <div className="flex items-center gap-2 text-sm"><Radio size={17} className={connected ? 'text-status-open' : 'text-ink-dim'} />{connected ? `${onlineCount} 人同频` : '正在连接观测站…'}</div>
        <div className="flex max-h-32 flex-wrap gap-2 overflow-auto empty:hidden">
          {locations.map(({ label, count }) => <span key={label} className="lab-chip border border-line bg-surface-2 px-2 py-1 text-xs text-ink-body">{label} · {count}</span>)}
        </div>
        <div className="mt-auto text-xs text-ink-muted" aria-live="polite">{lastPing ? '✦ 最近的脉冲来自 ' + lastPing.label : '等待第一束星光…'}</div>
        <button className="primary bg-accent text-accent-ink" disabled={!!status} onClick={async () => {
          setStatus('正在发送…');
          try { await sendPing(.15 + Math.random() * .7, .2 + Math.random() * .6); setStatus('✦ 脉冲已发送'); }
          catch (e) { setStatus(e instanceof Error ? e.message : '发送失败'); }
        }}>{status || '发送星光脉冲 (Ping)'}</button>
      </div>
    </section>
  );
}
