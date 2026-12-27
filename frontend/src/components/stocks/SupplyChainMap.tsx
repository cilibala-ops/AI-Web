import { CalendarDays, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import {
  api,
  type ChainNode,
  type StocksChains,
  type StocksEarnings,
  type SupplyChain,
} from '../../lib/api';
import { CooldownTicker } from '../layout/CooldownTicker';
import { pillButton } from '../layout/pillButton';
import { StockHeading, StockXRayLink } from './StockPrimitives';
import { percent, tone, useSnapshot } from './shared';

const tiers = ['overseas', 'midstream', 'domestic'] as const;
const needsHistory = (d: StocksChains) => !d.historyAt;
const needsEarnings = (d: StocksEarnings) => !d.updatedAt;
const code = (symbol: string) => symbol.slice(2).split('.')[0];
const color = (change: number | null) =>
  !change ? 'var(--ink-dim)' : change > 0 ? 'var(--gain)' : 'var(--loss)';

function positions(nodes: ChainNode[]) {
  const columns = tiers.map((t) => nodes.filter((n) => n.tier === t));
  const height = Math.max(...columns.map((c) => c.length)) * 78 + 36;
  const points = columns.flatMap((col, column) =>
    col.map((node, i) => ({
      node,
      column,
      x: column * 38,
      y: 18 + ((height - 36) * (i + 0.5)) / col.length,
    }))
  );
  return { height, points, byId: new Map(points.map((p) => [p.node.symbol, p])) };
}

// Trace each direction independently so siblings of an upstream node stay dim.
export function connectedPath(chain: SupplyChain, symbol: string) {
  const path = new Set<string>([symbol]);
  for (const dir of ['from', 'to'] as const) {
    const seen = new Set([symbol]);
    for (const id of seen) {
      for (const edge of chain.edges) {
        if (edge[dir] !== id) continue;
        const next = dir === 'from' ? edge.to : edge.from;
        seen.add(next);
        path.add(next);
      }
    }
  }
  return path;
}

function Topology({ chain }: { chain: SupplyChain }) {
  const [picked, setPicked] = useState('');
  const [hover, setHover] = useState('');
  const { height, points, byId } = positions(chain.nodes);
  const highlight = hover || picked;
  const active = byId.get(highlight)?.node ?? chain.nodes[0];
  const path = connectedPath(chain, active.symbol);
  const related = chain.edges.filter((e) => e.from === active.symbol || e.to === active.symbol);
  const currency = active.symbol.startsWith('us')
    ? 'US$'
    : active.symbol.startsWith('hk')
      ? 'HK$'
      : '¥';
  return (
    <div className="stock-map">
      <div className="overflow-x-auto" role="region" aria-label="三层产业链传导图，可左右滚动">
        <div className="min-w-[620px] p-4 sm:p-6">
          <div className="flex justify-between text-center text-xs text-ink-muted">
            {['海外核心龙头', '关键环节 / 港股联动', 'A 股核心映射'].map((label, i) => (
              <span key={label} className="w-[24%] whitespace-nowrap">
                <span className="mr-1 font-mono text-accent">0{i + 1}</span> {label}
              </span>
            ))}
          </div>
          <div className="relative" style={{ height }}>
            <svg
              className="absolute inset-0 h-full w-full"
              aria-hidden
              viewBox={`0 0 1000 ${height}`}
              preserveAspectRatio="none"
            >
              {chain.edges.map((edge) => {
                const a = byId.get(edge.from)!;
                const b = byId.get(edge.to)!;
                const x1 = a.x * 10 + 240;
                const x2 = b.x * 10;
                const bridge = a.column + 1 < b.column;
                const d = bridge
                  ? `M${x1},${a.y} C${x1 + 85},${a.y} 300,10 390,10 H610 C700,10 ${x2 - 85},${b.y} ${x2},${b.y}`
                  : `M${x1},${a.y} C${x1 + 68},${a.y} ${x2 - 68},${b.y} ${x2},${b.y}`;
                const lit = highlight && path.has(edge.from) && path.has(edge.to);
                const stroke = color(a.node.change1d);
                return (
                  <g key={edge.from + edge.to} opacity={lit ? 1 : highlight ? 0.1 : 0.55}>
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={lit ? 2.4 : 1.3}
                      vectorEffect="non-scaling-stroke"
                    />
                    <path d={`M${x2 - 10},${b.y - 4} l10,4 -10,4 z`} fill={stroke} />
                  </g>
                );
              })}
            </svg>
            {points.map(({ node: n, x, y }) => (
              <button
                key={n.symbol}
                className="stock-node"
                style={{
                  left: x + '%',
                  top: y,
                  opacity: highlight && !path.has(n.symbol) ? 0.44 : 1,
                }}
                aria-pressed={picked === n.symbol}
                data-active={active.symbol === n.symbol}
                onMouseEnter={() => setHover(n.symbol)}
                onMouseLeave={() => setHover('')}
                onFocus={() => setHover(n.symbol)}
                onBlur={() => setHover('')}
                onClick={() => setPicked(n.symbol === picked ? '' : n.symbol)}
              >
                <strong>{n.name}</strong>
                <span className="flex justify-between gap-1 font-mono text-xs text-ink-muted">
                  {code(n.symbol)}
                  <b className={tone(n.change1d)}>{percent(n.change1d)}</b>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="border-t border-line bg-surface p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-semibold">
              {active.name}{' '}
              <span className="pill-accent-soft rounded-full border px-2 py-0.5 font-mono text-xs">
                {code(active.symbol)}
              </span>
            </h3>
            <p className="mt-1 text-xs text-ink-muted">
              行情 {active.quoteDate || '—'} · 日线 {active.barDate || '—'}
            </p>
          </div>
          <dl className="grid w-full grid-cols-2 gap-3 text-xs min-[480px]:grid-cols-4 sm:w-auto sm:gap-8 [&_dd]:font-mono">
            <div>
              <dt>现价</dt>
              <dd>{active.price == null ? '—' : currency + active.price.toFixed(2)}</dd>
            </div>
            {(
              [
                ['日涨跌', active.change1d],
                ['5日', active.change5d],
                ['20日', active.change20d],
              ] as const
            ).map(([label, v]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className={tone(v)}>{percent(v)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          {active.symbol !== 'sh518880' && !/ETF/i.test(active.name) && (
            <StockXRayLink symbol={active.symbol}>个股体检 ↗</StockXRayLink>
          )}
          <span className="text-ink-muted">关联逻辑</span>
          {related.map((e) => (
            <span className="rounded-md border border-line px-2 py-1" key={e.from + e.to}>
              {e.from === active.symbol
                ? '→ ' + byId.get(e.to)?.node.name
                : byId.get(e.from)?.node.name + ' →'}{' '}
              · {e.relation}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function EarningsCalendar() {
  const { data, failed, retry } = useSnapshot(
    api.readCachedStocksEarnings,
    api.getStocksEarnings,
    needsEarnings
  );
  return (
    <section className="mt-10 border-t border-line pt-8">
      <h2 className="flex items-center gap-2 text-xl font-semibold tracking-[-0.02em] text-ink sm:text-2xl">
        <CalendarDays size={21} />
        核心财报日历
      </h2>
      <p className="mt-2 mb-5 text-xs leading-6 text-ink-muted">
        按往年节奏估算下次披露窗口，倒计时至窗口首日。报告期按截止自然年月统一标注（悬停可查公司原财年口径），具体时间以公司公告为准。
      </p>
      {failed ? (
        <button className="stock-note" onClick={retry}>
          财报日历加载失败，点击重试
        </button>
      ) : (
        !data?.updatedAt && <p className="stock-note">历史波动数据同步中…</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {data?.items.map((e) => (
          <article key={e.symbol} className="stock-event">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex flex-wrap items-center gap-1.5 font-semibold">
                {e.name}{' '}
                <span className="pill-accent-soft rounded-full border px-2 py-0.5 font-mono text-xs font-normal">
                  {code(e.symbol)}
                </span>
              </h3>
              <span className="pill-accent-soft shrink-0 rounded-full border px-2 py-1 text-xs">
                {e.daysUntil ? e.daysUntil + ' 天后' : '窗口内'}
              </span>
            </div>
            <div className="mt-4 flex flex-wrap justify-between gap-1 text-xs">
              {e.fiscalQuarter ? (
                <span
                  className="stock-tip font-mono tabular-nums"
                  tabIndex={0}
                  data-tip={`公司原财年口径：${e.fiscalQuarter}`}
                >
                  {e.quarter}
                </span>
              ) : (
                <span className="font-mono tabular-nums">{e.quarter}</span>
              )}
              <time dateTime={e.windowStart} className="font-mono tabular-nums">
                {e.windowStart} 至 {e.windowEnd.slice(5)}
              </time>
            </div>
            <dl className="mt-3 space-y-1.5 border-t border-line pt-3 text-xs [&_dd]:font-mono">
              <div>
                <dt>财报后首日平均绝对涨跌 · {e.sampleCount} 次</dt>
                <dd className="text-accent">{percent(e.postEarningsAvgAbs, false)}</dd>
              </div>
              <div>
                <dt>财报日波动倍数</dt>
                <dd>
                  {e.sampleCount > 0 && e.jumpRatio != null
                    ? '平时的 ' + e.jumpRatio.toFixed(1) + ' 倍'
                    : '—'}
                </dd>
              </div>
              <div>
                <dt>历史收涨</dt>
                <dd>
                  {e.sampleCount > 0 && e.winCount != null
                    ? e.winCount + ' / ' + e.sampleCount + ' 次'
                    : '—'}
                </dd>
              </div>
              <div>
                <dt>20 日年化波动率</dt>
                <dd>{percent(e.volatility20d, false)}</dd>
              </div>
              <div>
                <dt>近一年单日最大绝对涨跌</dt>
                <dd>{percent(e.maxAbs1y, false)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-ink-dim">日线截至 {e.barDate || '—'}</p>
          </article>
        ))}
      </div>
      <p className="mt-4 text-xs leading-6 text-ink-muted">
        财报样本取 2025 至 2026
        年历史公告，按披露后首个交易时段的前复权收盘价涨跌计算，盘前公告计当日。波动倍数比较财报反应日与其余交易日的平均绝对涨跌幅。波动率采用日对数收益率，按
        252 个交易日年化。样本不足时显示“—”。
      </p>
    </section>
  );
}

export function SupplyChainMap() {
  const { data, replace, failed, retry } = useSnapshot(
    api.readCachedStocksChains,
    api.getStocksChains,
    needsHistory
  );
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const chain = data?.chains.find((c) => c.id === id) ?? data?.chains[0];
  const refreshAfterMs = Date.parse(data?.refreshAfter || '') || 0;

  async function refresh() {
    if (busy || Date.now() < refreshAfterMs) return;
    setBusy(true);
    setNotice('');
    try {
      const res = await api.refreshStocksChainsLive();
      replace(res.dashboard);
      setNotice(
        res.warning || (res.executed ? '已刷新各链行情' : '刷新中或处于冷却期，已展示最近快照')
      );
    } catch {
      setNotice('实时行情刷新失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <StockHeading eyebrow="跨市场传导" title="跨市场产业链传导地图" />
          <CooldownTicker untilMs={refreshAfterMs}>
            {(cooldown) => {
              const cooling = cooldown > 0;
              return (
                <button
                  className={pillButton()}
                  disabled={!chain || busy || cooling}
                  onClick={refresh}
                >
                  <RefreshCw size={14} className={busy ? 'animate-spin' : ''} />
                  {cooling ? cooldown + ' 秒后刷新' : busy ? '刷新中' : '刷新实时行情'}
                </button>
              );
            }}
          </CooldownTicker>
        </div>
        <p className="mt-2 text-xs text-ink-muted" role="status">
          {notice}{' '}
          {data?.updatedAt
            ? '行情更新于 ' + new Date(data.updatedAt).toLocaleString('zh-CN', { hour12: false })
            : '等待行情同步'}
        </p>
        {failed && (
          <button className="stock-note" onClick={retry}>
            产业链数据加载失败，点击重试
          </button>
        )}
        <div className="my-5 flex flex-wrap gap-2">
          {data?.chains.map((c) => (
            <button
              key={c.id}
              className={pillButton(chain?.id === c.id)}
              aria-pressed={chain?.id === c.id}
              onClick={() => setId(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
        {chain && (
          <>
            <div className="stock-table mb-4 flex flex-wrap items-center justify-between gap-y-4">
              <div className="px-5 pt-4 xl:py-4">
                <h3 className="font-semibold">{chain.verdict}</h3>
                <p className="mt-1 text-xs text-ink-muted">
                  强弱差为海外核心层与 A
                  股映射层的等权平均涨跌幅之差。判断滞涨或相对强势时，会参考近 20 日的日常波动。
                </p>
              </div>
              <div className="w-full overflow-x-auto xl:w-auto">
                <table>
                  <thead className="bg-surface-2/80 font-mono text-xs text-ink-dim">
                    <tr>
                      {['周期', '海外均值', '港股均值', 'A 股均值', '强弱差'].map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle text-xs">
                    {(['1d', '5d'] as const).map((period) => (
                      <tr key={period} className="hover:bg-surface-hover/70">
                        <th className="font-normal text-ink-muted">
                          {period === '1d' ? '1日' : '5日'}
                        </th>
                        {(['overseasAvg', 'hkAvg', 'domesticAvg', 'spread'] as const).map(
                          (metric) => {
                            const value = chain[`${metric}${period}`];
                            return (
                              <td key={metric} className={`font-mono tabular-nums ${tone(value)}`}>
                                {percent(value, true, metric === 'spread' ? ' 个百分点' : '%')}
                              </td>
                            );
                          }
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="mb-2 text-xs text-ink-muted sm:hidden">
              左右滑动查看三层关系，点选股票查看联动。
            </p>
            <Topology key={chain.id} chain={chain} />
            <p className="mt-3 text-xs leading-6 text-ink-muted">
              点击或悬停查看传导路径。连线颜色随起点日涨跌变化，关系包含行业映射及竞争逻辑。各市场交易时段不同，5
              日与 20 日表现使用最近同步的前复权日线。行情来源 · 腾讯财经。
            </p>
          </>
        )}
      </section>
      <EarningsCalendar />
    </>
  );
}
