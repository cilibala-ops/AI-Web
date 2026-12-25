import type { RadarModuleHealth, RadarRatioSnapshot } from '../../lib/api';
import {
  chgTone,
  fmtNum,
  fmtSigned,
  InteractiveAreaChart,
  ModuleShell,
  PercentileGauge,
} from './RadarChartPrimitives';

export function RatioThermometerSection({
  indexLabel,
  title,
  subtitle,
  data,
  health,
}: {
  indexLabel: string;
  title: string;
  subtitle?: string;
  data?: RadarRatioSnapshot | null;
  health?: RadarModuleHealth;
}) {
  if (!data) {
    return (
      <ModuleShell
        id="radar-ratio"
        indexLabel={indexLabel}
        title={title}
        subtitle={subtitle}
        staleDate={health?.dataDate}
        errorMsg={health?.errorMsg}
      >
        <div className="rounded-xl border border-line bg-surface/80 p-8 text-center font-mono text-xs text-ink-muted">
          正在等待红利比价温度计数据同步…
        </div>
      </ModuleShell>
    );
  }

  const zoneMeta =
    data.zone === '买入区'
      ? { cls: 'border-loss/40 bg-loss/12 text-loss', dot: 'bg-loss' }
      : data.zone === '卖出区'
        ? { cls: 'border-gain/40 bg-gain/12 text-gain', dot: 'bg-gain' }
        : { cls: 'border-line-strong bg-surface-2 text-ink', dot: 'bg-accent' };

  return (
    <ModuleShell
      id="radar-ratio"
      indexLabel={indexLabel}
      title={title}
      subtitle={subtitle}
      staleDate={data.at}
      errorMsg={health?.errorMsg}
      rightSlot={
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-medium ${zoneMeta.cls}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${zoneMeta.dot}`} />
          {data.zone} · 分位 {data.pct.toFixed(1)}%
        </span>
      }
      methodology={
        <>
          <p>
            <b className="text-ink-2">比值口径</b>：{data.legAName}（{data.legACode}）÷{' '}
            {data.legBName}（{data.legBCode}），均为不复权价格指数。分位为近 {data.years} 年窗口（
            {data.from} ~ {data.at}，共 {data.n} 个交易日）中比值 ≤
            当前值的天数占比，分位越高说明红利相对成长越便宜。
          </p>
          <p>
            <b className="text-ink-2">参考分位线</b>：买入参考线 = {data.buyPct}% 分位（≥{' '}
            {fmtNum(data.buyLine, 4)}），卖出参考线 = {data.sellPct}% 分位（≤{' '}
            {fmtNum(data.sellLine, 4)}），仅作风格相对强弱背景参考。
          </p>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left Metrics & Gauge */}
        <div className="flex flex-col justify-between space-y-5 rounded-xl border border-line bg-surface/80 p-5 lg:col-span-5">
          <div>
            <div className="font-mono text-xs text-ink-dim">
              {data.legAName} ÷ {data.legBName} · 截止 {data.at}
            </div>
            <div className="mt-2.5 flex flex-wrap items-baseline gap-3">
              <div className="font-mono text-3xl font-semibold tabular-nums tracking-tight text-ink">
                {fmtNum(data.current, 4)}
                <span className="ml-1 text-sm font-normal text-ink-muted">倍</span>
              </div>
              <span className={`font-mono text-xs font-semibold tabular-nums ${chgTone(data.chg)}`}>
                {fmtSigned(data.chg, 4, '')}（{fmtSigned(data.chgPct, 2)}）
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums">
              <div className="rounded-xl border border-line-subtle bg-bg/50 p-3">
                <div className="text-[11px] text-ink-dim">{data.legAName}</div>
                <div className="mt-1 font-semibold text-ink">{fmtNum(data.legAVal, 2)}</div>
              </div>
              <div className="rounded-xl border border-line-subtle bg-bg/50 p-3">
                <div className="text-[11px] text-ink-dim">{data.legBName}</div>
                <div className="mt-1 font-semibold text-ink">{fmtNum(data.legBVal, 2)}</div>
              </div>
              <div className="rounded-xl border border-line-subtle bg-bg/50 p-3">
                <div className="text-[11px] text-ink-dim">近 20 日变化</div>
                <div className={`mt-1 font-semibold ${chgTone(data.chg20)}`}>
                  {fmtSigned(data.chg20, 2)}
                </div>
              </div>
              <div className="rounded-xl border border-line-subtle bg-bg/50 p-3">
                <div className="text-[11px] text-ink-dim">近 250 日区间</div>
                <div className="mt-1 font-semibold text-ink">
                  {fmtNum(data.min250, 3)} ~ {fmtNum(data.max250, 3)}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3 border-t border-line-subtle pt-4">
            <PercentileGauge
              pct={data.pct}
              buyPct={data.buyPct}
              sellPct={data.sellPct}
              leftLabel="红利偏贵"
              rightLabel="红利偏便宜"
              invertGradient
            />
            <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] tabular-nums text-ink-dim">
              <span>
                买线 ≥ {fmtNum(data.buyLine, 4)}（{data.buyPct}%）
              </span>
              <span>
                卖线 ≤ {fmtNum(data.sellLine, 4)}（{data.sellPct}%）
              </span>
            </div>
            <p className="text-xs leading-relaxed text-ink-2">{data.verdict}</p>
          </div>
        </div>

        {/* Right 10Y Interactive Area Chart */}
        <div className="rounded-xl border border-line bg-surface/80 p-5 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-ink-dim">
            <span>近 {data.years} 年比值走势（悬停查看每日比值）</span>
            <span className="tabular-nums">
              低 {fmtNum(data.low, 4)}（{data.lowDate}）· 高 {fmtNum(data.high, 4)}（{data.highDate}
              ）
            </span>
          </div>
          <InteractiveAreaChart
            points={data.series}
            color="var(--status-limited)"
            height={216}
            valueDigits={4}
            referenceLines={[
              {
                value: data.buyLine,
                label: `买线 ${data.buyLine.toFixed(3)}`,
                color: 'var(--loss)',
              },
              {
                value: data.sellLine,
                label: `卖线 ${data.sellLine.toFixed(3)}`,
                color: 'var(--gain)',
              },
            ]}
            ariaLabel="红利比价历史走势"
          />
        </div>
      </div>
    </ModuleShell>
  );
}
