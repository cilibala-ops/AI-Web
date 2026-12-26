import { AlertTriangle, ChevronDown, Info } from 'lucide-react';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import type {
  RadarDateValuePt,
  RadarDivChannelRow,
  RadarFedMove,
  RadarSGSeriesPt,
} from '../../lib/api';

/**
 * Coalesces raw pointer/mouse/touch moves to one React index update per animation frame
 * and avoids reading layout synchronously inside every high-frequency pointer event.
 */
export function useRafIndexHover() {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const rafRef = useRef(0);
  const pendingRef = useRef<{
    clientX: number;
    el: Element;
    resolve: (clientX: number, rect: DOMRect) => number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const schedule = (
    clientX: number,
    el: Element,
    resolve: (clientX: number, rect: DOMRect) => number
  ) => {
    pendingRef.current = { clientX, el, resolve };
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      const job = pendingRef.current;
      if (!job) return;
      const rect = job.el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const idx = job.resolve(job.clientX, rect);
      setHoverIdx((prev) => (prev === idx ? prev : idx));
    });
  };

  const clear = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    pendingRef.current = null;
    setHoverIdx(null);
  };

  return { hoverIdx, setHoverIdx, schedule, clear };
}

export function fmtSigned(v: number | null | undefined, digits = 2, suffix = '%'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v > 0.0001 ? '+' : '';
  return `${sign}${v.toFixed(digits)}${suffix}`;
}

export function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

export function chgTone(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'text-ink-muted';
  if (v > 0.005) return 'text-gain';
  if (v < -0.005) return 'text-loss';
  return 'text-ink-muted';
}

export function calcStaleDays(dateStr?: string): number {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return 0;
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 0;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const diff = Math.round((now.getTime() - parsed.getTime()) / 86400000);
  return Number.isFinite(diff) && diff > 0 ? diff : 0;
}

export function StaleNotice({ dateStr, errorMsg }: { dateStr?: string; errorMsg?: string }) {
  const lag = calcStaleDays(dateStr);
  if (lag <= 4 && !errorMsg) return null;
  const severe = lag >= 10 || Boolean(errorMsg);
  return (
    <div
      className={`mb-5 flex flex-wrap items-center gap-2 rounded-xl border px-4 py-2.5 text-xs ${
        severe
          ? 'border-danger-border bg-danger-bg text-danger'
          : 'border-line-strong bg-surface-2 text-status-limited'
      }`}
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      {dateStr && lag > 4 && (
        <span className="font-mono font-medium">
          数据截止 {dateStr} · 滞后 {lag} 天
        </span>
      )}
      {errorMsg && (
        <span className="truncate opacity-90">
          最近同步异常：{errorMsg}（当前展示最近有效快照）
        </span>
      )}
    </div>
  );
}

export function ModuleShell({
  id,
  indexLabel,
  title,
  subtitle,
  rightSlot,
  staleDate,
  errorMsg,
  methodology,
  children,
}: {
  id: string;
  indexLabel: string;
  title: string;
  subtitle?: string;
  rightSlot?: ReactNode;
  staleDate?: string;
  errorMsg?: string;
  methodology?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20 border-b border-line px-6 py-8 sm:px-10 sm:py-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="font-mono text-xs tracking-[0.18em] text-ink-dim">{indexLabel}</div>
          <h2 className="mt-1.5 text-xl font-semibold tracking-[-0.02em] text-ink sm:text-2xl">
            {title}
          </h2>
          {subtitle && <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{subtitle}</p>}
        </div>
        {rightSlot && <div className="flex flex-wrap items-center gap-2">{rightSlot}</div>}
      </div>

      <StaleNotice dateStr={staleDate} errorMsg={errorMsg} />

      {children}

      {methodology && (
        <details className="group mt-5 overflow-hidden rounded-xl border border-line-subtle bg-surface/60">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-xs text-ink-muted transition-colors hover:text-ink">
            <span className="inline-flex items-center gap-1.5">
              <Info className="h-3.5 w-3.5 text-ink-dim" />
              <span>数据口径与量化算法说明</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-dim transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-1.5 border-t border-line-subtle px-4 py-3.5 text-xs leading-relaxed text-ink-muted">
            {methodology}
          </div>
        </details>
      )}
    </section>
  );
}

/** Segmented percentile track with buy/sell threshold markers. */
export function PercentileGauge({
  pct,
  buyPct,
  sellPct,
  leftLabel,
  rightLabel,
  invertGradient = false,
}: {
  pct: number;
  buyPct: number;
  sellPct: number;
  leftLabel: string;
  rightLabel: string;
  invertGradient?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const gradient = invertGradient
    ? 'linear-gradient(90deg, var(--gain) 0%, var(--status-limited) 45%, var(--loss) 100%)'
    : 'linear-gradient(90deg, var(--loss) 0%, var(--status-limited) 50%, var(--gain) 100%)';

  return (
    <div className="space-y-2">
      <div className="relative h-2.5 w-full overflow-visible rounded-full border border-line bg-surface-2">
        <div className="h-full w-full rounded-full opacity-75" style={{ background: gradient }} />
        <span
          title={`买入参考分位 ${buyPct}%`}
          className="absolute top-[-3px] bottom-[-3px] w-[2px] rounded-full bg-loss"
          style={{ left: `${Math.max(0, Math.min(100, buyPct))}%` }}
        />
        <span
          title={`卖出参考分位 ${sellPct}%`}
          className="absolute top-[-3px] bottom-[-3px] w-[2px] rounded-full bg-gain"
          style={{ left: `${Math.max(0, Math.min(100, sellPct))}%` }}
        />
        <span
          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-bg bg-ink shadow-md"
          style={{ left: `${clamped}%` }}
        />
      </div>
      <div className="flex items-center justify-between font-mono text-xs text-ink-dim">
        <span>{leftLabel}</span>
        <span className="font-semibold text-ink tabular-nums">当前分位 {clamped.toFixed(1)}%</span>
        <span>{rightLabel}</span>
      </div>
    </div>
  );
}

/** Interactive single-line area SVG chart with hover crosshair. */
export function InteractiveAreaChart({
  points,
  color = 'var(--accent)',
  height = 176,
  valueDigits = 3,
  valueSuffix = '',
  referenceLines = [],
  ariaLabel,
}: {
  points: RadarDateValuePt[];
  color?: string;
  height?: number;
  valueDigits?: number;
  valueSuffix?: string;
  referenceLines?: { value: number; label: string; color: string }[];
  ariaLabel: string;
}) {
  const gradId = useId();
  const { hoverIdx, schedule, clear } = useRafIndexHover();

  const W = 640;
  const H = height;
  const padL = 48;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const refSignature = referenceLines.map((r) => `${r.label}:${r.value}`).join('|');

  const geometry = useMemo(() => {
    if (!points || points.length < 2) return null;
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of points) {
      if (p.v < lo) lo = p.v;
      if (p.v > hi) hi = p.v;
    }
    for (const r of referenceLines) {
      if (r.value < lo) lo = r.value;
      if (r.value > hi) hi = r.value;
    }
    const span = hi - lo || 1;
    lo -= span * 0.08;
    hi += span * 0.08;

    const n = points.length;
    const xAt = (i: number) => padL + (innerW * i) / (n - 1);
    const yAt = (v: number) => padT + innerH * (1 - (v - lo) / (hi - lo));

    const lineD = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.v).toFixed(1)}`)
      .join(' ');
    const areaD = `${lineD} L${xAt(n - 1).toFixed(1)},${(padT + innerH).toFixed(1)} L${xAt(0).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;
    const yTicks = [0, 0.5, 1].map((f) => lo + (hi - lo) * f);
    return { lo, hi, n, lineD, areaD, yTicks };
  }, [points, innerW, innerH, refSignature]);

  if (!geometry) {
    return (
      <div className="flex h-36 items-center justify-center rounded-xl border border-line-subtle bg-surface-2/40 font-mono text-xs text-ink-dim">
        暂无走势序列
      </div>
    );
  }

  const { lo, hi, n, lineD, areaD, yTicks } = geometry;
  const xAt = (i: number) => padL + (innerW * i) / (n - 1);
  const yAt = (v: number) => padT + innerH * (1 - (v - lo) / (hi - lo));

  const activeIdx = hoverIdx !== null && hoverIdx < n ? hoverIdx : n - 1;
  const activePt = points[activeIdx];

  const handleMove = (clientX: number, el: SVGSVGElement) => {
    schedule(clientX, el, (cx, rect) => {
      const rel = (cx - rect.left) / (rect.width || 1);
      const ratio = (rel * W - padL) / innerW;
      return Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1))));
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-ink-muted tabular-nums">
        <span>{activePt.d}</span>
        <span className="font-semibold text-ink">
          {activePt.v.toFixed(valueDigits)}
          {valueSuffix}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full select-none overflow-visible"
        role="img"
        aria-label={ariaLabel}
        onMouseMove={(e) => handleMove(e.clientX, e.currentTarget)}
        onMouseLeave={clear}
        onTouchMove={(e) => {
          if (e.touches[0]) handleMove(e.touches[0].clientX, e.currentTarget);
        }}
        onTouchEnd={clear}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {yTicks.map((tv, idx) => {
          const y = yAt(tv);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="var(--line-subtle)"
                strokeDasharray={idx === 0 ? undefined : '3 3'}
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="9.5"
                fill="var(--ink-dim)"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {tv.toFixed(valueDigits > 2 ? 2 : valueDigits)}
              </text>
            </g>
          );
        })}

        {referenceLines.map((rl) => {
          const y = yAt(rl.value);
          return (
            <g key={rl.label}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke={rl.color}
                strokeWidth="1"
                strokeDasharray="4 4"
                opacity="0.7"
              />
              <text
                x={W - padR - 4}
                y={y - 4}
                textAnchor="end"
                fontSize="9"
                fill={rl.color}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {rl.label}
              </text>
            </g>
          );
        })}

        <path d={areaD} fill={`url(#${gradId})`} />
        <path d={lineD} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />

        {hoverIdx !== null && (
          <line
            x1={xAt(activeIdx)}
            y1={padT}
            x2={xAt(activeIdx)}
            y2={padT + innerH}
            stroke="var(--line-strong)"
            strokeDasharray="2 3"
          />
        )}
        <circle
          cx={xAt(activeIdx)}
          cy={yAt(activePt.v)}
          r={hoverIdx !== null ? 4 : 3}
          fill={color}
          stroke="var(--bg)"
          strokeWidth="1.5"
        />

        <text
          x={padL}
          y={H - 6}
          textAnchor="start"
          fontSize="9.5"
          fill="var(--ink-dim)"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {points[0].d.slice(0, 7)}
        </text>
        <text
          x={W - padR}
          y={H - 6}
          textAnchor="end"
          fontSize="9.5"
          fill="var(--ink-dim)"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {points[n - 1].d.slice(0, 7)}
        </text>
      </svg>
    </div>
  );
}

/** Interactive dual-line normalized equity-vs-bond spread SVG chart. */
export function InteractiveDualSpreadChart({
  series,
  stockName,
  bondName,
}: {
  series: RadarSGSeriesPt[];
  stockName: string;
  bondName: string;
}) {
  const { hoverIdx, schedule, clear } = useRafIndexHover();

  const W = 720;
  const H = 228;
  const padL = 44;
  const padR = 14;
  const padT = 14;
  const padB = 28;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const geometry = useMemo(() => {
    if (!series || series.length < 2) return null;
    let lo = 100;
    let hi = 100;
    for (const pt of series) {
      if (pt.s < lo) lo = pt.s;
      if (pt.s > hi) hi = pt.s;
      if (pt.b < lo) lo = pt.b;
      if (pt.b > hi) hi = pt.b;
    }
    const pad = (hi - lo) * 0.08 || 5;
    lo -= pad;
    hi += pad;

    const n = series.length;
    const xAt = (i: number) => padL + (innerW * i) / (n - 1);
    const yAt = (v: number) => padT + innerH * (1 - (v - lo) / (hi - lo));

    const stockPath = series
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.s).toFixed(1)}`)
      .join(' ');
    const bondPath = series
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.b).toFixed(1)}`)
      .join(' ');

    let posFill = '';
    let negFill = '';
    for (let i = 0; i < n - 1; i++) {
      const seg = `M${xAt(i).toFixed(1)},${yAt(series[i].s).toFixed(1)} L${xAt(i + 1).toFixed(1)},${yAt(series[i + 1].s).toFixed(1)} L${xAt(i + 1).toFixed(1)},${yAt(series[i + 1].b).toFixed(1)} L${xAt(i).toFixed(1)},${yAt(series[i].b).toFixed(1)} Z `;
      if (series[i].s - series[i].b + (series[i + 1].s - series[i + 1].b) >= 0) {
        posFill += seg;
      } else {
        negFill += seg;
      }
    }

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => lo + (hi - lo) * f);
    const yearMarks: { y: string; i: number }[] = [];
    const seen = new Set<string>();
    series.forEach((p, i) => {
      const yr = p.d.slice(0, 4);
      if (!seen.has(yr)) {
        seen.add(yr);
        yearMarks.push({ y: yr, i });
      }
    });
    return { lo, hi, n, stockPath, bondPath, posFill, negFill, yTicks, yearMarks };
  }, [series]);

  if (!geometry) return null;
  const { lo, hi, n, stockPath, bondPath, posFill, negFill, yTicks, yearMarks } = geometry;
  const xAt = (i: number) => padL + (innerW * i) / (n - 1);
  const yAt = (v: number) => padT + innerH * (1 - (v - lo) / (hi - lo));

  const activeIdx = hoverIdx !== null && hoverIdx < n ? hoverIdx : n - 1;
  const active = series[activeIdx];
  const spread = active.s - active.b;

  const handleMove = (clientX: number, el: SVGSVGElement) => {
    schedule(clientX, el, (cx, rect) => {
      const rel = (cx - rect.left) / (rect.width || 1);
      const ratio = (rel * W - padL) / innerW;
      return Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1))));
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
        <span className="text-ink-dim">{active.d}</span>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-ink-2">
            <span className="h-2 w-2 rounded-full bg-gain" />
            {stockName} <b className="text-ink">{active.s.toFixed(1)}</b>
          </span>
          <span className="inline-flex items-center gap-1.5 text-ink-2">
            <span className="h-2 w-2 rounded-full bg-accent" />
            {bondName} <b className="text-ink">{active.b.toFixed(1)}</b>
          </span>
          <span className={chgTone(spread)}>差值 {fmtSigned(spread, 2, ' 百分点')}</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full select-none overflow-visible"
        role="img"
        aria-label="股债归一化叠加走势"
        onMouseMove={(e) => handleMove(e.clientX, e.currentTarget)}
        onMouseLeave={clear}
        onTouchMove={(e) => {
          if (e.touches[0]) handleMove(e.touches[0].clientX, e.currentTarget);
        }}
        onTouchEnd={clear}
      >
        {yTicks.map((tv, idx) => {
          const y = yAt(tv);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="var(--line-subtle)"
                strokeDasharray="2 4"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="9.5"
                fill="var(--ink-dim)"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {tv.toFixed(0)}
              </text>
            </g>
          );
        })}

        <line
          x1={padL}
          y1={yAt(100)}
          x2={W - padR}
          y2={yAt(100)}
          stroke="var(--line-strong)"
          strokeDasharray="4 3"
        />
        <path d={posFill} fill="var(--gain)" fillOpacity="0.11" />
        <path d={negFill} fill="var(--loss)" fillOpacity="0.14" />
        <path
          d={stockPath}
          fill="none"
          stroke="var(--gain)"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path
          d={bondPath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />

        {hoverIdx !== null && (
          <line
            x1={xAt(activeIdx)}
            y1={padT}
            x2={xAt(activeIdx)}
            y2={padT + innerH}
            stroke="var(--line-strong)"
            strokeDasharray="2 3"
          />
        )}
        <circle
          cx={xAt(activeIdx)}
          cy={yAt(active.s)}
          r="3.5"
          fill="var(--gain)"
          stroke="var(--bg)"
          strokeWidth="1.5"
        />
        <circle
          cx={xAt(activeIdx)}
          cy={yAt(active.b)}
          r="3.5"
          fill="var(--accent)"
          stroke="var(--bg)"
          strokeWidth="1.5"
        />

        {(() => {
          let prevX = padL - 36;
          return yearMarks.map((ym) => {
            const rawX = xAt(ym.i);
            const x = Math.min(W - padR - 14, Math.max(rawX, prevX + 36));
            prevX = x;
            return (
              <text
                key={ym.y}
                x={x}
                y={H - 6}
                textAnchor="middle"
                fontSize="9.5"
                fill="var(--ink-dim)"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {ym.y}
              </text>
            );
          });
        })()}
      </svg>
    </div>
  );
}

/** Interactive compound regression channel chart for CSI Dividend TRI. */
export function InteractiveChannelChart({
  rows,
  highAt,
}: {
  rows: RadarDivChannelRow[];
  highAt: string;
}) {
  const { hoverIdx, schedule, clear } = useRafIndexHover();

  const W = 880;
  const H = 300;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const geometry = useMemo(() => {
    if (!rows || rows.length < 2) return null;
    let lo = Infinity;
    let hi = -Infinity;
    let hiIdx = 0;
    rows.forEach((r, idx) => {
      for (const v of [r.c, r.m, r.u, r.l]) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (r.d === highAt || r.c > rows[hiIdx].c) hiIdx = idx;
    });
    const room = (hi - lo) * 0.06 || 10;
    lo -= room;
    hi += room;

    const n = rows.length;
    const xAt = (i: number) => padL + (innerW * i) / (n - 1);
    const yAt = (v: number) => padT + innerH * (1 - (v - lo) / (hi - lo));

    const pathOf = (pick: (r: RadarDivChannelRow) => number) =>
      rows
        .map((r, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(pick(r)).toFixed(1)}`)
        .join(' ');

    const upperPath = pathOf((r) => r.u);
    const lowerPath = pathOf((r) => r.l);
    const midPath = pathOf((r) => r.m);
    const closePath = pathOf((r) => r.c);
    const bandPath =
      upperPath +
      ' ' +
      rows
        .slice()
        .reverse()
        .map((r, k) => `L${xAt(n - 1 - k).toFixed(1)},${yAt(r.l).toFixed(1)}`)
        .join(' ') +
      ' Z';

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => lo + (hi - lo) * f);
    const y0 = Number(rows[0].d.slice(0, 4));
    const y1 = Number(rows[n - 1].d.slice(0, 4));
    const yearTicks: { yr: number; idx: number }[] = [];
    for (let yr = y0; yr <= y1; yr += 2) {
      const idx = rows.findIndex((r) => r.d >= `${yr}-01-01`);
      if (idx >= 0) yearTicks.push({ yr, idx });
    }
    return {
      lo,
      hi,
      hiIdx,
      n,
      upperPath,
      lowerPath,
      midPath,
      closePath,
      bandPath,
      yTicks,
      yearTicks,
    };
  }, [rows, highAt]);

  if (!geometry) return null;
  const {
    lo,
    hi,
    hiIdx,
    n,
    upperPath,
    lowerPath,
    midPath,
    closePath,
    bandPath,
    yTicks,
    yearTicks,
  } = geometry;
  const xAt = (i: number) => padL + (innerW * i) / (n - 1);
  const yAt = (v: number) => padT + innerH * (1 - (v - lo) / (hi - lo));

  const activeIdx = hoverIdx !== null && hoverIdx < n ? hoverIdx : n - 1;
  const active = rows[activeIdx];

  const handleMove = (clientX: number, el: SVGSVGElement) => {
    schedule(clientX, el, (cx, rect) => {
      const rel = (cx - rect.left) / (rect.width || 1);
      const ratio = (rel * W - padL) / innerW;
      return Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1))));
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
        <span className="text-ink-dim">{active.d}</span>
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-ink">
            指数 <b>{active.c.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}</b>
          </span>
          <span className="text-status-limited">
            中轨 {active.m.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}
          </span>
          <span className="text-ink-dim">上轨 {active.u.toFixed(0)}</span>
          <span className="text-ink-dim">下轨 {active.l.toFixed(0)}</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full select-none overflow-visible"
        role="img"
        aria-label="中证红利全收益指数长期回归通道图"
        onMouseMove={(e) => handleMove(e.clientX, e.currentTarget)}
        onMouseLeave={clear}
        onTouchMove={(e) => {
          if (e.touches[0]) handleMove(e.touches[0].clientX, e.currentTarget);
        }}
        onTouchEnd={clear}
      >
        {yTicks.map((tv, idx) => {
          const y = yAt(tv);
          return (
            <g key={idx}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--line-subtle)" />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--ink-dim)"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {Math.round(tv).toLocaleString('zh-CN')}
              </text>
            </g>
          );
        })}

        <path d={bandPath} fill="var(--status-limited)" fillOpacity="0.1" />
        <path
          d={upperPath}
          fill="none"
          stroke="var(--status-limited)"
          strokeWidth="1.2"
          strokeDasharray="6 4"
          opacity="0.85"
        />
        <path
          d={lowerPath}
          fill="none"
          stroke="var(--status-limited)"
          strokeWidth="1.2"
          strokeDasharray="6 4"
          opacity="0.85"
        />
        <path d={midPath} fill="none" stroke="var(--status-limited)" strokeWidth="1.6" />
        <path
          d={closePath}
          fill="none"
          stroke="var(--ink)"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />

        {/* Historical peak marker */}
        <circle cx={xAt(hiIdx)} cy={yAt(rows[hiIdx].c)} r="3.5" fill="var(--gain)" />

        {hoverIdx !== null && (
          <line
            x1={xAt(activeIdx)}
            y1={padT}
            x2={xAt(activeIdx)}
            y2={padT + innerH}
            stroke="var(--line-strong)"
            strokeDasharray="2 3"
          />
        )}
        <circle
          cx={xAt(activeIdx)}
          cy={yAt(active.c)}
          r="4"
          fill="var(--accent)"
          stroke="var(--bg)"
          strokeWidth="1.5"
        />

        {yearTicks.map((yt) => (
          <text
            key={yt.yr}
            x={xAt(yt.idx)}
            y={H - 8}
            textAnchor={yt.idx === 0 ? 'start' : yt.idx >= n - 1 ? 'end' : 'middle'}
            fontSize="10"
            fill="var(--ink-dim)"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {yt.yr}
          </text>
        ))}
      </svg>
    </div>
  );
}

/** Step-line timeline chart for Federal Reserve target rate moves. */
export function FedStepTimelineChart({ moves }: { moves: RadarFedMove[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (!moves || moves.length < 2) return null;

  const W = 720;
  const H = 178;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const times = moves.map((m) => new Date(`${m.date}T00:00:00`).getTime());
  const tMin = times[0];
  const tMax = Math.max(times[times.length - 1], Date.now());
  const tSpan = Math.max(tMax - tMin, 86400000);

  let hi = 0.5;
  for (const m of moves) {
    if (m.upper > hi) hi = m.upper;
  }
  hi = Math.ceil(hi + 0.5);

  const xAtTime = (t: number) => padL + (innerW * (t - tMin)) / tSpan;
  const yAt = (v: number) => padT + innerH * (1 - v / hi);

  // Build step path using upper bound of target range
  let stepD = '';
  for (let i = 0; i < moves.length; i++) {
    const x = xAtTime(times[i]);
    const y = yAt(moves[i].upper);
    if (i === 0) {
      stepD += `M${x.toFixed(1)},${y.toFixed(1)}`;
    } else {
      const prevY = yAt(moves[i - 1].upper);
      stepD += ` L${x.toFixed(1)},${prevY.toFixed(1)} L${x.toFixed(1)},${y.toFixed(1)}`;
    }
  }
  const endX = xAtTime(tMax);
  const lastY = yAt(moves[moves.length - 1].upper);
  stepD += ` L${endX.toFixed(1)},${lastY.toFixed(1)}`;
  const areaD = `${stepD} L${endX.toFixed(1)},${(padT + innerH).toFixed(1)} L${xAtTime(times[0]).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;

  const active = hoverIdx !== null ? moves[hoverIdx] : moves[moves.length - 1];
  const yTicks = [0, hi / 2, hi];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
        <span className="text-ink-dim">{active.date}</span>
        <span className="text-ink">
          <span className={active.bp > 0 ? 'text-gain' : 'text-loss'}>
            {active.bp > 0 ? `加息 +${active.bp} 基点` : `降息 ${active.bp} 基点`}
          </span>
          <span className="ml-2 font-semibold">
            目标区间 {active.to.toFixed(2)}%-{active.upper.toFixed(2)}%
          </span>
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full select-none overflow-visible"
        role="img"
        aria-label="美联储近十年联邦基金目标利率上限阶梯图"
      >
        {yTicks.map((tv, idx) => {
          const y = yAt(tv);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="var(--line-subtle)"
                strokeDasharray={idx === 0 ? undefined : '2 4'}
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="9.5"
                fill="var(--ink-dim)"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {tv.toFixed(1)}%
              </text>
            </g>
          );
        })}

        <path d={areaD} fill="var(--accent)" fillOpacity="0.08" />
        <path d={stepD} fill="none" stroke="var(--accent)" strokeWidth="1.8" />

        {moves.map((m, i) => {
          const x = xAtTime(times[i]);
          const y = yAt(m.upper);
          const isUp = m.bp > 0;
          const isHover = hoverIdx === i;
          return (
            <g
              key={m.date + i}
              className="cursor-pointer"
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <circle cx={x} cy={y} r="8" fill="transparent" />
              <circle
                cx={x}
                cy={y}
                r={m.peak || isHover ? 4.2 : 2.6}
                fill={isUp ? 'var(--gain)' : 'var(--loss)'}
                stroke="var(--bg)"
                strokeWidth="1.2"
              />
            </g>
          );
        })}

        <text
          x={padL}
          y={H - 6}
          textAnchor="start"
          fontSize="9.5"
          fill="var(--ink-dim)"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {moves[0].date.slice(0, 7)}
        </text>
        <text
          x={W - padR}
          y={H - 6}
          textAnchor="end"
          fontSize="9.5"
          fill="var(--ink-dim)"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {moves[moves.length - 1].date.slice(0, 7)}
        </text>
      </svg>
    </div>
  );
}
