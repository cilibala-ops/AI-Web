import { Copy, Orbit, Upload } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { LabRange } from './LabRange';
import { buildLiquidDisplacementMap } from './liquidGlassMath';

const presets = [
  { name: 'iOS 27 胶囊', scale: 32, bevel: 24, radius: 76, blur: 5, saturate: 155, sheen: 48 },
  { name: '虫洞卡片', scale: 12, bevel: 16, radius: 26, blur: 12, saturate: 125, sheen: 32 },
  { name: '极简冰晶', scale: 8, bevel: 8, radius: 12, blur: 18, saturate: 90, sheen: 18 },
];
const controls = [
  ['scale', '折射强度', 0, 80, 'px'],
  ['bevel', '倒角宽度', 1, 50, 'px'],
  ['radius', '圆角', 4, 76, 'px'],
  ['blur', '模糊', 0, 30, 'px'],
  ['saturate', '饱和度', 0, 250, '%'],
  ['sheen', '高光强度', 0, 100, '%'],
] as const;
const backgrounds = [
  [
    '深空星云',
    'radial-gradient(ellipse at 24% 64%, #f5a584, transparent 22%), radial-gradient(ellipse at 75% 32%, #5889ff, transparent 32%), linear-gradient(150deg,#030817 17%,#482675 43%,#f786c0 51%,#3947a6 56%,#080c25 79%)',
  ],
  ['高对比网格', 'repeating-conic-gradient(#192039 0 25%,#e4ecff 0 50%) center / 64px 64px'],
  [
    '极光渐变',
    'repeating-linear-gradient(115deg,#061935 0%, #147086 15%,#7dffce 21%,#167dad 26%,#403aaa 39%,#101b44 50%)',
  ],
];

const Orbits = memo(function Orbits() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox="0 0 720 500"
      preserveAspectRatio="xMidYMid slice"
    >
      {Array.from({ length: 200 }, (_, i) => (
        <circle
          key={i}
          cx={(Math.sin(i * 48) + 1) * 360}
          cy={(i * 131.3) % 500}
          r={i % 11 ? 0.7 : 1.65}
          fill="white"
          opacity={0.3 + (i % 6) / 10}
        />
      ))}
      <g transform="rotate(-28 360 250)" fill="none" stroke="#ffecd9">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <ellipse
            key={i}
            cx="360"
            cy="250"
            rx={290 + i * 22}
            ry={56 + i * i * 6}
            opacity={0.8 - i / 10}
          />
        ))}
        <circle cx="48" cy="250" r="9" fill="#ffe7b0" />
        <circle cx="694" cy="250" r="4" fill="white" />
      </g>
    </svg>
  );
});

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export function LiquidGlassStudio() {
  const [settings, set] = useState(presets[0]);
  const { radius, bevel, blur, scale, saturate, sheen } = settings;
  const [backdrop, choose] = useState(0);
  const [photo, setPhoto] = useState('');
  const [status, setStatus] = useState('');
  const [width, setWidth] = useState(350);
  const [mapGeom, setMapGeom] = useState(() => ({
    width: 350,
    radius: presets[0].radius,
    bevel: presets[0].bevel,
  }));

  const stageRef = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const grip = useRef({ x: 0, y: 0 });
  const posRatio = useRef({ px: 0.5, py: 0.5 });
  const layoutRef = useRef({
    stageLeft: 0,
    stageTop: 0,
    availW: 0,
    availH: 0,
    lensW: 350,
    lensH: 152,
  });
  const rafRef = useRef(0);
  const pendingMoveRef = useRef<{ clientX: number; clientY: number; dragging: boolean } | null>(
    null
  );

  const applyTransform = () => {
    const el = lens.current;
    if (!el) return;
    const { availW, availH } = layoutRef.current;
    const tx = Math.round(availW * posRatio.current.px);
    const ty = Math.round(availH * posRatio.current.py);
    el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
  };

  const syncLayout = () => {
    const stage = stageRef.current;
    const el = lens.current;
    if (!stage || !el) return;
    const box = stage.getBoundingClientRect();
    const lensW = el.offsetWidth;
    const lensH = el.offsetHeight;
    if (lensW <= 0 || lensH <= 0) return;
    layoutRef.current = {
      stageLeft: box.left,
      stageTop: box.top,
      availW: Math.max(0, box.width - lensW),
      availH: Math.max(0, box.height - lensH),
      lensW,
      lensH,
    };
    setWidth((prev) => (prev === lensW ? prev : lensW));
    applyTransform();
  };

  useEffect(() => {
    const stage = stageRef.current;
    const el = lens.current;
    if (!stage || !el) return;
    syncLayout();
    const obs = new ResizeObserver(syncLayout);
    obs.observe(stage);
    obs.observe(el);
    return () => {
      obs.disconnect();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo);
    },
    [photo]
  );
  useEffect(() => {
    const timer = setTimeout(() => setStatus(''), 2200);
    return () => clearTimeout(timer);
  }, [status]);

  // Coalesce rapid radius/bevel slider scrubs so PNG displacement encoding stays smooth.
  useEffect(() => {
    if (mapGeom.width === width && mapGeom.radius === radius && mapGeom.bevel === bevel) return;
    const timer = window.setTimeout(() => {
      setMapGeom({ width, radius, bevel });
    }, 45);
    return () => window.clearTimeout(timer);
  }, [width, radius, bevel, mapGeom.width, mapGeom.radius, mapGeom.bevel]);

  const map = useMemo(
    () =>
      buildLiquidDisplacementMap(
        mapGeom.width,
        152,
        Math.min(mapGeom.radius, mapGeom.width / 2),
        mapGeom.bevel
      ),
    [mapGeom.width, mapGeom.radius, mapGeom.bevel]
  );

  const diffusion = `blur(${blur}px) saturate(${saturate}%)`;
  const filter = `${diffusion} url(#studio-lens)`;
  const surface = `radial-gradient(ellipse at var(--mx,25%) var(--my,0%),rgb(255 255 255 / ${sheen}%),transparent 64%),#b7d7ff22`;
  const shadow = 'inset 0 1px 1px #ffffffbb, inset 0 -2px 6px #ffffff66, 0 18px 55px #0004';

  const flushMove = () => {
    rafRef.current = 0;
    const mv = pendingMoveRef.current;
    const el = lens.current;
    if (!mv || !el) return;

    const { stageLeft, stageTop, availW, availH } = layoutRef.current;
    if (mv.dragging) {
      const px = availW > 0 ? clamp01((mv.clientX - stageLeft - grip.current.x) / availW) : 0.5;
      const py = availH > 0 ? clamp01((mv.clientY - stageTop - grip.current.y) / availH) : 0.5;
      posRatio.current = { px, py };
      applyTransform();
      el.style.setProperty('--mx', `${Math.round(grip.current.x)}px`);
      el.style.setProperty('--my', `${Math.round(grip.current.y)}px`);
      return;
    }

    const tx = availW * posRatio.current.px;
    const ty = availH * posRatio.current.py;
    el.style.setProperty('--mx', `${Math.round(mv.clientX - stageLeft - tx)}px`);
    el.style.setProperty('--my', `${Math.round(mv.clientY - stageTop - ty)}px`);
  };

  async function copy() {
    const exactMap = buildLiquidDisplacementMap(width, 152, Math.min(radius, width / 2), bevel);
    const code = `<svg width="0" height="0" aria-hidden="true" style="position:absolute">
  <defs><filter id="studio-lens" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feImage href="${exactMap}" preserveAspectRatio="none" result="map"/>
    <feDisplacementMap in="SourceGraphic" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G"/>
  </filter></defs>
</svg>
<style>
.liquid-glass {
  width: ${width}px;
  height: 152px;
  border-radius: ${radius}px;
  background: ${surface};
  box-shadow: ${shadow};
  -webkit-backdrop-filter: ${diffusion};
  backdrop-filter: ${diffusion};
  backdrop-filter: ${filter};
}
</style>
<div class="liquid-glass"></div>`;
    try {
      await navigator.clipboard.writeText(code);
      setStatus('已复制样式代码');
    } catch {
      const area = document.createElement('textarea');
      area.value = code;
      document.body.append(area);
      area.select();
      setStatus(document.execCommand('copy') ? '已复制样式代码' : '请允许访问剪贴板');
      area.remove();
    }
  }

  return (
    <section className="lab-split">
      <div className="flex min-w-0 flex-col">
        <div
          ref={stageRef}
          className="lab-panel relative min-h-[clamp(320px,min(52vh,100vw),540px)] flex-1 overflow-hidden border border-line bg-surface text-white"
        >
          <div
            className="absolute inset-0"
            style={{
              background:
                backdrop === 3 ? `url("${photo}") center / cover` : backgrounds[backdrop][1],
            }}
          />
          {backdrop === 0 && <Orbits />}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-between bg-linear-to-b from-black/65 to-transparent p-4 font-mono text-[11px] tracking-wider sm:p-6">
            <span>光学实验</span>
            <span>{width} × 152</span>
          </div>
          <svg width="0" height="0" aria-hidden="true">
            <defs>
              <filter
                id="studio-lens"
                x="0%"
                y="0%"
                width="100%"
                height="100%"
                colorInterpolationFilters="sRGB"
              >
                <feImage href={map} result="map" preserveAspectRatio="none" />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="map"
                  scale={scale}
                  xChannelSelector="R"
                  yChannelSelector="G"
                />
              </filter>
            </defs>
          </svg>
          <div
            ref={lens}
            className="absolute top-0 left-0 flex h-[152px] w-[min(86%,350px)] touch-none select-none items-center justify-center gap-4 will-change-transform [text-shadow:0_2px_8px_#0006] cursor-grab active:cursor-grabbing"
            style={{
              borderRadius: radius,
              WebkitBackdropFilter: diffusion,
              backdropFilter: CSS.supports('backdrop-filter', filter) ? filter : diffusion,
              background: surface,
              boxShadow: shadow,
            }}
            onPointerEnter={() => {
              syncLayout();
            }}
            onPointerDown={(e) => {
              syncLayout();
              const rect = e.currentTarget.getBoundingClientRect();
              grip.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              pendingMoveRef.current = {
                clientX: e.clientX,
                clientY: e.clientY,
                dragging: e.currentTarget.hasPointerCapture(e.pointerId),
              };
              if (!rafRef.current) {
                rafRef.current = requestAnimationFrame(flushMove);
              }
            }}
          >
            <Orbit size={42} strokeWidth={1.25} />
            <div>
              <div className="text-xl font-semibold tracking-tight">液态玻璃</div>
              <div className="mt-1 font-mono text-[10px] tracking-[.22em]">观测站实验室</div>
            </div>
          </div>
          <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 to-transparent p-4 text-xs sm:p-6">
            拖动镜片 · 移动光标查看高光
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {backgrounds.map(([name], i) => (
            <button
              key={name}
              className="choice"
              aria-pressed={backdrop === i}
              onClick={() => choose(i)}
            >
              {name}
            </button>
          ))}
          <button
            className="choice inline-flex items-center gap-2"
            aria-pressed={backdrop === 3}
            onClick={() => file.current?.click()}
          >
            <Upload size={14} />
            本地上传预览图
          </button>
          <input
            type="file"
            hidden
            ref={file}
            accept="image/*"
            onChange={(e) => {
              const img = e.target.files?.[0];
              if (img) {
                setPhoto(URL.createObjectURL(img));
                choose(3);
              }
              e.target.value = '';
            }}
          />
        </div>
        <p className="mt-3 text-xs leading-5 text-ink-dim">
          图片仅在本机预览。建议使用 Chrome / Edge 浏览器查看完整折射效果。
        </p>
      </div>
      <div className="lab-panel flex min-w-0 flex-col border border-line bg-surface p-4 sm:p-6">
        <div className="font-mono text-[11px] tracking-wider text-ink-dim sm:text-xs sm:tracking-[0.14em]">
          液态玻璃工坊
        </div>
        <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">iOS 27 液态玻璃</h2>
        <div className="my-5 flex flex-wrap gap-2">
          {presets.map((p) => (
            <button
              key={p.name}
              className="choice"
              aria-pressed={settings.name === p.name}
              onClick={() => {
                set(p);
                setMapGeom({ width, radius: p.radius, bevel: p.bevel });
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
        {controls.map(([key, label, min, max, unit]) => (
          <label key={key} className="mb-3 flex flex-col gap-1 text-xs">
            <span className="flex justify-between">
              {label}
              <span className="font-mono text-accent">
                {settings[key]} {unit}
              </span>
            </span>
            <LabRange
              min={min}
              max={max}
              value={settings[key]}
              valueText={`${settings[key]} ${unit}`}
              onChange={(value) => set({ ...settings, [key]: value, name: '' })}
            />
          </label>
        ))}
        <button className="primary mt-auto w-full bg-accent text-accent-ink" onClick={copy}>
          <Copy size={15} />
          {status || '复制样式代码'}
        </button>
      </div>
    </section>
  );
}
