import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KlineSession } from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { movingAverage, pct, type replay } from './klineEngine';

const periods = [5, 20, 60];
const gutter = 49;
const dayLabel = (day: number) => 'T' + (day > 0 ? '+' : '') + day;

export function KlineChart({
  game,
  account,
  dates,
}: {
  game: KlineSession;
  account: ReturnType<typeof replay>;
  dates?: string[];
}) {
  const { theme } = useTheme();
  const { bars, warmupCount } = game;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pointer, hover] = useState<{ index: number; y: number } | null>(null);
  const [enabled, toggle] = useState([true, true, true]);
  const averages = useMemo(() => periods.map((period) => movingAverage(bars, period)), [bars]);
  const colors =
    theme.mode === 'light' ? ['#ab6500', '#2266bd', '#9339b1'] : ['#ffd27d', '#78bfff', '#d69eff'];
  const index = pointer?.index ?? bars.length - 1;
  const bar = bars[index];
  const change = index ? bar.close / bars[index - 1].close - 1 : null;
  const label = (i: number) => dates?.[i] ?? dayLabel(i - warmupCount + 1);

  useLayoutEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    function draw(c: CanvasRenderingContext2D) {
      const w = el.clientWidth,
        h = el.clientHeight;
      if (w <= gutter || !h) return;
      const dpr = window.devicePixelRatio || 1;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      c.scale(dpr, dpr);
      const css = getComputedStyle(el);
      const read = (key: string) => css.getPropertyValue('--' + key).trim();
      const gain = read('gain'),
        loss = read('loss'),
        muted = read('ink-muted'),
        line = read('line');
      const right = w - gutter,
        top = 22,
        bottom = h - 101;
      const step = right / bars.length;
      const x = (i: number) => (i + 0.5) * step;
      const high = Math.max(...bars.map((b) => b.high), account.avgCost ?? -Infinity);
      const low = Math.min(...bars.map((b) => b.low), account.avgCost ?? Infinity);
      const span = Math.max(high - low, 0.01);
      const y = (price: number) => top + ((high - price) / span) * (bottom - top);
      const maxVolume = Math.max(...bars.map((b) => b.volume), 1);
      const rule = (x1: number, y1: number, x2: number, y2: number, color: string) => {
        c.strokeStyle = color;
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
        c.stroke();
      };
      c.font = '11px ui-monospace, monospace';
      c.textAlign = 'right';
      c.fillStyle = muted;
      for (let j = 0; j <= 4; j++) {
        const price = high - (span * j) / 4;
        rule(0, y(price), right, y(price), line);
        c.fillText(price.toFixed(2), w, y(price) + 4, gutter - 3);
      }
      rule(0, bottom + 22, w, bottom + 22, line);
      c.fillText('成交量', w, bottom + 40);
      c.textAlign = 'left';
      c.fillText(label(0), 0, h - 3);
      c.textAlign = 'right';
      c.fillText(label(bars.length - 1), right, h - 3);
      if (bars.length > warmupCount) {
        const start = x(warmupCount - 1);
        c.setLineDash([2, 4]);
        rule(start, 0, start, h - 20, muted);
        c.setLineDash([]);
        if (start > 90 && start < right - 90) {
          c.textAlign = 'center';
          c.fillText('T0', start, h - 3);
        }
      }
      const body = Math.max(1, step * 0.64);
      bars.forEach((b, i) => {
        const color = b.close === b.open ? muted : b.close > b.open ? gain : loss;
        rule(x(i), y(b.high), x(i), y(b.low), color);
        c.fillStyle = color;
        c.fillRect(
          x(i) - body / 2,
          y(Math.max(b.open, b.close)),
          body,
          Math.max(1, Math.abs(y(b.open) - y(b.close)))
        );
        c.globalAlpha = 0.65;
        c.fillRect(x(i) - body / 2, h - 23, body, (-51 * b.volume) / maxVolume);
        c.globalAlpha = 1;
      });
      averages.forEach((ma, j) => {
        if (!enabled[j]) return;
        c.strokeStyle = colors[j];
        c.lineWidth = 1.35;
        c.beginPath();
        ma.forEach((price, i) => {
          if (price != null) c.lineTo(x(i), y(price));
        });
        c.stroke();
      });
      c.lineWidth = 1;
      if (account.avgCost != null) {
        c.setLineDash([6, 4]);
        rule(0, y(account.avgCost), right, y(account.avgCost), read('accent'));
        c.setLineDash([]);
      }
      c.font = 'bold 12px ui-monospace, monospace';
      c.textAlign = 'center';
      account.markers.forEach((m) => {
        const buy = m.type === 'buy',
          b = bars[m.barIdx];
        c.fillStyle = buy ? gain : loss;
        c.fillText(buy ? 'B' : 'S', x(m.barIdx), buy ? y(b.low) + 15 : y(b.high) - 6);
      });
    }
    const redraw = () => draw(ctx);
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(redraw);
      observer.observe(el);
      return () => observer.disconnect();
    }
    redraw();
    window.addEventListener('resize', redraw);
    return () => window.removeEventListener('resize', redraw);
  }, [bars, account, enabled, theme, dates]);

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
          onPointerLeave={() => hover(null)}
          onPointerCancel={() => hover(null)}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const plotWidth = rect.width - gutter;
            if (plotWidth <= 0 || bars.length === 0) return;
            const i = Math.floor(((e.clientX - rect.left) * bars.length) / plotWidth);
            hover({ index: Math.max(0, Math.min(bars.length - 1, i)), y: e.clientY - rect.top });
          }}
        />
        {pointer && (
          <div className="pointer-events-none absolute inset-0" style={{ right: gutter }}>
            <div
              className="absolute top-0 bottom-5 border-l border-dashed border-ink-muted"
              style={{ left: ((index + 0.5) / bars.length) * 100 + '%' }}
            />
            <div
              className="absolute inset-x-0 border-t border-dashed border-ink-muted"
              style={{ top: pointer.y }}
            />
          </div>
        )}
        {pointer && (
          <div
            className={
              'lab-tooltip pointer-events-none absolute top-2 border border-line bg-surface p-3 font-mono text-xs leading-5 ' +
              (index < bars.length / 2 ? 'right-0' : 'left-0')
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
