import { useEffect, useMemo, useState } from 'react';
import {
  api,
  type HoldingAction,
  type Stocks13F,
  type StocksHolding,
  type StocksManager,
} from '../../lib/api';
import { pillButton } from '../layout/pillButton';
import { StockHeading, StockSearchInput, StockXRayLink } from './StockPrimitives';
import { percent, quarter, tone, usd, useSnapshot } from './shared';

const actionStyles: Record<HoldingAction, string> = {
  NEW: 'pill-status-open',
  ADD: 'border-gain/40 bg-gain/12 text-gain',
  TRIM: 'border-loss/40 bg-loss/12 text-loss',
  EXIT: 'pill-status-warn',
  HOLD: 'pill-status-suspended',
};
const actions = {
  ALL: '全部',
  NEW: '新建仓',
  ADD: '加仓',
  TRIM: '减仓',
  HOLD: '持平',
  EXIT: '已清仓',
};
type Filter = keyof typeof actions;
const filters = Object.keys(actions) as Filter[];
const pending = (v: Stocks13F) => v.managers.some((m) => m.status === 'pending');

export function filterHoldings(rows: StocksHolding[], filter: Filter, query: string) {
  const term = query.trim().toLowerCase();
  return rows.filter(
    (h) =>
      (filter === 'ALL' || h.action === filter) &&
      [h.name, h.issuer, h.ticker, h.cusip].some((s) => s.toLowerCase().includes(term))
  );
}

function HoldingCode({ ticker, cusip }: { ticker: string; cusip: string }) {
  return ticker ? (
    <StockXRayLink title="查看个股体检" symbol={`us${ticker}`}>
      {ticker} ↗
    </StockXRayLink>
  ) : (
    <strong className="font-mono">{cusip}</strong>
  );
}

function Action({ action, compact = false }: { action: HoldingAction; compact?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 rounded-full border font-medium ${
        compact ? 'px-1.5 py-px text-[11px] leading-tight' : 'px-2 py-0.5 text-xs'
      } ${actionStyles[action]}`}
    >
      {action === 'NEW' ? '新建' : actions[action]}
    </span>
  );
}

export function ManagerDetail({ manager }: { manager: StocksManager }) {
  const [filter, setFilter] = useState<Filter>('ALL');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(50);
  const [detail, setDetail] = useState(() => api.readCachedStocks13FManager(manager.cik));
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!manager.reportDate) return;
    let alive = true;
    setError(false);
    const cached = api.readCachedStocks13FManager(manager.cik);
    const force = retry > 0 || (!!cached && cached.fetchedAt !== manager.fetchedAt);
    api
      .getStocks13FManager(manager.cik, { force })
      .then((d) => {
        if (alive) setDetail(d);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [manager.cik, manager.fetchedAt, manager.reportDate, retry]);

  const exited = filter === 'EXIT';
  const rows = filterHoldings((exited ? detail?.exited : detail?.holdings) ?? [], filter, query);
  return (
    <section className="mt-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">
            {manager.name} · {manager.fund}
          </h3>
          {detail && (
            <p className="mt-1 text-xs text-ink-muted">
              {detail.reportDate} 对比 {detail.priorDate} · {detail.filingDate} 披露
            </p>
          )}
        </div>
        <div className="relative w-full sm:w-64">
          <StockSearchInput
            value={query}
            aria-label="搜索持仓"
            placeholder="股票代码、名称或 CUSIP"
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(50);
            }}
          />
        </div>
      </div>
      <div className="my-4 flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f}
            className={pillButton(filter === f)}
            aria-pressed={filter === f}
            onClick={() => {
              setFilter(f);
              setLimit(50);
            }}
          >
            {actions[f]}
          </button>
        ))}
      </div>
      {error && (
        <button className="stock-note" onClick={() => setRetry((n) => n + 1)}>
          持仓加载失败，点击重试
        </button>
      )}
      {!detail && !error && (
        <p className="stock-note">
          {manager.status === 'error' ? '暂未取得该机构持仓' : '持仓同步中…'}
        </p>
      )}
      {detail && (
        <>
          <p className="mb-3 text-xs text-ink-muted">
            {exited
              ? '已清仓标的按上季市值排序，市值、股数和权重均为上季数据。'
              : '按本季披露市值排序。'}{' '}
            估算单价为期末市值除以股数，无法推断买入成本。
          </p>
          <div className="stock-table">
            <table>
              <thead className="bg-surface-2/80 font-mono text-xs text-ink-dim">
                <tr>
                  {['标的', '动作', '市值', '组合权重', '股数', '股数环比', '估算单价'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle text-xs">
                {rows.slice(0, limit).map((h) => (
                  <tr key={h.cusip + h.putCall} className="hover:bg-surface-hover/70">
                    <td title={h.issuer + ' · ' + h.class + ' · ' + h.cusip}>
                      <HoldingCode ticker={h.ticker} cusip={h.cusip} />
                      {h.putCall && (
                        <span className="pill-accent-soft ml-2 rounded-full border px-2 py-0.5 text-xs">
                          {h.putCall === 'PUT' ? '看跌' : '看涨'}期权
                        </span>
                      )}
                      <span className="mt-1 block max-w-28 truncate text-xs text-ink-muted sm:max-w-56">
                        {h.name}
                      </span>
                    </td>
                    <td>
                      <Action action={h.action} />
                    </td>
                    <td className="font-mono tabular-nums">{usd(h.valueUSD)}</td>
                    <td className="font-mono tabular-nums">
                      {percent(h.weightPct, false)}
                      <div className="mt-1 ml-auto h-1 w-20 overflow-hidden rounded-full bg-line">
                        <div className="h-full bg-accent" style={{ width: h.weightPct + '%' }} />
                      </div>
                    </td>
                    <td className="font-mono tabular-nums">{h.shares.toLocaleString('en-US')}</td>
                    <td className={`font-mono tabular-nums ${tone(h.shareChangePct)}`}>
                      {percent(h.shareChangePct)}
                      {h.splitAdjusted && (
                        <span
                          className="ml-1.5 rounded border border-line px-1.5 py-0.5 text-xs text-ink-muted"
                          title="根据股数和单价变化推测拆股或并股，已调整上季股数"
                        >
                          已除权
                        </span>
                      )}
                    </td>
                    <td className="font-mono tabular-nums">
                      {h.avgEstPrice == null ? '—' : '$' + h.avgEstPrice.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && <p className="stock-note">没有符合条件的持仓</p>}
          </div>
          {rows.length > limit && (
            <button className={`mt-3 ${pillButton()}`} onClick={() => setLimit((n) => n + 50)}>
              加载更多 · {limit} / {rows.length}
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function Superinvestor13F() {
  const { data, failed, retry } = useSnapshot(api.readCachedStocks13F, api.getStocks13F, pending);
  const [selected, setSelected] = useState('');
  const [limit, setLimit] = useState(30);
  const [fromRanking, setFromRanking] = useState(false);
  useEffect(() => {
    if (fromRanking) {
      document.getElementById('stocks-managers')?.scrollIntoView({ block: 'start' });
      setFromRanking(false);
    }
  }, [fromRanking]);
  const managers = data?.managers ?? [];
  const [byConviction, setByConviction] = useState(false);
  const list = useMemo(() => {
    const items = data?.consensus ?? [];
    return byConviction
      ? [...items].sort((a, b) => (b.convictionScore ?? 0) - (a.convictionScore ?? 0))
      : items;
  }, [data, byConviction]);
  const current = managers.find((m) => m.cik === selected);
  const latest = managers
    .map((m) => m.reportDate)
    .sort()
    .pop();
  const total = managers.reduce((sum, m) => sum + m.totalValueUSD, 0);
  const stale = managers.filter((m) => m.status === 'error');

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <StockHeading eyebrow="机构季报" title="美股大佬 13F 持仓透视镜" />
        <div className="flex flex-wrap gap-2">
          <button
            className={pillButton(!current)}
            aria-pressed={!current}
            onClick={() => setSelected('')}
          >
            大佬共识重仓榜
          </button>
          <button
            className={pillButton(!!current)}
            aria-pressed={!!current}
            disabled={!managers.length}
            onClick={() =>
              setSelected(
                current?.cik || managers.find((m) => m.reportDate)?.cik || managers[0].cik
              )
            }
          >
            单机构持仓透视
          </button>
        </div>
      </div>
      <dl className="my-6 grid grid-cols-1 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface/80 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        {[
          ['最新报告期', quarter(latest || '')],
          ['已同步机构', (data?.synced ?? 0) + ' / ' + (managers.length || 10)],
          ['披露总市值', data?.synced ? usd(total) : '—'],
          ['共识标的', data?.synced ? list.length : '—'],
        ].map(([label, value]) => (
          <div key={label} className="p-5 sm:px-6">
            <dt className="font-mono text-xs text-ink-dim">{label}</dt>
            <dd className="mt-2.5 font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums xl:text-3xl">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {failed && (
        <button className="stock-note" onClick={retry}>
          机构数据加载失败，点击重试
        </button>
      )}
      {stale.length > 0 && (
        <p className="mb-3 text-xs text-ink-muted">
          {stale.map((m) => m.name).join('、')} 暂未更新，保留已有快照。
        </p>
      )}
      {!failed && (!data || pending(data)) && (
        <p className="stock-note" role="status">
          SEC 季报同步中，机构持仓将陆续显示。
        </p>
      )}
      {current ? (
        <>
          <div
            id="stocks-managers"
            className="grid scroll-mt-24 grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5"
          >
            {managers.map((m) => (
              <button
                key={m.cik}
                aria-pressed={current.cik === m.cik}
                className="stock-manager"
                onClick={() => setSelected(m.cik)}
              >
                <span className="flex flex-col items-start gap-1 font-semibold sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <span className="truncate">{m.name}</span>
                  <small className="pill-accent-soft shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium">
                    {m.style}
                  </small>
                </span>
                <span className="mt-1 block truncate text-xs text-ink-muted" title={m.fund}>
                  {m.fund}
                </span>
                <strong className="mt-4 block font-mono text-base sm:text-lg">
                  {m.reportDate ? usd(m.totalValueUSD) : '—'}
                </strong>
                <span className="text-xs text-ink-muted">
                  {quarter(m.reportDate)} · {m.holdingCount} 项
                </span>
              </button>
            ))}
          </div>
          <ManagerDetail key={current.cik} manager={current} />
        </>
      ) : (
        <>
          <p className="mb-4 text-xs leading-6 text-ink-muted">
            按各机构最新披露汇总，报告期可能不同。至少两家共同持有，剔除期权。谷歌和伯克希尔的不同股类合并统计，每家机构只算一次。点击机构可查看完整持仓。
          </p>
          {!!list.length && (
            <>
              <div
                className="mb-3 flex flex-wrap items-center gap-2"
                role="group"
                aria-label="共识榜排序"
              >
                {['按机构家数', '按真重仓共识'].map((label, index) => (
                  <button
                    key={label}
                    type="button"
                    className={pillButton(byConviction === (index === 1))}
                    aria-pressed={byConviction === (index === 1)}
                    onClick={() => {
                      setByConviction(index === 1);
                      setLimit(30);
                    }}
                  >
                    {label}
                  </button>
                ))}
                <span className="text-xs text-ink-muted">
                  真重仓共识综合持有家数、平均仓位和新建或加仓家数。
                </span>
              </div>
              <div className="stock-consensus-list divide-y divide-line-subtle overflow-hidden md:hidden">
                {list.slice(0, limit).map((item, index) => (
                  <article key={item.cusip} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="mt-1 shrink-0 font-mono text-xs tabular-nums text-ink-dim">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0">
                          <HoldingCode ticker={item.ticker} cusip={item.cusip} />
                          <span
                            className="mt-1 block truncate text-xs text-ink-muted"
                            title={item.name}
                          >
                            {item.name}
                          </span>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full border border-line bg-surface-2/80 px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-ink">
                        {item.holderCount} 家机构
                      </span>
                    </div>
                    <dl className="grid grid-cols-2 gap-2 rounded-lg border border-line-subtle bg-surface-2/60 px-3 py-2 text-xs">
                      <div>
                        <dt className="text-[11px] text-ink-dim">平均仓位</dt>
                        <dd className="mt-0.5 font-mono font-semibold tabular-nums text-ink">
                          {percent(item.avgWeightPct, false)}
                        </dd>
                      </div>
                      <div className="text-right">
                        <dt className="text-[11px] text-ink-dim">合计市值</dt>
                        <dd className="mt-0.5 font-mono font-semibold tabular-nums text-ink">
                          {usd(item.totalValueUSD)}
                        </dd>
                      </div>
                    </dl>
                    <div className="grid grid-cols-2 gap-1.5">
                      {item.holders.map((h) => (
                        <button
                          key={h.cik}
                          type="button"
                          onClick={() => {
                            setSelected(h.cik);
                            setFromRanking(true);
                          }}
                          title={quarter(managers.find((m) => m.cik === h.cik)?.reportDate ?? '')}
                          className="stock-holder-chip"
                        >
                          <span className="flex min-w-0 items-center justify-between gap-1">
                            <span className="truncate text-xs font-medium text-ink-2">
                              {h.name}
                            </span>
                            <Action action={h.action} compact />
                          </span>
                          <span className="mt-1 block font-mono text-[11px] tabular-nums text-ink-muted">
                            仓位 {percent(h.weightPct, false)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
              <div className="stock-table hidden md:block">
                <table>
                  <thead className="bg-surface-2/80 font-mono text-xs text-ink-dim">
                    <tr>
                      <th>排名 / 标的</th>
                      <th>机构数</th>
                      <th>平均仓位</th>
                      <th>合计市值</th>
                      <th className="!text-left">持有机构 · 组合权重与动作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle text-xs">
                    {list.slice(0, limit).map((item, index) => (
                      <tr key={item.cusip} className="hover:bg-surface-hover/70">
                        <td className="align-top">
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-xs text-ink-dim">
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            <div>
                              <HoldingCode ticker={item.ticker} cusip={item.cusip} />
                              <span
                                className="mt-1 block max-w-44 truncate text-xs text-ink-muted"
                                title={item.name}
                              >
                                {item.name}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="align-top font-mono tabular-nums">
                          <strong>{item.holderCount}</strong>
                        </td>
                        <td className="align-top font-mono tabular-nums">
                          {percent(item.avgWeightPct, false)}
                        </td>
                        <td className="align-top font-mono tabular-nums">
                          {usd(item.totalValueUSD)}
                        </td>
                        <td className="align-top">
                          <div className="flex min-w-[24rem] flex-wrap gap-2">
                            {item.holders.map((h) => (
                              <button
                                key={h.cik}
                                type="button"
                                onClick={() => {
                                  setSelected(h.cik);
                                  setFromRanking(true);
                                }}
                                title={quarter(
                                  managers.find((m) => m.cik === h.cik)?.reportDate ?? ''
                                )}
                                className={pillButton()}
                              >
                                {h.name}
                                <span className="font-mono tabular-nums">
                                  {percent(h.weightPct, false)}
                                </span>
                                <Action action={h.action} />
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {list.length > limit && (
            <button className={`mt-3 ${pillButton()}`} onClick={() => setLimit((n) => n + 30)}>
              加载更多 · {limit} / {list.length}
            </button>
          )}
          {data && !pending(data) && !list.length && (
            <p className="stock-note">暂无两家以上共同持有的标的</p>
          )}
        </>
      )}
      <p className="mt-6 text-xs leading-6 text-ink-muted">
        来源 · SEC EDGAR 13F-HR。持仓为季度末快照，披露存在时滞。股数变化在 ±1%
        以内记为持平。根据股数和单价变化估算拆股或并股，标注“已除权”的股数环比已作调整。
      </p>
    </section>
  );
}
