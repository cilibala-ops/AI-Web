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
  const stockName = localizeRadarText(data.stockName);
  const bondName = localizeRadarText(data.bondName);
  const annualize = (gain: number) => ((1 + gain / 100) ** (1 / win.years) - 1) * 100;
  const annStock = win.annStock ?? annualize(win.gainStock);
  const annBond = win.annBond ?? annualize(win.gainBond);
  // Older snapshots contain cumulative thresholds, which cannot be converted without both legs.
  const annualLines = win.annStock != null && win.annBond != null;
  const spread = annualLines ? win.spread : annStock - annBond;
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
                win.years === 5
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
                win.years === 10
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
            {localizeRadarText(win.zone)}
          </span>
        </div>
      }
      methodology={
        <>
          <p>
            <b className="text-ink-2">年化收益差</b>
            先把股票和债券的累计收益分别按复利折算到每年，再用股票年化收益率减去债券年化收益率。正数表示股票领先，负数表示债券领先，方便比较不同年限。
          </p>
          <p>
            图中两条曲线都从 100 起步，展示累计表现。自 {win.sampleFrom} 起，每个交易日往前看{' '}
            {win.years} 年，共得到 {win.sampleSize}{' '}
            个样本。历史分位表示其中收益差不高于当前值的比例，买线和卖线分别取第 {data.buyPct}% 和第{' '}
            {data.sellPct}% 分位。
          </p>
        </>
      }
    >
      <div className="space-y-4">
        {/* 4 Summary Tiles */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-xs text-ink-dim">
              {stockName}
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
            <div className="mt-1 font-mono text-xs tabular-nums text-ink-muted">
              年化 <span className={chgTone(annStock)}>{fmtSigned(annStock, 2)}</span>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-xs text-ink-dim">
              {bondName}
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
            <div className="mt-1 font-mono text-xs tabular-nums text-ink-muted">
              年化 <span className={chgTone(annBond)}>{fmtSigned(annBond, 2)}</span>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-xs text-ink-dim">年化收益差 · 近 {win.years} 年</div>
            <div
              className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${chgTone(spread)}`}
            >
              {fmtSigned(spread, 2, ' 百分点/年')}
            </div>
            <div className="mt-1.5 font-mono text-xs tabular-nums text-ink-muted">
              {annualLines ? (
                <>
                  买线 ≤ {fmtNum(win.buyLine, 2)} · 卖线 ≥ {fmtNum(win.sellLine, 2)} 百分点/年
                </>
              ) : (
                '年化参考线待更新'
              )}
            </div>
            <div className="mt-1 font-mono text-xs tabular-nums text-ink-muted">
              累计收益差 {fmtSigned(win.cumSpread ?? win.gainStock - win.gainBond, 2, ' 百分点')}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface/80 p-4">
            <div className="font-mono text-xs text-ink-dim">历史滚动分位 · 股票未领先天数</div>
            <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
              {win.pct.toFixed(1)}%
            </div>
            <div className="mt-1.5 font-mono text-xs tabular-nums text-ink-muted">
              未领先 {win.negDays} 日（{win.negPct.toFixed(1)}%）
              {win.lastNeg ? ` · 最近 ${win.lastNeg}` : ''}
            </div>
          </div>
        </div>

        {/* Chart & Gauge Card */}
        <div className="space-y-4 rounded-xl border border-line bg-surface/80 p-5">
          <InteractiveDualSpreadChart
            series={win.series}
            stockName={stockName}
            bondName={bondName}
          />
          <div className="space-y-2.5 border-t border-line-subtle pt-4">
            <PercentileGauge
              pct={win.pct}
              buyPct={data.buyPct}
              sellPct={data.sellPct}
              leftLabel="股票相对表现偏弱"
              rightLabel="股票相对表现偏强"
            />
            <p className="text-xs leading-relaxed text-ink-2">{localizeRadarText(win.verdict)}</p>
          </div>
        </div>
      </div>
    </ModuleShell>
  );
}
