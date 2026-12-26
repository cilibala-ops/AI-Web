import { RefreshCw, Search, X } from 'lucide-react';
import { Fragment, useDeferredValue, useMemo, useState } from 'react';
import type {
  ETFCoreSummary,
  ETFScopeFilter,
  ETFSortKey,
  ETFSparkPoint,
  PublicETFItem,
} from '../../lib/etfTypes';
import { CooldownTicker } from '../layout/CooldownTicker';
import { SegmentedNav } from '../layout/SegmentedNav';
import {
  filterAndSortETFs,
  formatShortDate,
  formatSignedPct,
  formatSignedYi,
  ratioBarPercent,
} from './etfMath';

function signedTone(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'text-ink-muted';
  if (v > 0.005) return 'text-gain';
  if (v < -0.005) return 'text-loss';
  return 'text-ink-muted';
}

function TurnoverSparkline({
  points,
  isHot,
}: {
  points: readonly ETFSparkPoint[];
  isHot: boolean;
}) {
  if (!points.length) {
    return <span className="font-mono text-[11px] text-ink-faint">—</span>;
  }
  const W = 78;
  const H = 24;
  let maxVal = 0.01;
  for (const pt of points) {
    if (pt.turnoverYi > maxVal) maxVal = pt.turnoverYi;
  }
  const n = points.length;
  const step = W / Math.max(1, n);
  const barW = Math.max(1.2, step - 0.8);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      className="ml-auto block shrink-0"
      aria-label={`近 ${n} 日成交额微型柱图`}
    >
      {points.map((pt, idx) => {
        const isLast = idx === n - 1;
        const h = Math.max(1.5, (pt.turnoverYi / maxVal) * (H - 2));
        return (
          <rect
            key={`${pt.date}-${idx}`}
            x={(idx * step).toFixed(1)}
            y={(H - h).toFixed(1)}
            width={barW.toFixed(1)}
            height={h.toFixed(1)}
            rx={0.5}
            fill={isLast ? (isHot ? 'var(--gain)' : 'var(--accent)') : 'var(--line-strong)'}
            fillOpacity={isLast ? 1 : 0.72}
          >
            <title>
              {pt.date} · {pt.turnoverYi.toFixed(2)} 亿
            </title>
          </rect>
        );
      })}
    </svg>
  );
}

function ETFRow({
  item,
  isIntraday,
  strongRatio,
  midRatio,
}: {
  item: PublicETFItem;
  isIntraday: boolean;
  strongRatio: number;
  midRatio: number;
}) {
  const isHot = item.ratio >= strongRatio;
  const isMid = !isHot && item.ratio >= midRatio;
  const ratioPct = ratioBarPercent(item.ratio, 2.5);
  const barTone = isHot ? 'bg-gain' : isMid ? 'bg-status-limited' : 'bg-accent/70';

  let shareSub = '申赎待积累';
  let shareSubTone = 'text-ink-faint';
  if (item.shareStale) {
    shareSub = '份额源未日更';
    shareSubTone = 'text-status-limited';
  } else if (item.shareFlowYi !== null && item.shareFlowYi !== undefined && item.prevShareDate) {
    const sign = item.shareFlowYi > 0.005 ? '+' : '';
    shareSub = `较${formatShortDate(item.prevShareDate)} ${sign}${item.shareFlowYi.toFixed(2)}亿`;
    shareSubTone = signedTone(item.shareFlowYi);
  }

  return (
    <tr className="etf-data-row border-t border-line-subtle transition-colors">
      <td className="whitespace-nowrap py-2.5 pr-2.5 pl-4 align-middle">
        <div className="flex items-center gap-1.5">
          <span className="font-medium text-ink">{item.name}</span>
          <span
            className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[10px] leading-none ${
              item.group === 'core'
                ? 'border-gain/35 bg-gain/10 text-gain'
                : 'border-line bg-surface-2 text-ink-dim'
            }`}
          >
            {item.group === 'core' ? '核心' : '观察'}
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-ink-dim">
          <span>{item.code}</span>
          <span>·</span>
          <span>{item.market === 'sh' ? '沪市' : '深市'}</span>
        </div>
      </td>

      <td className="whitespace-nowrap px-2.5 py-2.5 align-middle text-xs text-ink-muted">
        {item.indexName}
      </td>

      <td className="whitespace-nowrap px-2.5 py-2.5 text-right align-middle font-mono text-xs tabular-nums text-ink-2">
        {item.scaleYi > 0 ? item.scaleYi.toFixed(1) : '—'}
      </td>

      <td className="whitespace-nowrap px-2.5 py-2.5 text-right align-middle font-mono text-xs font-semibold tabular-nums text-ink">
        {item.turnoverYi > 0 ? item.turnoverYi.toFixed(2) : '—'}
      </td>

      <td className="whitespace-nowrap px-2.5 py-2.5 text-right align-middle">
        <div className="flex flex-col items-end gap-1">
          <span
            className={`font-mono text-xs font-semibold tabular-nums ${
              isHot ? 'text-gain' : isMid ? 'text-status-limited' : 'text-ink-2'
            }`}
          >
            {item.ratio > 0 ? `${item.ratio.toFixed(2)}×` : '—'}
          </span>
          <div className="h-1 w-12 overflow-hidden rounded-full bg-line" aria-hidden="true">
            <div className={`h-full rounded-full ${barTone}`} style={{ width: `${ratioPct}%` }} />
          </div>
          {isIntraday && item.rawDailyRatio > 0 && (
            <span className="font-mono text-[10px] tabular-nums text-ink-dim">
              日均 {item.rawDailyRatio.toFixed(2)}×
            </span>
          )}
        </div>
      </td>

      <td
        className={`whitespace-nowrap px-2.5 py-2.5 text-right align-middle font-mono text-xs font-medium tabular-nums ${signedTone(item.activeNetBuyYi)}`}
      >
        {item.turnoverYi > 0 ? formatSignedYi(item.activeNetBuyYi, 2) : '—'}
      </td>

      <td
        className={`whitespace-nowrap px-2.5 py-2.5 text-right align-middle font-mono text-xs font-medium tabular-nums ${signedTone(item.changePct)}`}
      >
        {item.price > 0 ? formatSignedPct(item.changePct, 2) : '—'}
      </td>

      <td className="whitespace-nowrap px-2.5 py-2.5 text-right align-middle">
        <div className="flex items-center justify-end gap-1 font-mono text-xs tabular-nums text-ink-2">
          {item.shareSource === 'sse' && (
            <span
              title="数据来自上交所官方日份额统计"
              className="rounded border border-line bg-surface-2 px-1 py-0.5 text-[9px] leading-none text-ink-dim"
            >
              官方
            </span>
          )}
          <span>{item.sharesYi > 0 ? item.sharesYi.toFixed(2) : '—'}</span>
        </div>
        <div className={`mt-0.5 font-mono text-[10px] tabular-nums ${shareSubTone}`}>
          {shareSub}
        </div>
      </td>

      <td className="whitespace-nowrap px-2.5 py-2.5 text-right align-middle">
        <TurnoverSparkline points={item.sparkline} isHot={isHot} />
      </td>

      <td className="whitespace-nowrap py-2.5 pr-4 pl-2.5 text-right align-middle font-mono text-xs tabular-nums text-ink-muted">
        {item.huijinSharesYi !== null && item.huijinSharesYi !== undefined
          ? item.huijinSharesYi.toFixed(1)
          : '—'}
      </td>
    </tr>
  );
}

export function EtfPoolTable({
  items,
  coreSummary,
  ratioLabel,
  isIntraday,
  strongRatio,
  midRatio,
  quoteTime,
  autoRefresh,
  onToggleAutoRefresh,
  refreshing,
  cooldownUntil,
  onRefresh,
}: {
  items: readonly PublicETFItem[];
  coreSummary: ETFCoreSummary;
  ratioLabel: string;
  isIntraday: boolean;
  strongRatio: number;
  midRatio: number;
  quoteTime: string;
  autoRefresh: boolean;
  onToggleAutoRefresh: (checked: boolean) => void;
  refreshing: boolean;
  cooldownUntil: number;
  onRefresh: () => void;
}) {
  const [scope, setScope] = useState<ETFScopeFilter>('all');
  const [sortKey, setSortKey] = useState<ETFSortKey>('default');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  const counts = useMemo(() => {
    let core = 0;
    let watch = 0;
    for (const it of items) {
      if (it.group === 'core') core++;
      else watch++;
    }
    return { all: items.length, core, watch };
  }, [items]);

  const grouped = useMemo(
    () => filterAndSortETFs(items, { scope, query: deferredQuery, sortKey }),
    [items, scope, deferredQuery, sortKey]
  );

  const visibleTotal = grouped.core.length + grouped.watch.length;
  const compactRatioHeader = isIntraday
    ? '同时点倍数'
    : ratioLabel === '较20日均额'
      ? '较20日均'
      : ratioLabel;

  return (
    <section
      id="etf-pool"
      aria-label="宽基 ETF 跟踪明细表"
      className="scroll-mt-20 border-b border-line px-6 py-8 sm:px-10 sm:py-10"
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-xs tracking-[0.18em] text-ink-dim">宽基跟踪明细</div>
          <h2 className="mt-1.5 text-xl font-semibold tracking-[-0.02em] text-ink sm:text-2xl">
            池内 ETF 成交与资金动向
          </h2>
        </div>
        <div className="font-mono text-xs tabular-nums text-ink-dim">
          {quoteTime ? `行情时间 ${quoteTime}` : '等待实时行情连接'}
        </div>
      </div>

      {/* Filter & Refresh Controls Toolbar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedNav label="筛选池范围" activeId={scope}>
            {(
              [
                ['all', `全部 (${counts.all})`],
                ['core', `汪汪队重点 (${counts.core})`],
                ['watch', `扩展观察 (${counts.watch})`],
              ] as const
            ).map(([key, label]) => {
              const active = scope === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setScope(key)}
                  className={`relative z-[1] whitespace-nowrap px-3 py-1.5 text-xs transition-colors ${
                    active
                      ? 'bg-accent font-semibold text-accent-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </SegmentedNav>

          <select
            aria-label="表格排序方式"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as ETFSortKey)}
            className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs text-ink-2 transition-colors hover:border-line-strong hover:text-ink focus:border-accent focus:outline-none"
          >
            <option value="default">排序：汇金持仓优先</option>
            <option value="turnover">排序：今日成交额</option>
            <option value="ratio">排序：放量倍数</option>
            <option value="netBuy">排序：主动净买入</option>
            <option value="scale">排序：最新规模</option>
          </select>

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-ink-dim" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜代码 / 名称 / 指数"
              aria-label="搜索 ETF 代码、名称或跟踪指数"
              className="w-44 rounded-full border border-line bg-surface/80 py-1.5 pr-7 pl-8 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none sm:w-52"
            />
            {query && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => setQuery('')}
                className="absolute right-2.5 text-ink-dim hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={autoRefresh}
            onClick={() => onToggleAutoRefresh(!autoRefresh)}
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition-colors ${
              autoRefresh
                ? 'border-line-strong bg-surface text-ink'
                : 'border-line bg-surface/60 text-ink-dim hover:text-ink-muted'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                autoRefresh ? 'bg-status-open' : 'bg-ink-faint'
              }`}
            />
            <span>盘中自动刷新 · {autoRefresh ? '开' : '关'}</span>
          </button>

          <CooldownTicker untilMs={cooldownUntil}>
            {(cooldown) => (
              <button
                type="button"
                disabled={refreshing || cooldown > 0}
                onClick={onRefresh}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-55"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span className="font-mono tabular-nums">
                  {refreshing ? '刷新中…' : cooldown > 0 ? `冷却 ${cooldown}s` : '立即刷新'}
                </span>
              </button>
            )}
          </CooldownTicker>
        </div>
      </div>

      {/* Rounded Overflow-Clipped Scrollable Table */}
      <div className="etf-table-shell">
        <div className="overflow-x-auto">
          <table className="etf-table w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line font-mono text-[11px] font-medium text-ink-dim">
                <th className="py-3 pr-2.5 pl-4 text-left">ETF</th>
                <th className="px-2.5 py-3 text-left">跟踪指数</th>
                <th className="px-2.5 py-3 text-right">规模(亿)</th>
                <th className="px-2.5 py-3 text-right">成交额(亿)</th>
                <th className="px-2.5 py-3 text-right">{compactRatioHeader}</th>
                <th
                  className="px-2.5 py-3 text-right"
                  title="主动净买入估算 = (外盘 - 内盘) ÷ (外盘 + 内盘) × 成交额"
                >
                  主动净买入①
                </th>
                <th className="px-2.5 py-3 text-right">涨跌</th>
                <th
                  className="px-2.5 py-3 text-right"
                  title="场内最新份额（亿份）及相对上一已记录交易日的估算净申赎金额"
                >
                  份额(亿份)②
                </th>
                <th className="px-2.5 py-3 text-right">近30日成交</th>
                <th className="py-3 pr-4 pl-2.5 text-right">汇金25年报(亿份)</th>
              </tr>
            </thead>
            <tbody>
              {visibleTotal === 0 ? (
                <tr>
                  <td colSpan={10} className="px-6 py-10 text-center text-xs text-ink-dim">
                    未找到匹配「{query}」的跟踪 ETF，请调整搜索关键词或切换范围。
                  </td>
                </tr>
              ) : (
                <Fragment>
                  {grouped.core.length > 0 && (
                    <Fragment>
                      <tr className="etf-group-row border-t border-line-subtle">
                        <td
                          colSpan={10}
                          className="px-4 py-2 font-mono text-[11px] font-medium tracking-[0.06em] text-ink-muted"
                        >
                          汪汪队重点关注（{grouped.core.length} 只 · 计入今日上班信号汇总）
                        </td>
                      </tr>
                      {grouped.core.map((item) => (
                        <ETFRow
                          key={item.code}
                          item={item}
                          isIntraday={isIntraday}
                          strongRatio={strongRatio}
                          midRatio={midRatio}
                        />
                      ))}
                    </Fragment>
                  )}

                  {grouped.watch.length > 0 && (
                    <Fragment>
                      <tr className="etf-group-row border-t border-line">
                        <td
                          colSpan={10}
                          className="px-4 py-2 font-mono text-[11px] font-medium tracking-[0.06em] text-ink-muted"
                        >
                          扩展观察（{grouped.watch.length} 只 · 仅作横向对照，不计入信号汇总）
                        </td>
                      </tr>
                      {grouped.watch.map((item) => (
                        <ETFRow
                          key={item.code}
                          item={item}
                          isIntraday={isIntraday}
                          strongRatio={strongRatio}
                          midRatio={midRatio}
                        />
                      ))}
                    </Fragment>
                  )}
                </Fragment>
              )}

              {/* Always-present Core Pool Summary Row */}
              <tr className="etf-summary-row border-t-2 border-line font-semibold">
                <td className="whitespace-nowrap py-3.5 pr-2.5 pl-4 text-ink">
                  汪汪队合计
                  <span className="ml-2 font-mono text-[11px] font-normal text-ink-dim">
                    {coreSummary.count} 只核心
                  </span>
                </td>
                <td className="whitespace-nowrap px-2.5 py-3.5 text-ink-dim">核心宽基汇总</td>
                <td className="whitespace-nowrap px-2.5 py-3.5 text-right font-mono tabular-nums text-ink">
                  {coreSummary.scaleYi > 0 ? coreSummary.scaleYi.toFixed(1) : '—'}
                </td>
                <td className="whitespace-nowrap px-2.5 py-3.5 text-right font-mono tabular-nums text-ink">
                  {coreSummary.turnoverYi > 0 ? coreSummary.turnoverYi.toFixed(2) : '—'}
                </td>
                <td
                  className={`whitespace-nowrap px-2.5 py-3.5 text-right font-mono tabular-nums ${
                    coreSummary.ratio >= strongRatio
                      ? 'text-gain'
                      : coreSummary.ratio >= midRatio
                        ? 'text-status-limited'
                        : 'text-ink'
                  }`}
                >
                  {coreSummary.ratio > 0 ? `${coreSummary.ratio.toFixed(2)}×` : '—'}
                </td>
                <td
                  className={`whitespace-nowrap px-2.5 py-3.5 text-right font-mono tabular-nums ${signedTone(coreSummary.activeNetBuyYi)}`}
                >
                  {coreSummary.turnoverYi > 0 ? formatSignedYi(coreSummary.activeNetBuyYi, 2) : '—'}
                </td>
                <td
                  className={`whitespace-nowrap px-2.5 py-3.5 text-right font-mono tabular-nums ${signedTone(coreSummary.weightedChangePct)}`}
                >
                  {coreSummary.scaleYi > 0
                    ? formatSignedPct(coreSummary.weightedChangePct, 2)
                    : '—'}
                </td>
                <td className="whitespace-nowrap px-2.5 py-3.5 text-right font-mono tabular-nums text-ink">
                  <div>
                    {coreSummary.totalSharesYi > 0 ? coreSummary.totalSharesYi.toFixed(2) : '—'}
                  </div>
                  {coreSummary.shareFlowYi !== null && coreSummary.shareFlowYi !== undefined && (
                    <div
                      className={`mt-0.5 text-[10px] font-normal ${signedTone(coreSummary.shareFlowYi)}`}
                    >
                      净申赎 {formatSignedYi(coreSummary.shareFlowYi, 2)}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-2.5 py-3.5 text-right font-mono text-[11px] font-normal text-ink-dim">
                  日均{' '}
                  {coreSummary.avg20TurnoverYi > 0
                    ? `${coreSummary.avg20TurnoverYi.toFixed(1)} 亿`
                    : '—'}
                </td>
                <td className="whitespace-nowrap py-3.5 pr-4 pl-2.5 text-right font-mono tabular-nums text-ink-2">
                  {coreSummary.huijinTotalYi > 0 ? coreSummary.huijinTotalYi.toFixed(1) : '—'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Table Footnotes */}
        <div className="space-y-1.5 border-t border-line bg-surface-2/50 px-4 py-3 text-[11px] leading-relaxed text-ink-dim">
          <p>
            <strong className="font-medium text-ink-muted">① 主动净买入：</strong>
            按行情逐笔外盘（主动买入）与内盘（主动卖出）占比估算，即{' '}
            <span className="font-mono text-ink-2">(外盘 − 内盘) ÷ (外盘 + 内盘) × 成交额</span>
            ；反映盘口主动挂单成交方向，并非交易所官方资金净流入。
          </p>
          <p>
            <strong className="font-medium text-ink-muted">② 份额与估算申赎：</strong>
            沪市优先采纳上交所官方每日 ETF 份额（标「官方」），深市采纳行情场内份额；单日申赎金额按{' '}
            <span className="font-mono text-ink-2">(当日份额 − 上一记录日份额) × 成交均价</span>{' '}
            推算，均价缺失或异常时用现价。若同市场行情份额有 ≥70%
            标的与前日完全一致，自动判定「份额源未日更」并避免误报为 0。
          </p>
        </div>
      </div>
    </section>
  );
}
