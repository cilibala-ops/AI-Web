import { useId, useMemo, useState } from 'react';
import type { ETFChartRange, ETFShareCharts } from '../../lib/etfTypes';
import { SegmentedNav } from '../layout/SegmentedNav';
import {
  CHART_RANGE_LABELS,
  formatAxisNumber,
  formatChartAxisDate,
  formatDateSpan,
  type RebasedSharePoint,
  sliceAndRebaseShareSeries,
} from './etfMath';

const RANGES: readonly ETFChartRange[] = ['3m', '6m', '1y'];

function RangeSwitch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ETFChartRange;
  onChange: (next: ETFChartRange) => void;
}) {
  return (
    <SegmentedNav label={label} activeId={value}>
      {RANGES.map((r) => {
        const active = value === r;
        return (
          <button
            key={r}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(r)}
            className={`relative z-[1] whitespace-nowrap px-2.5 py-1 font-mono text-xs transition-colors ${
              active ? 'bg-accent font-semibold text-accent-ink' : 'text-ink-muted hover:text-ink'
            }`}
          >
            {CHART_RANGE_LABELS[r]}
          </button>
        );
      })}
    </SegmentedNav>
  );
}

function niceTickStep(span: number, targetTicks = 4): number {
  if (!Number.isFinite(span) || span <= 0) return 10;
  const rough = span / Math.max(1, targetTicks);
  const pow = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / pow;
  if (norm <= 1) return pow;
  if (norm <= 2) return 2 * pow;
  if (norm <= 2.5) return 2.5 * pow;
  if (norm <= 5) return 5 * pow;
  return 10 * pow;
}

function xTickIndices(series: readonly RebasedSharePoint[]): { idx: number; label: string }[] {
  const n = series.length;
  if (n === 0) return [];
  if (n === 1) return [{ idx: 0, label: formatChartAxisDate(series[0].date, 1) }];
  const desired = Math.min(5, n);
  const rawIndices = new Set<number>([0, n - 1]);
  for (let i = 1; i < desired - 1; i++) {
    rawIndices.add(Math.round((i * (n - 1)) / (desired - 1)));
  }
  const sorted = Array.from(rawIndices).sort((a, b) => a - b);
  const seen = new Set<string>();
  const out: { idx: number; label: string }[] = [];
  for (const idx of sorted) {
    const label = formatChartAxisDate(series[idx].date, n);
    if (!seen.has(label)) {
      seen.add(label);
      out.push({ idx, label });
    }
  }
  return out;
}

function DailyShareDeltaChart({
  series,
  range,
  onRangeChange,
}: {
  series: RebasedSharePoint[];
  range: ETFChartRange;
  onRangeChange: (r: ETFChartRange) => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const W = 560;
  const H = 228;
  const pad = { top: 18, right: 16, bottom: 28, left: 48 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  // Tight asymmetric bounds around 0 so heavily positive or negative series fill the plot cleanly.
  const { minY, maxY, ticks } = useMemo(() => {
    let hi = 5;
    let lo = 0;
    for (const pt of series) {
      if (pt.deltaYiFen > hi) hi = pt.deltaYiFen;
      if (pt.deltaYiFen < lo) lo = pt.deltaYiFen;
    }
    const span = Math.max(10, hi - lo);
    const step = niceTickStep(span, 5);
    const top = Math.max(step, Math.ceil((hi * 1.03) / step) * step);
    const bottom = lo < -1e-6 ? Math.floor((lo * 1.08) / step) * step : 0;
    const tList: number[] = [];
    for (let v = bottom; v <= top + step * 0.01; v += step) {
      tList.push(Math.round(v * 100) / 100);
    }
    if (!tList.includes(0)) tList.push(0);
    tList.sort((a, b) => a - b);
    return {
      minY: bottom,
      maxY: top,
      ticks: tList,
    };
  }, [series]);

  const ySpan = Math.max(1, maxY - minY);
  const yOf = (val: number) => pad.top + ((maxY - val) / ySpan) * plotH;
  const zeroY = yOf(0);
  const n = series.length;
  const slotW = n > 0 ? plotW / n : plotW;
  const barW = Math.max(2, Math.min(11, slotW * 0.68));
  const xCenter = (i: number) => pad.left + (i + 0.5) * slotW;
  const hovered = hoverIdx !== null && hoverIdx < series.length ? series[hoverIdx] : null;
  const xTicks = useMemo(() => xTickIndices(series), [series]);

  const firstDate = series[0]?.date ?? '';
  const lastDate = series[series.length - 1]?.date ?? '';

  return (
    <div className="etf-chart-card flex flex-col p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 sm:flex-nowrap">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink">汪汪队每日份额变化估算</h3>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-dim">
            {n >= 2
              ? `${formatDateSpan(firstDate, lastDate)}（${n} 日 · 亿份）`
              : '等待连续交易日份额数据累积'}
          </p>
        </div>
        <div className="shrink-0">
          <RangeSwitch label="每日份额变化时间范围" value={range} onChange={onRangeChange} />
        </div>
      </div>

      {n < 2 ? (
        <div className="mt-5 flex h-[212px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-surface-2/40 px-4 text-center">
          <p className="text-xs font-medium text-ink-2">份额日变化曲线正在累积中</p>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-ink-dim">
            需至少 2 个交易日的收盘份额快照才能计算每日净申赎变化，系统将在收盘后自动更新。
          </p>
        </div>
      ) : (
        <div className="relative mt-4 select-none" onMouseLeave={() => setHoverIdx(null)}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label="汪汪队每日份额变化柱状图"
          >
            {ticks.map((t) => {
              const y = yOf(t);
              const isZero = Math.abs(t) < 1e-6;
              return (
                <g key={t}>
                  <line
                    x1={pad.left}
                    x2={W - pad.right}
                    y1={y}
                    y2={y}
                    stroke={isZero ? 'var(--line-strong)' : 'var(--line-subtle)'}
                    strokeDasharray={isZero ? undefined : '2 3'}
                    strokeWidth={isZero ? 1.15 : 1}
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fill="var(--ink-dim)"
                    className="font-mono text-[10px] tabular-nums"
                  >
                    {t === 0 ? '0' : t > 0 ? `+${formatAxisNumber(t)}` : formatAxisNumber(t)}
                  </text>
                </g>
              );
            })}

            {series.map((pt, i) => {
              const cx = xCenter(i);
              const yVal = yOf(pt.deltaYiFen);
              const yTop = Math.min(zeroY, yVal);
              const h = Math.max(1.2, Math.abs(yVal - zeroY));
              const isPos = pt.deltaYiFen >= 0;
              const isActive = hoverIdx === i;
              return (
                <g key={pt.date}>
                  <rect
                    x={cx - barW / 2}
                    y={yTop}
                    width={barW}
                    height={h}
                    rx={Math.min(2, barW / 3)}
                    fill={isPos ? 'var(--gain)' : 'var(--loss)'}
                    fillOpacity={hoverIdx === null ? 0.84 : isActive ? 1 : 0.35}
                  />
                  <rect
                    x={pad.left + i * slotW}
                    y={pad.top}
                    width={Math.max(1, slotW)}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHoverIdx(i)}
                    onFocus={() => setHoverIdx(i)}
                  />
                </g>
              );
            })}

            {hoverIdx !== null && (
              <line
                x1={xCenter(hoverIdx)}
                x2={xCenter(hoverIdx)}
                y1={pad.top}
                y2={pad.top + plotH}
                stroke="var(--ink-muted)"
                strokeDasharray="3 3"
                strokeWidth={1}
                pointerEvents="none"
              />
            )}

            {xTicks.map(({ idx, label }) => (
              <text
                key={`${idx}-${label}`}
                x={xCenter(idx)}
                y={H - 6}
                textAnchor={idx === 0 ? 'start' : idx === n - 1 ? 'end' : 'middle'}
                fill="var(--ink-dim)"
                className="font-mono text-[10px] tabular-nums"
              >
                {label}
              </text>
            ))}
          </svg>

          {hovered && hoverIdx !== null && (
            <div
              className="etf-chart-tooltip px-3 py-2 text-xs"
              style={{
                top: 8,
                left: hoverIdx > n * 0.55 ? 56 : undefined,
                right: hoverIdx <= n * 0.55 ? 14 : undefined,
              }}
            >
              <div className="font-mono text-[11px] tabular-nums text-ink-dim">{hovered.date}</div>
              <div className="mt-1 flex items-center justify-between gap-3">
                <span className="text-ink-muted">份额变化</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    hovered.deltaYiFen > 0
                      ? 'text-gain'
                      : hovered.deltaYiFen < 0
                        ? 'text-loss'
                        : 'text-ink'
                  }`}
                >
                  {hovered.deltaYiFen > 0 ? '+' : ''}
                  {hovered.deltaYiFen.toFixed(2)} 亿份
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-[11px] text-ink-dim">
                <span>覆盖核心池</span>
                <span className="font-mono tabular-nums">{hovered.coveredCoreCount} 只</span>
              </div>
              {(hovered.shStale || hovered.szStale) && (
                <div className="mt-1 text-[11px] text-status-limited">
                  当日存在未日更份额源，已自动顺延防跳变
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line-subtle pt-3 text-[11px] text-ink-dim">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-gain" />
            <span>净申购（加仓方向）</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-loss" />
            <span>净赎回（减仓方向）</span>
          </span>
        </div>
        <span>核心宽基池日度份额变动</span>
      </div>
    </div>
  );
}

function AddingIndexChart({
  series,
  range,
  onRangeChange,
}: {
  series: RebasedSharePoint[];
  range: ETFChartRange;
  onRangeChange: (r: ETFChartRange) => void;
}) {
  const gradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const W = 560;
  const H = 228;
  const pad = { top: 18, right: 18, bottom: 28, left: 48 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  // Tight bounds anchored closely to data min/max without unnecessary low empty padding.
  const { minY, maxY, ticks } = useMemo(() => {
    let lo = 100;
    let hi = 100;
    for (const pt of series) {
      if (pt.rebasedIndex < lo) lo = pt.rebasedIndex;
      if (pt.rebasedIndex > hi) hi = pt.rebasedIndex;
    }
    const span = Math.max(4, hi - lo);
    const step = niceTickStep(span, 4);
    const lowBound = Math.floor(lo / step) * step;
    const highBound = Math.ceil((hi + span * 0.04) / step) * step;
    const tList: number[] = [];
    for (let v = lowBound; v <= highBound + step * 0.01; v += step) {
      tList.push(Math.round(v * 100) / 100);
    }
    return {
      minY: lowBound,
      maxY: Math.max(lowBound + 1, highBound),
      ticks: tList,
    };
  }, [series]);

  const n = series.length;
  const xOf = (i: number) => (n <= 1 ? pad.left : pad.left + (i / (n - 1)) * plotW);
  const yOf = (val: number) => pad.top + ((maxY - val) / (maxY - minY)) * plotH;
  const base100Y = yOf(100);
  const slotW = n > 0 ? plotW / n : plotW;

  const { linePath, areaPath } = useMemo(() => {
    if (series.length < 2) return { linePath: '', areaPath: '' };
    const pts = series.map((pt, i) => `${xOf(i).toFixed(1)},${yOf(pt.rebasedIndex).toFixed(1)}`);
    const line = `M ${pts.join(' L ')}`;
    const bottomY = (pad.top + plotH).toFixed(1);
    const area = `${line} L ${xOf(series.length - 1).toFixed(1)},${bottomY} L ${xOf(0).toFixed(1)},${bottomY} Z`;
    return { linePath: line, areaPath: area };
  }, [series, minY, maxY]);

  const hovered = hoverIdx !== null && hoverIdx < series.length ? series[hoverIdx] : null;
  const latest = series[series.length - 1] ?? null;
  const xTicks = useMemo(() => xTickIndices(series), [series]);

  return (
    <div className="etf-chart-card flex flex-col p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 sm:flex-nowrap">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink">汪汪队加仓指数估算</h3>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-dim">
            {latest && n >= 2
              ? `基期 = 100 · 最新 ${latest.rebasedIndex.toFixed(2)}（${latest.rebasedIndex >= 100 ? '+' : ''}${(latest.rebasedIndex - 100).toFixed(2)}）`
              : '以窗口首日为基期 100 链式刻画净申赎趋势'}
          </p>
        </div>
        <div className="shrink-0">
          <RangeSwitch label="加仓指数时间范围" value={range} onChange={onRangeChange} />
        </div>
      </div>

      {n < 2 ? (
        <div className="mt-5 flex h-[212px] flex-col items-center justify-center rounded-lg border border-dashed border-line bg-surface-2/40 px-4 text-center">
          <p className="text-xs font-medium text-ink-2">加仓指数曲线正在累积中</p>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-ink-dim">
            系统每日收盘自动写入核心池份额，累积 2 个交易日后即绘制链式加仓指数。
          </p>
        </div>
      ) : (
        <div className="relative mt-4 select-none" onMouseLeave={() => setHoverIdx(null)}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label="汪汪队加仓指数估算折线图"
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.24" />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {ticks.map((t) => {
              const y = yOf(t);
              return (
                <g key={t}>
                  <line
                    x1={pad.left}
                    x2={W - pad.right}
                    y1={y}
                    y2={y}
                    stroke="var(--line-subtle)"
                    strokeDasharray="2 3"
                    strokeWidth={1}
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fill="var(--ink-dim)"
                    className="font-mono text-[10px] tabular-nums"
                  >
                    {formatAxisNumber(t)}
                  </text>
                </g>
              );
            })}

            {/* Base 100 dashed reference line */}
            {base100Y >= pad.top && base100Y <= pad.top + plotH && (
              <g>
                <line
                  x1={pad.left}
                  x2={W - pad.right}
                  y1={base100Y}
                  y2={base100Y}
                  stroke="var(--ink-dim)"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                  opacity={0.75}
                />
                <text
                  x={W - pad.right - 2}
                  y={Math.max(pad.top + 11, base100Y - 5)}
                  textAnchor="end"
                  fill="var(--ink-dim)"
                  className="font-mono text-[10px]"
                >
                  基期 100
                </text>
              </g>
            )}

            <path d={areaPath} fill={`url(#${gradId})`} />
            <path
              d={linePath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Endpoint dot */}
            {latest && (
              <circle
                cx={xOf(n - 1)}
                cy={yOf(latest.rebasedIndex)}
                r={3.5}
                fill="var(--accent)"
                stroke="var(--surface)"
                strokeWidth={1.5}
              />
            )}

            {/* Hover crosshair & focus point */}
            {hovered && hoverIdx !== null && (
              <g pointerEvents="none">
                <line
                  x1={xOf(hoverIdx)}
                  x2={xOf(hoverIdx)}
                  y1={pad.top}
                  y2={pad.top + plotH}
                  stroke="var(--ink-muted)"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <circle
                  cx={xOf(hoverIdx)}
                  cy={yOf(hovered.rebasedIndex)}
                  r={4.2}
                  fill="var(--accent)"
                  stroke="var(--surface)"
                  strokeWidth={1.8}
                />
              </g>
            )}

            {/* Invisible hover hit zones */}
            {series.map((pt, i) => (
              <rect
                key={pt.date}
                x={Math.max(pad.left, xOf(i) - slotW / 2)}
                y={pad.top}
                width={Math.max(2, slotW)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
                onFocus={() => setHoverIdx(i)}
              />
            ))}

            {xTicks.map(({ idx, label }) => (
              <text
                key={`${idx}-${label}`}
                x={xOf(idx)}
                y={H - 6}
                textAnchor={idx === 0 ? 'start' : idx === n - 1 ? 'end' : 'middle'}
                fill="var(--ink-dim)"
                className="font-mono text-[10px] tabular-nums"
              >
                {label}
              </text>
            ))}
          </svg>

          {hovered && hoverIdx !== null && (
            <div
              className="etf-chart-tooltip px-3 py-2 text-xs"
              style={{
                top: 8,
                left: hoverIdx > n * 0.55 ? 56 : undefined,
                right: hoverIdx <= n * 0.55 ? 14 : undefined,
              }}
            >
              <div className="font-mono text-[11px] tabular-nums text-ink-dim">{hovered.date}</div>
              <div className="mt-1 flex items-center justify-between gap-3">
                <span className="text-ink-muted">加仓指数</span>
                <span className="font-mono font-semibold tabular-nums text-ink">
                  {hovered.rebasedIndex.toFixed(2)}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-[11px]">
                <span className="text-ink-dim">较前日</span>
                <span
                  className={`font-mono tabular-nums ${
                    hovered.indexDayDelta > 0
                      ? 'text-gain'
                      : hovered.indexDayDelta < 0
                        ? 'text-loss'
                        : 'text-ink-muted'
                  }`}
                >
                  {hovered.indexDayDelta > 0 ? '+' : ''}
                  {hovered.indexDayDelta.toFixed(2)}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line-subtle pt-3 text-[11px] text-ink-dim">
        <span>首日锚定 100 · 未日更份额自动顺延</span>
        <span>仅刻画方向与幅度，不作持仓锚定</span>
      </div>
    </div>
  );
}

export function EtfShareCharts({ charts }: { charts: ETFShareCharts }) {
  const [deltaRange, setDeltaRange] = useState<ETFChartRange>('3m');
  const [indexRange, setIndexRange] = useState<ETFChartRange>('3m');

  const deltaSeries = useMemo(
    () => sliceAndRebaseShareSeries(charts.daily, deltaRange),
    [charts.daily, deltaRange]
  );
  const indexSeries = useMemo(
    () => sliceAndRebaseShareSeries(charts.daily, indexRange),
    [charts.daily, indexRange]
  );

  return (
    <section
      id="etf-charts"
      aria-label="场内份额与加仓指数趋势"
      className="scroll-mt-20 border-b border-line px-6 py-8 sm:px-10 sm:py-10"
    >
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-xs tracking-[0.18em] text-ink-dim">份额与加仓趋势</div>
          <h2 className="mt-1.5 text-xl font-semibold tracking-[-0.02em] text-ink sm:text-2xl">
            每日份额变化与加仓指数
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{charts.coverageNote}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-ink-dim">
          <span className="rounded-full border border-line bg-surface/80 px-3 py-1">
            沪市官方份额 {charts.sseDays} 日
          </span>
          <span className="rounded-full border border-line bg-surface/80 px-3 py-1">
            深市行情份额 {charts.szseDays} 日
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <DailyShareDeltaChart
          series={deltaSeries}
          range={deltaRange}
          onRangeChange={setDeltaRange}
        />
        <AddingIndexChart series={indexSeries} range={indexRange} onRangeChange={setIndexRange} />
      </div>
    </section>
  );
}
