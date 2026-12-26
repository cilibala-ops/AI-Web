import { ArrowDownRight } from 'lucide-react';
import type { ETFPublicDashboard } from '../../lib/etfTypes';
import { formatSignedPct, formatSignedYi, ratioBarPercent } from './etfMath';

function verdictTitleTone(level: ETFPublicDashboard['verdict']['level']): string {
  if (level === 'hot') return 'text-gain';
  if (level === 'mid') return 'text-status-limited';
  return 'text-ink';
}

function ratioFillClass(level: ETFPublicDashboard['verdict']['level']): string {
  if (level === 'hot') return 'bg-gain';
  if (level === 'mid') return 'bg-status-limited';
  return 'bg-accent';
}

function signedTone(v: number): string {
  if (v > 0.005) return 'text-gain';
  if (v < -0.005) return 'text-loss';
  return 'text-ink-muted';
}

export function EtfVerdictHero({ data }: { data: ETFPublicDashboard }) {
  const { verdict, thresholds, marketState, tradeDateLabel, coreSummary } = data;
  const isIntraday = marketState === 'live' || marketState === 'lunch';
  const ratioPct = ratioBarPercent(verdict.ratio, 2.5);
  const thresholdPct = ratioBarPercent(thresholds.strongRatio, 2.5);
  const contextLabel = isIntraday
    ? `盘中实时评估 · ${tradeDateLabel || data.tradeDate}`
    : `最近交易日复盘 · ${tradeDateLabel || data.tradeDate}`;

  return (
    <section aria-label="今日信号结论与核心指标" className="border-b border-line">
      {/* Main Verdict Band */}
      <div data-level={verdict.level} className="etf-verdict-card px-6 py-7 sm:px-10 sm:py-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs tracking-[0.14em] text-ink-dim">
              <span>01 / 今日信号研判</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-ink-muted">{contextLabel}</span>
            </div>

            <h2
              className={`mt-2.5 text-2xl font-semibold tracking-[-0.02em] sm:text-3xl ${verdictTitleTone(verdict.level)}`}
            >
              {verdict.title}
            </h2>

            <p className="mt-2.5 max-w-3xl text-xs leading-relaxed text-ink-body sm:text-[13.5px]">
              {verdict.summary}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-dim">
              <span>
                口径仅汇总{' '}
                <strong className="font-mono font-medium text-ink-2">{coreSummary.count}</strong>{' '}
                只核心宽基
              </span>
              {verdict.tailPct !== null &&
                verdict.tailPct !== undefined &&
                verdict.tail20AvgPct !== null &&
                verdict.tail20AvgPct !== undefined && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface/80 px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-ink-2">
                    <span>尾盘占比 {verdict.tailPct.toFixed(1)}%</span>
                    <span className="text-ink-dim">
                      · 20 日均 {verdict.tail20AvgPct.toFixed(1)}%
                    </span>
                  </span>
                )}
              <a
                href="#etf-notes"
                className="inline-flex items-center gap-1 text-ink-muted underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink"
              >
                <span>完整口径与合规说明</span>
                <ArrowDownRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          {/* Right Framed Amplification Callout */}
          <div className="flex shrink-0 items-center justify-between gap-5 rounded-xl border border-dashed border-line-strong bg-surface/80 px-5 py-4 lg:min-w-[200px] lg:flex-col lg:items-end lg:justify-center lg:gap-1.5">
            <div className="font-mono text-xs tracking-[0.12em] text-ink-dim">
              {verdict.ratioLabel}
            </div>
            <div
              className={`font-mono text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl ${verdictTitleTone(verdict.level)}`}
            >
              {verdict.ratio > 0 ? `${verdict.ratio.toFixed(2)}×` : '—'}
            </div>
            {isIntraday && verdict.rawDailyRatio > 0 && (
              <div className="font-mono text-[11px] tabular-nums text-ink-dim">
                已达全天日均 {verdict.rawDailyRatio.toFixed(2)}×
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Seamless 4-Column Telemetry KPI Bar */}
      <div className="grid divide-y divide-line border-t border-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="px-6 py-5 sm:px-7">
          <div className="font-mono text-xs tracking-[0.12em] text-ink-dim">汪汪队合计成交额</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-ink">
            {verdict.totalTurnoverYi > 0 ? `${verdict.totalTurnoverYi.toFixed(1)} 亿` : '—'}
          </div>
          <div className="mt-1.5 font-mono text-xs tabular-nums text-ink-muted">
            20 日均额{' '}
            {verdict.avg20TurnoverYi > 0 ? `${verdict.avg20TurnoverYi.toFixed(1)} 亿` : '—'}
          </div>
        </div>

        <div className="px-6 py-5 sm:px-7">
          <div className="flex items-center justify-between font-mono text-xs tracking-[0.12em] text-ink-dim">
            <span>成交额放大倍数</span>
            <span className="tabular-nums text-ink-muted">
              强信号 {thresholds.strongRatio.toFixed(1)}×
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-ink">
            {verdict.ratio > 0 ? `${verdict.ratio.toFixed(2)}×` : '—'}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <div className="etf-ratio-track flex-1" aria-hidden="true">
              <div
                className={`etf-ratio-fill ${ratioFillClass(verdict.level)}`}
                style={{ width: `${ratioPct.toFixed(1)}%` }}
              />
              <span
                className="etf-ratio-threshold"
                style={{ left: `${thresholdPct.toFixed(1)}%` }}
                title={`强信号阈值 ${thresholds.strongRatio.toFixed(1)}×`}
              />
            </div>
            <span className="font-mono text-[11px] tabular-nums text-ink-dim">
              {isIntraday ? `进度 ${verdict.expectedProgressPct.toFixed(0)}%` : '全天口径'}
            </span>
          </div>
        </div>

        <div className="px-6 py-5 sm:px-7">
          <div className="font-mono text-xs tracking-[0.12em] text-ink-dim">合计主动净买入</div>
          <div
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${signedTone(verdict.totalNetBuyYi)}`}
          >
            {verdict.totalTurnoverYi > 0 ? formatSignedYi(verdict.totalNetBuyYi, 2) : '—'}
          </div>
          <div className="mt-1.5 font-mono text-xs text-ink-muted">外盘与内盘主动买卖口径推算</div>
        </div>

        <div className="px-6 py-5 sm:px-7">
          <div className="font-mono text-xs tracking-[0.12em] text-ink-dim">池内加权涨跌</div>
          <div
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${signedTone(verdict.weightedChangePct)}`}
          >
            {verdict.totalScaleYi > 0 ? formatSignedPct(verdict.weightedChangePct, 2) : '—'}
          </div>
          <div className="mt-1.5 font-mono text-xs tabular-nums text-ink-muted">
            规模加权 · {tradeDateLabel || data.tradeDate}
          </div>
        </div>
      </div>
    </section>
  );
}
