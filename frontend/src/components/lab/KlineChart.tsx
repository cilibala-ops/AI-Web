import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BlindBar } from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { movingAverage, pct, type replay } from './klineEngine';

const periods = [5, 20, 60];
const gutter = 49;
const dayLabel = (day: number) => 'T' + (day > 0 ? '+' : '') + day;

interface ChartPalette {
  gain: string;
  loss: string;
  muted: string;
  line: string;
  accent: string;
}

export function KlineChart({
  allBars,
  visibleCount,
  warmupCount,
  account,
  dates,
}: {
  allBars: BlindBar[];
  visibleCount: number;
  warmupCount: number;
  account: ReturnType<typeof replay>;
  dates?: string[];
}) {
  const { theme } = useTheme();
  const canvas = useRef<HTMLCanvasElement>(null);
  const crosshairRef = useRef<HTMLDivElement>(null);
  const vLineRef = useRef<HTMLDivElement>(null);
  const hLineRef = useRef<HTMLDivElement>(null);
  const paletteRef = useRef<ChartPalette>({
    gain: '#22c55e',
    loss: '#ef4444',
    muted: '#94a3b8',
    line: '#334155',
    accent: '#38bdf8',
  });
  const rectRef = useRef<DOMRect | null>(null);
  const rafRef = useRef(0);
  const pendingPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const hoverIndexRef = useRef<number | null>(null);
  const visibleCountRef = useRef(visibleCount);
  visibleCountRef.current = visibleCount;

  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [enabled, toggle] = useState([true, true, true]);

  // MA is strictly trailing/causal, so precompute once per session for all bars.
  const averages = useMemo(
    () => periods.map((period) => movingAverage(allBars, period)),
    [allBars]
  );
  const colors =
    theme.mode === 'light' ? ['#ab6500', '#2266bd', '#9339b1'] : ['#ffd27d', '#78bfff', '#d69eff'];

  const count = Math.max(1, Math.min(visibleCount, allBars.length));
  const activeHover = hoverIndex != null && hoverIndex < count ? hoverIndex : null;
  const index = activeHover ?? count - 1;
  const bar = allBars[index];
  const change = index ? bar.close / allBars[index - 1].close - 1 : null;
  const label = (i: number) => dates?.[i] ?? dayLabel(i - warmupCount + 1);

  const drawRef = useRef<() => void>(() => {});
  drawRef.current = () => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (w <= gutter || h <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (el.width !== targetW || el.height !== targetH) {
      el.width = targetW;
      el.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const { gain, loss, muted, line, accent } = paletteRef.current;
    const right = w - gutter;
    const top = 22;
    const bottom = h - 101;
    const step = right / count;
    const x = (i: number) => (i + 0.5) * step;

    let high = account.avgCost ?? -Infinity;
    let low = account.avgCost ?? Infinity;
    let maxVolume = 1;
    for (let i = 0; i < count; i++) {
      const b = allBars[i];
      if (b.high > high) high = b.high;
      if (b.low < low) low = b.low;
      if (b.volume > maxVolume) maxVolume = b.volume;
    }
    const span = Math.max(high - low, 0.01);
    const y = (price: number) => top + ((high - price) / span) * (bottom - top);

    const rule = (x1: number, y1: number, x2: number, y2: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };

    ctx.lineWidth = 1;
    ctx.font = '11px ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = muted;
    for (let j = 0; j <= 4; j++) {
      const price = high - (span * j) / 4;
      const py = y(price);
      rule(0, py, right, py, line);
      ctx.fillText(price.toFixed(2), w, py + 4, gutter - 3);
    }
    rule(0, bottom + 22, w, bottom + 22, line);
    ctx.fillText('成交量', w, bottom + 40);
    ctx.textAlign = 'left';
    ctx.fillText(label(0), 0, h - 3);
    ctx.textAlign = 'right';
    ctx.fillText(label(count - 1), right, h - 3);

    if (count > warmupCount) {
      const start = x(warmupCount - 1);
      ctx.setLineDash([2, 4]);
      rule(start, 0, start, h - 20, muted);
      ctx.setLineDash([]);
      if (start > 90 && start < right - 90) {
        ctx.textAlign = 'center';
        ctx.fillText('T0', start, h - 3);
      }
    }

    const body = Math.max(1, step * 0.64);
    const halfBody = body / 2;
    for (let i = 0; i < count; i++) {
      const b = allBars[i];
      const cx = x(i);
      const color = b.close === b.open ? muted : b.close > b.open ? gain : loss;
      rule(cx, y(b.high), cx, y(b.low), color);
      ctx.fillStyle = color;
      const yOpen = y(b.open);
      const yClose = y(b.close);
      ctx.fillRect(
        cx - halfBody,
        Math.min(yOpen, yClose),
        body,
        Math.max(1, Math.abs(yOpen - yClose))
      );
      ctx.globalAlpha = 0.65;
      ctx.fillRect(cx - halfBody, h - 23, body, (-51 * b.volume) / maxVolume);
      ctx.globalAlpha = 1;
    }

    for (let j = 0; j < averages.length; j++) {
      if (!enabled[j]) continue;
      const ma = averages[j];
      ctx.strokeStyle = colors[j];
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < count; i++) {
        const price = ma[i];
        if (price != null) {
          const px = x(i);
          const py = y(price);
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
      }
      ctx.stroke();
    }

    ctx.lineWidth = 1;
    if (account.avgCost != null) {
      ctx.setLineDash([6, 4]);
      rule(0, y(account.avgCost), right, y(account.avgCost), accent);
      ctx.setLineDash([]);
    }

    ctx.font = 'bold 12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < account.markers.length; i++) {
      const m = account.markers[i];
      if (m.barIdx >= count) continue;
      const buy = m.type === 'buy';
      const b = allBars[m.barIdx];
      ctx.fillStyle = buy ? gain : loss;
      ctx.fillText(buy ? 'B' : 'S', x(m.barIdx), buy ? y(b.low) + 15 : y(b.high) - 6);
    }
  };

  // Refresh cached CSS palette only when theme changes.
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const css = getComputedStyle(el);
    const read = (key: string, fallback: string) =>
      css.getPropertyValue('--' + key).trim() || fallback;
    paletteRef.current = {
      gain: read('gain', '#22c55e'),
      loss: read('loss', '#ef4444'),
      muted: read('ink-muted', '#94a3b8'),
      line: read('line', '#334155'),
      accent: read('accent', '#38bdf8'),
    };
  }, [theme]);

  // Persistent ResizeObserver mounted once per chart lifecycle.
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onResize = () => {
      rectRef.current = el.getBoundingClientRect();
      drawRef.current();
    };
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(onResize);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Synchronous redraw whenever chart data or toggles change (zero observer churn).
  useLayoutEffect(() => {
    drawRef.current();
    // Keep vertical crosshair aligned if new bars arrive while pointer rests on canvas.
    if (hoverIndexRef.current != null && vLineRef.current && rectRef.current) {
      const plotWidth = rectRef.current.width - gutter;
      if (plotWidth > 0) {
        const clamped = Math.min(hoverIndexRef.current, count - 1);
        const vx = ((clamped + 0.5) * plotWidth) / count;
        vLineRef.current.style.transform = `translate3d(${vx}px, 0, 0)`;
      }
    }
  }, [allBars, count, warmupCount, account, enabled, theme, dates]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  function clearHover() {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    pendingPointerRef.current = null;
    if (crosshairRef.current) crosshairRef.current.style.opacity = '0';
    if (hoverIndexRef.current !== null) {
      hoverIndexRef.current = null;
      setHoverIndex(null);
    }
  }

  function flushPointer() {
    rafRef.current = 0;
    const pt = pendingPointerRef.current;
    const el = canvas.current;
    if (!pt || !el) return;
    // Read rect once per rAF before any style writes so scrolling never desyncs crosshair.
    const rect = el.getBoundingClientRect();
    rectRef.current = rect;
    const plotWidth = rect.width - gutter;
    const len = visibleCountRef.current;
    if (plotWidth <= 0 || len <= 0) return;

    const rawIdx = Math.floor(((pt.clientX - rect.left) * len) / plotWidth);
    const nextIdx = Math.max(0, Math.min(len - 1, rawIdx));
    const y = Math.max(0, Math.min(rect.height, pt.clientY - rect.top));
    const vx = ((nextIdx + 0.5) * plotWidth) / len;

    if (crosshairRef.current) crosshairRef.current.style.opacity = '1';
    if (vLineRef.current) vLineRef.current.style.transform = `translate3d(${vx}px, 0, 0)`;
    if (hLineRef.current) hLineRef.current.style.transform = `translate3d(0, ${y}px, 0)`;

    if (hoverIndexRef.current !== nextIdx) {
      hoverIndexRef.current = nextIdx;
      setHoverIndex(nextIdx);
    }
  }

  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-3 font-mono text-xs">
        {periods.map((period, i) => (
          <button
            key={period}
            aria-pressed={enabled[i]}
            onClick={() => toggle(enabled.map((v, j) => (i === j ? !v : v)))}
            style={{ color: enabled[i] ? colors[i] : 'var(--ink-dim)' }}
          >
            {enabled[i] ? '●' : '○'} MA{period}{' '}
            {enabled[i] && (averages[i][index]?.toFixed(2) ?? '—')}
          </button>
        ))}
        {account.avgCost != null && (
          <span className="text-accent">┄ 成本 {account.avgCost.toFixed(2)}</span>
        )}
      </div>
      <div className="relative">
        <canvas
          ref={canvas}
          className="block h-[clamp(280px,38vh,410px)] w-full touch-pan-y cursor-crosshair"
          role="img"
          aria-label={label(index) + ' 日线，收盘 ' + bar.close.toFixed(2)}
          onPointerEnter={(e) => {
            rectRef.current = e.currentTarget.getBoundingClientRect();
          }}
          onPointerLeave={clearHover}
          onPointerCancel={clearHover}
          onPointerMove={(e) => {
            pendingPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
            if (!rafRef.current) {
              rafRef.current = requestAnimationFrame(flushPointer);
            }
          }}
        />
        <div
          ref={crosshairRef}
          className="pointer-events-none absolute inset-0"
          style={{ right: gutter, opacity: 0 }}
        >
          <div
            ref={vLineRef}
            className="absolute top-0 bottom-5 left-0 border-l border-dashed border-ink-muted will-change-transform"
          />
          <div
            ref={hLineRef}
            className="absolute top-0 inset-x-0 border-t border-dashed border-ink-muted will-change-transform"
          />
        </div>
        {activeHover != null && (
          <div
            className={
              'lab-tooltip pointer-events-none absolute top-2 border border-line bg-surface p-3 font-mono text-xs leading-5 ' +
              (index < count / 2 ? 'right-0' : 'left-0')
            }
          >
            <strong>{label(index)}</strong>
            <div>
              开 {bar.open.toFixed(2)}　高 {bar.high.toFixed(2)}
            </div>
            <div>
              收 {bar.close.toFixed(2)}　低 {bar.low.toFixed(2)}
            </div>
            <div>日涨跌幅 {change == null ? '—' : pct(change)}</div>
            <div>成交量 {Math.round(bar.volume).toLocaleString()}</div>
          </div>
        )}
      </div>
    </div>
  );
}
