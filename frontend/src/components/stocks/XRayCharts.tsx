import { useState } from 'react';
import type {
  AnnualReport,
  QuarterlyOverview,
  QuarterlyReport,
  ValuationBand,
} from '../../lib/stocksTypes';
import { pillButton } from '../layout/pillButton';
import { percent } from './shared';

function quarterPeriodTitle(report: QuarterlyReport) {
  const base = report.date ? `截至 ${report.date}` : report.reportName;
  return report.fiscalLabel ? `${base}（${report.fiscalLabel}）` : base;
}

const accent = 'var(--accent)',
  loss = 'var(--loss)',
  limited = 'var(--status-limited)';
const top = 16,
  bottom = 180;
type Numeric = number | null;

function scale(values: Numeric[]) {
  const numbers = values.filter((x): x is number => x != null);
  const low = Math.min(0, ...numbers);
  const high = Math.max(low === 0 ? 1 : 0, ...numbers);
  return {
    ticks: [high, (high + low) / 2, low],
    y: (v: number) => top + ((high - v) * (bottom - top)) / (high - low),
  };
}

function Grid({
  ticks,
  y,
  width,
  unit = '',
}: ReturnType<typeof scale> & { width: number; unit?: string }) {
  return ticks.map((v) => (
    <g key={v}>
      <line
        x1="62"
        x2={width - 6}
        y1={y(v)}
        y2={y(v)}
        stroke="var(--line)"
        strokeDasharray={v ? '3 4' : undefined}
      />
      <text x="55" y={y(v) + 4} textAnchor="end">
        {Number(v.toFixed(1))}
        {unit}
      </text>
    </g>
  ));
}

// Break lines whenever a fiscal year or a positive EPS is missing.
function line(values: Numeric[], x: (i: number) => number, y: (v: number) => number) {
  return values
    .map((v, i) =>
      v == null ? '' : `${values[i - 1] == null ? 'M' : 'L'}${x(i).toFixed(2)},${y(v).toFixed(2)}`
    )
    .join(' ');
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="my-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
      {items.map(([title, color]) => (
        <span className="inline-flex items-center gap-1.5" key={title}>
          <span className="h-1.5 w-3 rounded-full" style={{ background: color }} />
          {title}
        </span>
      ))}
    </div>
  );
}

const margins = [
  ['roe', 'ROE', 'var(--ink)'],
  ['grossMargin', '毛利率', loss],
  ['netMargin', '净利率', limited],
] as const;
const amounts = [
  ['revenue', 'revenueYoY', '营收', accent],
  ['profit', 'profitYoY', '净利润', 'var(--ink-muted)'],
] as const;

export function AnnualCharts({ reports, currency }: { reports: AnnualReport[]; currency: string }) {
  const unit = '亿 ' + currency;
  const step = 420 / reports.length;
  const x = (i: number) => 68 + step * (i + 0.5);
  const amount = (v: Numeric) => (v == null ? null : v / 1e8);
  const bars = scale(reports.flatMap((r) => amounts.map(([key]) => amount(r[key]))));
  const ratios = scale(reports.flatMap((r) => margins.map(([key]) => r[key])));
  const years = reports.map((r, i) => (
    <text x={x(i)} y="201" key={r.date}>
      {r.date.slice(0, 4)}
    </text>
  ));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <figure className="xr-card">
        <figcaption>
          营收与净利润 <small>{unit} · 下方为同比增速</small>
        </figcaption>
        <Legend items={amounts.map(([, , label, color]) => [label, color])} />
        <svg
          className="xr-plot"
          viewBox="0 0 500 252"
          role="img"
          aria-label={`历年营收与净利润（${unit}）及同比`}
        >
          <Grid {...bars} width={500} />
          {reports.map((r, i) => (
            <g key={r.date}>
              {amounts.map(([key, growth, label, color], k) => {
                const v = amount(r[key]),
                  rate = r[growth];
                return (
                  <g key={key}>
                    {v != null && (
                      <rect
                        x={x(i) + (k ? 1 : -16)}
                        width="15"
                        rx="2"
                        fill={color}
                        y={bars.y(Math.max(0, v))}
                        height={Math.abs(bars.y(v) - bars.y(0))}
                      >
                        <title>{`截至 ${r.date} · ${label} ${v.toFixed(2)} ${unit} · 同比 ${percent(rate)}`}</title>
                      </rect>
                    )}
                    <text x={x(i)} y={224 + k * 21} fontSize="12">
                      {rate == null ? '—' : Math.round(rate) + '%'}
                    </text>
                  </g>
                );
              })}
            </g>
          ))}
          {amounts.map(([, , label, color], i) => (
            <text key={label} x="30" y={224 + i * 21} fill={color}>
              {label}
            </text>
          ))}
          {years}
        </svg>
      </figure>
      <figure className="xr-card">
        <figcaption>
          盈利能力 <small>年度比率</small>
        </figcaption>
        <Legend items={margins.map(([, label, color]) => [label, color])} />
        <svg
          className="xr-plot"
          viewBox="0 0 500 212"
          role="img"
          aria-label="净资产收益率、毛利率和净利率趋势"
        >
          <Grid {...ratios} width={500} unit="%" />
          {margins.map(([key, label, color]) => (
            <g key={key}>
              <path
                d={line(
                  reports.map((r) => r[key]),
                  x,
                  ratios.y
                )}
                stroke={color}
                strokeWidth="2.5"
                fill="none"
              />
              {reports.map((r, i) =>
                r[key] == null ? null : (
                  <circle key={r.date} cx={x(i)} cy={ratios.y(r[key])} r="4" fill={color}>
                    <title>{`截至 ${r.date} · ${label} ${percent(r[key], false)}`}</title>
                  </circle>
                )
              )}
            </g>
          ))}
          {years}
        </svg>
        <div className="mt-2 flex flex-wrap justify-around gap-2 text-xs text-ink-muted">
          {margins.map(([key, label]) => (
            <span key={key}>
              {label} <b className="text-ink">{percent(reports[reports.length - 1][key], false)}</b>
            </span>
          ))}
        </div>
      </figure>
    </div>
  );
}

const growthLines = [
  ['revenueYoY', '营收同比', accent],
  ['profitYoY', '利润同比', limited],
] as const;
const marginLines = [
  ['grossMargin', '毛利率', accent],
  ['netMargin', '净利率', limited],
] as const;

export function QuarterlyCharts({
  quarterly,
  currency,
}: {
  quarterly: QuarterlyOverview;
  currency: string;
}) {
  const [efficiency, setEfficiency] = useState(false);
  const reports = quarterly.reports.slice(-8);
  const last = reports[reports.length - 1];
  const x = (i: number) => 68 + ((i + 0.5) * 420) / reports.length;
  const labels = reports.map((r, i) => (
    <text x={x(i)} y="201" key={r.date}>
      {r.label}
    </text>
  ));
  const amount = (v: Numeric) => (v == null ? null : v / 1e8);
  const bars = scale(reports.flatMap((r) => amounts.map(([key]) => amount(r[key]))));
  const lines = efficiency
    ? marginLines.filter(
        ([key]) => key !== 'grossMargin' || reports.some((r) => r.grossMargin != null)
      )
    : growthLines;
  const values = reports.flatMap((r) => lines.map(([key]) => r[key]));
  const ratios = scale(values);
  const zero = ratios.y(0);
  // Keep the zero label legible even when the range barely crosses zero.
  const ticks = efficiency
    ? ratios.ticks
    : ratios.ticks.filter((v) => Math.abs(ratios.y(v) - zero) > 16);
  const unit = '亿 ' + currency;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <figure className="xr-card">
        <figcaption className="flex min-h-8 flex-wrap items-center">
          营收与净利润 <small>{unit} · 下方为同比增速</small>
        </figcaption>
        <Legend items={amounts.map(([, , label, color]) => [label, color])} />
        <div className="overflow-x-auto">
          <svg
            className="xr-plot"
            viewBox="0 0 500 256"
            role="img"
            aria-label={`近期营收与净利润（${unit}）及同比`}
          >
            <Grid {...bars} width={500} />
            {reports.map((r, i) => (
              <g key={r.date}>
                {amounts.map(([key, growth, label, color], k) => {
                  const v = amount(r[key]),
                    rate = r[growth];
                  const rateText =
                    rate == null
                      ? '—'
                      : (rate > 0 ? '+' : '') + rate.toFixed(Math.abs(rate) < 100 ? 1 : 0) + '%';
                  return (
                    <g key={key}>
                      {v != null && (
                        <rect
                          x={x(i) + (k ? 1 : -16)}
                          width="15"
                          rx="2"
                          fill={color}
                          y={bars.y(Math.max(0, v))}
                          height={Math.abs(bars.y(v) - bars.y(0))}
                        >
                          <title>{`${quarterPeriodTitle(r)} · ${label} ${v.toFixed(2)} ${unit} · 同比 ${percent(rate)}`}</title>
                        </rect>
                      )}
                      <text
                        x={x(i)}
                        y={224 + k * 21}
                        fontSize={Math.min(12, 76 / rateText.length)}
                        fill={!rate ? 'var(--ink-muted)' : rate > 0 ? 'var(--gain)' : loss}
                      >
                        {rateText}
                        <title>{`${quarterPeriodTitle(r)} · ${label}同比 ${percent(rate)}`}</title>
                      </text>
                    </g>
                  );
                })}
              </g>
            ))}
            {amounts.map(([, , label, color], i) => (
              <text key={label} x="30" y={224 + i * 21} fill={color}>
                {label}
              </text>
            ))}
            {labels}
          </svg>
        </div>
      </figure>
      <figure className="xr-card">
        <figcaption className="flex flex-wrap items-center justify-between gap-2">
          近 {reports.length} {quarterly.basis === 'single' ? '季' : '期'}走势
          <span role="group" aria-label="切换近期走势" className="inline-flex gap-1.5 font-normal">
            <button
              type="button"
              className={pillButton(!efficiency)}
              aria-pressed={!efficiency}
              onClick={() => setEfficiency(false)}
            >
              增速走势
            </button>
            <button
              type="button"
              className={pillButton(efficiency)}
              aria-pressed={efficiency}
              onClick={() => setEfficiency(true)}
            >
              赚钱效率
            </button>
          </span>
        </figcaption>
        <Legend items={lines.map(([, label, color]) => [label, color])} />
        {values.every((v) => v == null) ? (
          <p className="stock-note">暂无可用的{efficiency ? '利润率' : '同比增速'}数据。</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <svg
                className="xr-plot"
                viewBox="0 0 500 212"
                role="img"
                aria-label={lines.map(([, label]) => label).join('与') + '走势'}
              >
                <Grid ticks={ticks} y={ratios.y} width={500} unit="%" />
                {!efficiency && (
                  <g>
                    <line
                      x1="62"
                      x2="494"
                      y1={zero}
                      y2={zero}
                      stroke="var(--ink-muted)"
                      strokeDasharray="6 4"
                      strokeWidth="1.5"
                    />
                    <text x="55" y={zero + 4} textAnchor="end" fill="var(--ink)">
                      0%
                    </text>
                  </g>
                )}
                {lines.map(([key, label, color]) => (
                  <g key={key}>
                    <path
                      d={line(
                        reports.map((r) => r[key]),
                        x,
                        ratios.y
                      )}
                      stroke={color}
                      strokeWidth="2.5"
                      fill="none"
                    />
                    {reports.map((r, i) =>
                      r[key] == null ? null : (
                        <circle key={r.date} cx={x(i)} cy={ratios.y(r[key])} r="4" fill={color}>
                          <title>{`${quarterPeriodTitle(r)} · ${label} ${percent(r[key], !efficiency)}`}</title>
                        </circle>
                      )
                    )}
                  </g>
                ))}
                {labels}
              </svg>
            </div>
            <div className="mt-2 flex flex-wrap justify-around gap-2 text-xs tabular-nums text-ink-muted">
              {lines.map(([key, label]) => (
                <span key={key}>
                  最新{label} <b className="text-ink">{percent(last[key], !efficiency)}</b>
                </span>
              ))}
            </div>
          </>
        )}
      </figure>
    </div>
  );
}

const references = [
  ['p20', 'P20', loss],
  ['p50', 'P50', limited],
  ['p80', 'P80', 'var(--gain)'],
] as const;

export function RiverChart({ band }: { band: ValuationBand }) {
  const { points, peMin, peMedian, peMax, pePct } = band;
  const x = (i: number) => 66 + (i * 610) / Math.max(1, points.length - 1);
  const axis = scale(points.flatMap((p) => [p.price, p.p80]));
  const last = points[points.length - 1];
  const ticks = new Set([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (points.length - 1))));
  return (
    <section id="xray-river" className="xr-card scroll-mt-20">
      <h3>近 3 年估值河流图</h3>
      {points.length < 2 ? (
        <p className="stock-note">历史行情不足，暂无法绘制曲线。</p>
      ) : (
        <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
          <figure>
            <Legend
              items={[
                ['收盘价', 'var(--ink)'],
                ...references.map(([key, label, color]): [string, string] => [
                  label + ' · ' + (last[key]?.toFixed(2) ?? '—'),
                  color,
                ]),
              ]}
            />
            <svg
              viewBox="0 0 715 212"
              className="xr-plot"
              role="img"
              aria-label="周收盘价与市盈率分位对应的价格带"
            >
              <Grid {...axis} width={686} />
              {points.map((p, i) => {
                const prev = points[i - 1];
                if (prev?.p20 == null || p.p20 == null || prev.p80 == null || p.p80 == null)
                  return null;
                return (
                  <path
                    key={p.date}
                    fill={accent}
                    opacity=".12"
                    d={`M${x(i - 1)},${axis.y(prev.p20)} L${x(i)},${axis.y(p.p20)} L${x(i)},${axis.y(p.p80)} L${x(i - 1)},${axis.y(prev.p80)}Z`}
                  />
                );
              })}
              {references.map(([key, , color]) => (
                <path
                  key={key}
                  d={line(
                    points.map((p) => p[key]),
                    x,
                    axis.y
                  )}
                  stroke={color}
                  strokeWidth="1.8"
                  fill="none"
                />
              ))}
              <path
                d={line(
                  points.map((p) => p.price),
                  x,
                  axis.y
                )}
                fill="none"
                stroke="var(--ink)"
                strokeWidth="2.2"
              />
              {[...ticks].map((i) => (
                <text key={i} y="204" x={x(i)}>
                  {points[i].date.slice(0, 7)}
                </text>
              ))}
              {points.map((p, i) => (
                <rect
                  key={p.date}
                  x={x(i) - 305 / points.length}
                  y={top}
                  height={bottom - top}
                  width={610 / points.length}
                  fill="transparent"
                >
                  <title>{`${p.date} · 收盘 ${p.price.toFixed(2)} · PE ${p.pe?.toFixed(2) ?? '—'}`}</title>
                </rect>
              ))}
            </svg>
          </figure>
          <div className="text-xs leading-6 text-ink-muted">
            当前 PE 分位 <strong className="ml-2 text-lg text-ink">{percent(pePct, false)}</strong>
            <div className="relative my-3 h-2 rounded-full bg-line">
              {pePct != null && (
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-accent"
                  style={{ width: pePct + '%' }}
                />
              )}
            </div>
            <dl className="mb-3 flex justify-between text-ink [&_dd]:font-mono">
              {(
                [
                  ['最低', peMin],
                  ['中位', peMedian],
                  ['最高', peMax],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt>{label} PE</dt>
                  <dd>{value?.toFixed(2) ?? '—'}</dd>
                </div>
              ))}
            </dl>
            用前复权周收盘价推算当时市值，除以已披露的滚动利润或年报利润。缺少市值或利润时用每股收益估算。公告日缺失时按报告期末计算，仅统计正市盈率。
          </div>
        </div>
      )}
    </section>
  );
}
