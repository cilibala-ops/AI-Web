import { ArrowRightLeft, Ban, CheckCircle2, Shield, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { RadarDualSnapshot, RadarModuleHealth } from '../../lib/api';
import {
  chgTone,
  fmtNum,
  fmtSigned,
  InteractiveAreaChart,
  ModuleShell,
} from './RadarChartPrimitives';
import { formatNumericCode, localizeRadarText, radarAdviceMeta } from './radarLocale';

export function DualMomentumSection({
  indexLabel,
  title,
  subtitle,
  data,
  health,
}: {
  indexLabel: string;
  title: string;
  subtitle?: string;
  data?: RadarDualSnapshot | null;
  health?: RadarModuleHealth;
}) {
  const [ledgerTab, setLedgerTab] = useState<'legs' | 'trades'>('legs');
  const [curveMode, setCurveMode] = useState<'blend' | 'full'>('blend');

  if (!data) {
    return (
      <ModuleShell
        id="radar-dual"
        indexLabel={indexLabel}
        title={title}
        subtitle={subtitle}
        staleDate={health?.dataDate}
        errorMsg={health?.errorMsg}
      >
        <div className="rounded-xl border border-line bg-surface/80 p-8 text-center font-mono text-xs text-ink-muted">
          正在等待双动量轮动数据首次同步…
        </div>
      </ModuleShell>
    );
  }

  const badge = radarAdviceMeta(data.advice.type);
  const premRow = data.rows.find((r) => r.prem !== null && r.prem !== undefined);
  const premCapPct = data.params.premLimit * 100;
  const curWeightPct = Math.round(data.blend.curW * 100);
  const avgWeightPct = Math.round(data.blend.avgW * 100);
  const activeNav = curveMode === 'blend' ? data.blend.nav : data.nav;
  const activeMetrics = curveMode === 'blend' ? data.blend : data.backtest;
  const cashDisplayName = localizeRadarText(data.blend.cashName);

  return (
    <ModuleShell
      id="radar-dual"
      indexLabel={indexLabel}
      title={title}
      subtitle={subtitle}
      staleDate={data.at}
      errorMsg={health?.errorMsg}
      rightSlot={
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setCurveMode('blend')}
            className={`rounded-full px-3.5 py-1.5 transition-all ${
              curveMode === 'blend'
                ? 'bg-accent font-semibold text-accent-ink shadow-xs'
                : 'border border-line bg-bg/70 text-ink-muted hover:border-line-strong hover:text-ink'
            }`}
          >
            目标波动率口径（{Math.round(data.blend.volTarget * 100)}%）
          </button>
          <button
            type="button"
            onClick={() => setCurveMode('full')}
            className={`rounded-full px-3.5 py-1.5 transition-all ${
              curveMode === 'full'
                ? 'bg-accent font-semibold text-accent-ink shadow-xs'
                : 'border border-line bg-bg/70 text-ink-muted hover:border-line-strong hover:text-ink'
            }`}
          >
            策略满仓
          </button>
        </div>
      }
      methodology={
        <>
          <p>
            <b className="text-ink-2">趋势得分</b>根据近 {data.params.maFast}{' '}
            个交易日的后复权收盘价估算
            {data.params.slopeDays} 日涨幅，走势越平稳，保留的分数越多。收盘价高于
            {data.params.maFast} 日和 {data.params.maSlow} 日均线、得分为正才达标。先按得分取前
            {data.params.topN} 名，再选近 {data.params.volWin} 日波动最小的基金。
          </p>
          <p>
            <b className="text-ink-2">换仓规则</b>以收盘信号为准，次日开盘成交。策略净值高于
            {data.params.minHoldMa} 日均线时至少持有 {data.params.minHoldBull} 日，其余情况至少
            {data.params.minHoldBear}{' '}
            日，防守基金不受锁定期限制。当前持仓仍达标时，候选基金的波动率还须降低至少
            {(data.params.switchThr * 100).toFixed(0)}%。跨境基金相对最新公布净值的溢价超过
            {premCapPct.toFixed(0)}% 时，暂缓买入。
          </p>
          <p>
            <b className="text-ink-2">仓位与成本</b>根据近 {data.blend.volWin}{' '}
            日的波动调整策略仓位，目标波动率
            {(data.blend.volTarget * 100).toFixed(0)}%，仓位下限{' '}
            {(data.blend.volFloor * 100).toFixed(0)}%，其余资金配置{cashDisplayName}。
            首次配置后，目标仓位与当前仓位相差至少 5 个百分点才调仓，按变动金额计入
            {(data.params.cost * 100).toFixed(2)}% 的单边成本。计算夏普比率时，每日收益先扣除
            {cashDisplayName}的当日收益。
          </p>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Column: Active Signal + Allocation + Qualification Table */}
        <div className="min-w-0 space-y-4 lg:col-span-6">
          {/* Active Directive Card */}
          <div className="rounded-xl border border-line bg-surface/80 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-ink-dim">
              <span>当前信号 · {data.at} 收盘后</span>
              <span>策略持仓自 {data.holdSince}</span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <div className="text-2xl font-semibold tracking-tight text-ink">
                {localizeRadarText(data.advice.name || data.targetName)}
              </div>
              <span className="font-mono text-xs tabular-nums text-ink-dim">
                {formatNumericCode(data.advice.to || data.targetCode)}
              </span>
              <span
                className={`ml-auto inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs font-medium ${badge.pillCls}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${badge.dotCls}`} />
                {badge.label}
              </span>
            </div>

            <p className="mt-2.5 text-xs leading-relaxed text-ink-2">
              {localizeRadarText(data.advice.text)}
            </p>

            {/* Allocation & Cross-Border Premium Gauges */}
            <div className="mt-4 grid grid-cols-1 gap-3 border-t border-line-subtle pt-4 sm:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-line-subtle bg-bg/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 font-mono text-xs">
                  <span className="whitespace-nowrap text-ink-dim">波动率目标仓位</span>
                  <span className="whitespace-nowrap font-semibold text-ink tabular-nums">
                    策略 {curWeightPct}% / {cashDisplayName} {100 - curWeightPct}%
                  </span>
                </div>
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-700"
                    style={{ width: `${curWeightPct}%` }}
                  />
                </div>
                <div className="font-mono text-[11px] text-ink-dim">
                  历史平均仓位 {avgWeightPct}%（目标波动 {Math.round(data.blend.volTarget * 100)}%）
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-line-subtle bg-bg/50 p-3.5">
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="text-ink-dim">跨境溢价风控</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      premRow && (premRow.prem ?? 0) > premCapPct
                        ? 'text-status-limited'
                        : 'text-ink'
                    }`}
                  >
                    {premRow?.prem !== null && premRow?.prem !== undefined
                      ? `${premRow.prem.toFixed(2)}% / ${premCapPct.toFixed(0)}%`
                      : '—'}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${
                      premRow && (premRow.prem ?? 0) > premCapPct ? 'bg-status-limited' : 'bg-loss'
                    }`}
                    style={{
                      width: `${Math.min(100, Math.max(0, ((premRow?.prem ?? 0) / Math.max(premCapPct * 1.4, 1)) * 100))}%`,
                    }}
                  />
                </div>
                <div className="font-mono text-[11px] text-ink-dim">
                  {data.premDate ? `净值日 ${data.premDate}` : '实时监控'}
                  {premRow?.blocked ? ' · 已触发溢价拦截' : ' · 未超限'}
                </div>
              </div>
            </div>
          </div>

          {/* Qualification Table */}
          <div className="overflow-hidden rounded-xl border border-line bg-surface/80">
            <div className="flex items-center justify-between border-b border-line-subtle bg-surface-2/60 px-4 py-3">
              <span className="font-mono text-xs font-semibold text-ink">
                候选池趋势体检（后复权）
              </span>
              <span className="font-mono text-xs tabular-nums text-ink-dim">
                达标 {data.rows.filter((r) => r.pass).length}/{data.rows.length}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse whitespace-nowrap font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-line-subtle bg-bg/40 text-xs text-ink-dim">
                    <th className="px-3.5 py-2.5 text-left font-normal">标的</th>
                    <th className="px-2.5 py-2.5 text-right font-normal">收盘</th>
                    <th className="px-2.5 py-2.5 text-right font-normal">
                      {data.params.maFast}日线
                    </th>
                    <th className="px-2.5 py-2.5 text-right font-normal">
                      {data.params.maSlow}日线
                    </th>
                    <th className="px-2.5 py-2.5 text-right font-normal">趋势得分</th>
                    <th className="px-2.5 py-2.5 text-right font-normal">波动</th>
                    <th className="px-3.5 py-2.5 text-right font-normal">状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {data.rows.map((r) => {
                    const overFast = r.close > r.ma20;
                    const overSlow = r.close > r.ma60;
                    return (
                      <tr key={r.code} className="transition-colors hover:bg-surface-hover/80">
                        <td className="px-3.5 py-2.5 text-left font-sans">
                          <div className="flex items-center gap-1.5 font-medium text-ink">
                            <span>{localizeRadarText(r.name)}</span>
                            {r.code === data.params.defenseCode && (
                              <Shield className="h-3 w-3 text-ink-dim" aria-label="防守基金" />
                            )}
                          </div>
                          <div className="font-mono text-[11px] text-ink-dim">
                            {formatNumericCode(r.code)}
                          </div>
                        </td>
                        <td
                          className={`px-2.5 py-2.5 text-right ${overFast ? 'text-gain' : 'text-loss'}`}
                        >
                          {fmtNum(r.close, 3)}
                        </td>
                        <td
                          className={`px-2.5 py-2.5 text-right ${overFast ? 'text-gain' : 'text-loss'}`}
                        >
                          {fmtNum(r.ma20, 3)}
                        </td>
                        <td
                          className={`px-2.5 py-2.5 text-right ${overSlow ? 'text-gain' : 'text-loss'}`}
                        >
                          {fmtNum(r.ma60, 3)}
                        </td>
                        <td className={`px-2.5 py-2.5 text-right ${chgTone(r.slope)}`}>
                          {fmtSigned(r.slope, 2)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-ink-2">{fmtNum(r.vol, 1)}%</td>
                        <td className="px-3.5 py-2.5 text-right">
                          {r.pass ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-gain">
                              <CheckCircle2 className="h-3 w-3" />
                              达标{r.rank ? ` 第${r.rank}` : ''}
                            </span>
                          ) : r.blocked ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-status-limited">
                              <Ban className="h-3 w-3" /> 溢价超限
                            </span>
                          ) : (
                            <span className="text-ink-dim">未达标</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column: Simulated Account KPI + Interactive Curve + Tabbed Ledger */}
        <div className="min-w-0 space-y-4 lg:col-span-6">
          <div className="rounded-xl border border-line bg-surface/80 p-5">
            {/* Open leg headline */}
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-x-1.5 font-mono text-xs text-ink-dim">
                  <span>模拟实盘账户 ·</span>
                  <span className="whitespace-nowrap">
                    {data.backtest.from} ~ {data.backtest.to}
                  </span>
                </div>
                {data.liveLeg && (
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                    <span
                      className={`font-mono text-2xl font-semibold tabular-nums ${chgTone(data.liveLeg.ret)}`}
                    >
                      {fmtSigned(data.liveLeg.ret, 2)}
                    </span>
                    <span
                      className={`rounded-full border border-line-subtle bg-bg/60 px-2.5 py-0.5 font-mono text-xs ${chgTone(data.liveLeg.dayRet)}`}
                    >
                      当日 {fmtSigned(data.liveLeg.dayRet, 2)}
                    </span>
                  </div>
                )}
              </div>
              {data.liveLeg && (
                <div className="text-left font-mono text-xs text-ink-muted sm:text-right">
                  <div className="font-sans font-medium text-ink">
                    当前持仓 {localizeRadarText(data.liveLeg.name)}
                  </div>
                  <div className="text-[11px] text-ink-dim">
                    {data.liveLeg.buyDate} 建仓 · 已持 {data.liveLeg.holdDays} 日
                  </div>
                </div>
              )}
            </div>

            {/* 4 KPI Tiles */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-line-subtle bg-bg/50 p-3">
                <div className="font-mono text-[11px] text-ink-dim">全期累计</div>
                <div
                  className={`mt-1 font-mono text-base font-semibold tabular-nums ${chgTone(activeMetrics.total)}`}
                >
                  {fmtSigned(activeMetrics.total, 1)}
                </div>
              </div>
              <div className="rounded-xl border border-line-subtle bg-bg/50 p-3">
                <div className="font-mono text-[11px] text-ink-dim">年化收益</div>
                <div
                  className={`mt-1 font-mono text-base font-semibold tabular-nums ${chgTone(activeMetrics.ann)}`}
                >
                  {fmtSigned(activeMetrics.ann, 1)}
                </div>
              </div>
              <div className="rounded-xl border border-line-subtle bg-bg/50 p-3">
                <div className="font-mono text-[11px] text-ink-dim">最大回撤</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-loss">
                  -{fmtNum(activeMetrics.mdd, 1)}%
                </div>
              </div>
              <div className="rounded-xl border border-line-subtle bg-bg/50 p-3">
                <div className="font-mono text-[11px] text-ink-dim">夏普 / 卡玛</div>
                <div className="mt-1 whitespace-nowrap font-mono text-[15px] font-semibold tabular-nums text-ink sm:text-base">
                  {fmtNum(activeMetrics.sharpe, 2)} / {fmtNum(activeMetrics.calmar, 2)}
                </div>
              </div>
            </div>

            {/* Interactive Equity Curve */}
            <div className="mt-4 border-t border-line-subtle pt-4">
              <InteractiveAreaChart
                points={activeNav}
                color="var(--accent)"
                height={158}
                valueDigits={3}
                ariaLabel="双动量低波轮动模拟账户净值曲线"
              />
            </div>
          </div>

          {/* Tabbed Sub-ledger */}
          <div className="overflow-hidden rounded-xl border border-line bg-surface/80">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle bg-surface-2/60 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLedgerTab('legs')}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-xs transition-all ${
                    ledgerTab === 'legs'
                      ? 'bg-accent font-semibold text-accent-ink'
                      : 'border border-line bg-bg/70 text-ink-muted hover:text-ink'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  波段账本（{data.account.nLegs}）
                </button>
                <button
                  type="button"
                  onClick={() => setLedgerTab('trades')}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-xs transition-all ${
                    ledgerTab === 'trades'
                      ? 'bg-accent font-semibold text-accent-ink'
                      : 'border border-line bg-bg/70 text-ink-muted hover:text-ink'
                  }`}
                >
                  <ArrowRightLeft className="h-3 w-3" />
                  最近换仓（{data.trades?.length ?? 0}）
                </button>
              </div>
              <span className="font-mono text-xs tabular-nums text-ink-dim">
                胜率 {fmtNum(data.account.winRate, 1)}% · 均 {fmtSigned(data.account.avgLeg, 2)}
              </span>
            </div>

            <div className="max-h-56 divide-y divide-line-subtle overflow-y-auto px-4 font-mono text-xs tabular-nums">
              {ledgerTab === 'legs' ? (
                data.legs?.length > 0 ? (
                  [...data.legs].reverse().map((lg, i) => (
                    <div
                      key={`${lg.buyDate}-${lg.code}-${i}`}
                      className="flex items-center justify-between gap-2 py-2.5"
                    >
                      <span className="w-20 shrink-0 text-ink-dim">{lg.buyDate.slice(2)}</span>
                      <span className="min-w-0 flex-1 truncate font-sans text-ink-2">
                        {localizeRadarText(lg.name)}
                        <span className="ml-1.5 font-mono text-[11px] text-ink-dim">
                          {lg.holdDays}日
                        </span>
                      </span>
                      <span className="hidden text-ink-dim sm:inline">
                        {fmtNum(lg.buyPx, 3)} → {fmtNum(lg.sellPx, 3)}
                      </span>
                      <span className={`w-16 text-right font-semibold ${chgTone(lg.ret)}`}>
                        {fmtSigned(lg.ret, 2)}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="py-6 text-center text-ink-dim">暂无波段记录</div>
                )
              ) : data.trades?.length > 0 ? (
                [...data.trades].reverse().map((tr, i) => (
                  <div
                    key={`${tr.date}-${i}`}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <span className="w-24 shrink-0 text-ink-dim">{tr.date}</span>
                    <span className="min-w-0 flex-1 truncate font-sans text-ink-2">
                      {localizeRadarText(tr.from)} →{' '}
                      <b className="text-ink">{localizeRadarText(tr.to)}</b>
                    </span>
                    <span className="w-12 text-right text-ink-dim">{tr.holdDays}日</span>
                  </div>
                ))
              ) : (
                <div className="py-6 text-center text-ink-dim">暂无换仓记录</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </ModuleShell>
  );
}
