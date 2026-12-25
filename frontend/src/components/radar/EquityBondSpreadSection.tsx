import { useState } from 'react';
import type { RadarModuleHealth, RadarSGSnapshot } from '../../lib/api';
import {
  chgTone,
  fmtNum,
  fmtSigned,
  InteractiveDualSpreadChart,
  ModuleShell,
  PercentileGauge,
} from './RadarChartPrimitives';
import { formatNumericCode, localizeRadarText } from './radarLocale';

export function EquityBondSpreadSection({
  indexLabel,
  title,
  subtitle,
  data,
  health,
}: {
  indexLabel: string;
  title: string;
  subtitle?: string;
  data?: RadarSGSnapshot | null;
  health?: RadarModuleHealth;
}) {
  const [windowYears, setWindowYears] = useState<5 | 10>(10);

  if (!data || (!data.w10 && !data.w5)) {
    return (
      <ModuleShell
        id="radar-sg"
        indexLabel={indexLabel}
        title={title}
        subtitle={subtitle}
        staleDate={health?.dataDate}
        errorMsg={health?.errorMsg}
      >
        <div className="rounded-xl border border-line bg-surface/80 p-8 text-center font-mono text-xs text-ink-muted">
          正在等待股债收益差温度计数据同步…
        </div>
      </ModuleShell>
    );
  }

  const win = windowYears === 5 ? (data.w5 ?? data.w10!) : (data.w10 ?? data.w5!);
  const zoneMeta =
    win.zone === '买入区'
      ? { cls: 'border-loss/40 bg-loss/12 text-loss', dot: 'bg-loss' }
      : win.zone === '卖出区'
        ? { cls: 'border-gain/40 bg-gain/12 text-gain', dot: 'bg-gain' }
        : { cls: 'border-line-strong bg-surface-2 text-ink', dot: 'bg-accent' };
  const stockNumCode = formatNumericCode(data.stockCode);
  const bondNumCode = formatNumericCode(data.bondCode);

  return (
    <ModuleShell
      id="radar-sg"
      indexLabel={indexLabel}
      title={title}
      subtitle={subtitle}
      staleDate={data.at}
      errorMsg={health?.errorMsg}
      rightSlot={
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {data.w5 && (
            <button
              type="button"
              onClick={() => setWindowYears(5)}
              className={`rounded-full px-3.5 py-1.5 transition-all ${
                windowYears === 5
                  ? 'bg-accent font-semibold text-accent-ink shadow-xs'
                  : 'border border-line bg-bg/70 text-ink-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              近 5 年
            </button>
          )}
          {data.w10 && (
            <button
              type="button"
              onClick={() => setWindowYears(10)}
              className={`rounded-full px-3.5 py-1.5 transition-all ${
                windowYears === 10
                  ? 'bg-accent font-semibold text-accent-ink shadow-xs'
                  : 'border border-line bg-bg/70 text-ink-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              近 10 年
            </button>
          )}
          <span
            className={`ml-1 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono font-medium ${zoneMeta.cls}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${zoneMeta.dot}`} />
            {win.zone}
          </span>
        </div>
      }
      methodology={
        <>
          <p>
            <b className="text-ink-2">全收益口径</b>：{data.stockName}（含分红再投）与{' '}
            {data.bondName}（含票息再投）起点归一化为 100 后叠加比较。收益差 = 窗口内股票累计收益 −
            债券累计收益（百分点），越接近 0 或为负表示权益相对债券性价比越高。
          </p>
          <p>
            <b className="text-ink-2">滚动分位</b>：在自 {data.from} 起的全历史样本中（滚动样本{' '}
            {win.sampleSize} 日，自 {win.sampleFrom} 起）统计同长度窗口收益差 ≤
            当前值的占比。买入参考分位 ≤ {data.buyPct}%（{fmtNum(win.buyLine, 2)}{' '}
            百分点），卖出参考分位 ≥ {data.sellPct}%（{fmtNum(win.sellLine, 2)} 百分点）。
          </p>
        </>
      }
    >
      <div className="space-y-4">
        {/* 4 Summary Tiles */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-xs text-ink-dim">
              {data.stockName}
              {stockNumCode ? ` · ${stockNumCode}` : ''}
            </div>
            <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
              {fmtNum(data.stockLast, 2)}
            </div>
            <div className="mt-1.5 font-mono text-xs tabular-nums text-ink-muted">
              当日 <span className={chgTone(data.stockChg)}>{fmtSigned(data.stockChg, 2)}</span> ·
              近{win.years}年{' '}
              <span className={chgTone(win.gainStock)}>{fmtSigned(win.gainStock, 1)}</span>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-xs text-ink-dim">
              {data.bondName}
              {bondNumCode ? ` · ${bondNumCode}` : ''}
            </div>
            <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
              {fmtNum(data.bondLast, 2)}
            </div>
            <div className="mt-1.5 font-mono text-xs tabular-nums text-ink-muted">
              当日 <span className={chgTone(data.bondChg)}>{fmtSigned(data.bondChg, 2)}</span> · 近
              {win.years}年{' '}
              <span className={chgTone(win.gainBond)}>{fmtSigned(win.gainBond, 1)}</span>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-xs text-ink-dim">股债收益差 · 近 {win.years} 年</div>
            <div
              className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${chgTone(win.spread)}`}
            >
              {fmtSigned(win.spread, 2, ' 百分点')}
            </div>
            <div className="mt-1.5 font-mono text-xs tabular-nums text-ink-muted">
              买线 ≤ {fmtNum(win.buyLine, 1)} · 卖线 ≥ {fmtNum(win.sellLine, 1)} 百分点
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-xs text-ink-dim">历史滚动分位 · 股低于债天数</div>
            <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
              {win.pct.toFixed(1)}%
            </div>
            <div className="mt-1.5 font-mono text-xs tabular-nums text-ink-muted">
              负差 {win.negDays} 日（{win.negPct.toFixed(1)}%）
              {win.lastNeg ? ` · 最近 ${win.lastNeg}` : ''}
            </div>
          </div>
        </div>

        {/* Chart & Gauge Card */}
        <div className="space-y-4 rounded-xl border border-line bg-surface/80 p-5">
          <InteractiveDualSpreadChart
            series={win.series}
            stockName={data.stockName}
            bondName={data.bondName}
          />
          <div className="space-y-2.5 border-t border-line-subtle pt-4">
            <PercentileGauge
              pct={win.pct}
              buyPct={data.buyPct}
              sellPct={data.sellPct}
              leftLabel="收益差低位（权益占优）"
              rightLabel="超额高位（注意收敛）"
            />
            <p className="text-xs leading-relaxed text-ink-2">{localizeRadarText(win.verdict)}</p>
          </div>
        </div>
      </div>
    </ModuleShell>
  );
}
