import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import type {
  RadarHeatmapItem,
  RadarModuleHealth,
  RadarSentimentBreadthPt,
  RadarSentimentOverview,
  RadarSentimentSnapshot,
} from '../../lib/api';
import { pillButton } from '../layout/pillButton';
import { StockXRayLink } from '../stocks/StockPrimitives';
import {
  chgTone,
  fmtNum,
  fmtSigned,
  ModuleShell,
  StaleNotice,
  useRafIndexHover,
} from './RadarChartPrimitives';
import { localizeRadarText } from './radarLocale';
import { computeTreemap } from './treemapLayout';

const panel = 'min-w-0 rounded-xl border border-line bg-surface/80 p-4';
const numeric = 'font-mono font-semibold tabular-nums';
const muted = 'text-xs text-ink-muted';

function Overview({ o }: { o: RadarSentimentOverview }) {
  const zone =
    o.score >= 60
      ? 'bg-gain/10 text-gain'
      : o.score < 40
        ? 'bg-loss/10 text-loss'
        : 'bg-surface-2 text-ink';
  return (
    <div className="grid gap-3 text-xs text-ink sm:grid-cols-2 xl:grid-cols-4">
      <article className={panel}>
        <div className="flex items-center justify-between">
          <h3 className={muted}>综合情绪温度</h3>
          <span className={`rounded-full px-2.5 py-1 font-medium ${zone}`}>{o.zone}</span>
        </div>
        <div className="my-3 flex items-baseline gap-1.5">
          <strong className={`${numeric} text-3xl`}>{o.score}</strong>
          <span className="text-ink-dim">分</span>
        </div>
        <div
          role="meter"
          aria-label="综合情绪温度"
          aria-valuenow={o.score}
          aria-valuemin={0}
          aria-valuemax={100}
          className="relative h-2 rounded-full bg-gradient-to-r from-loss via-status-limited to-gain"
        >
          <div
            className="absolute inset-y-0 right-0 rounded-r-full bg-surface/80"
            style={{ left: `${o.score}%` }}
          />
          <span
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-bg bg-ink shadow-sm"
            style={{ left: `${o.score}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between font-mono text-ink-dim">
          {[0, 20, 40, 60, 80, 100].map((v) => (
            <span key={v}>{v}</span>
          ))}
        </div>
      </article>
      <article className={panel}>
        <h3 className={muted}>全市场上涨占比 · 共 {o.totalCount} 家</h3>
        <div className={`${numeric} mt-4 mb-3 text-3xl`}>{o.upRatio.toFixed(2)}%</div>
        <div className="h-2 overflow-hidden rounded-full bg-loss">
          <div className="h-full bg-gain" style={{ width: `${o.upRatio}%` }} />
        </div>
        <div className="mt-2 flex flex-wrap justify-between gap-1 tabular-nums">
          <span className="text-gain">上涨 {o.upCount}</span>
          <span className="text-loss">下跌与平盘 {o.downCount}</span>
        </div>
      </article>
      <article className={panel}>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <h3 className={muted}>全市场中位数</h3>
            <div className={`${numeric} mt-2 text-xl ${chgTone(o.medianChg)}`}>
              {fmtSigned(o.medianChg, 3)}
            </div>
          </div>
          <div>
            <h3 className={muted}>沪深300</h3>
            <div className={`${numeric} mt-2 text-xl ${chgTone(o.hs300Chg)}`}>
              {fmtSigned(o.hs300Chg)}
            </div>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          背离差{' '}
          <strong className={`${numeric} ${chgTone(o.divergence)}`}>
            {fmtSigned(o.divergence, 3, ' 个百分点')}
          </strong>
        </div>
        <p className="mt-1.5 text-ink-muted">{localizeRadarText(o.verdict)}</p>
      </article>
      <article className={panel}>
        <h3 className={muted}>两市估算成交额</h3>
        <div className="mt-1.5">
          <strong className={`${numeric} text-xl`}>{fmtNum(o.turnoverYi)}</strong> 亿元
        </div>
        <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5 text-[12px] tabular-nums">
          <span className="text-gain">涨停 {o.limitUp}</span>
          <span className="text-loss">跌停 {o.limitDown}</span>
          <span className="text-gain">大涨 ≥5% · {o.strongUp}</span>
          <span className="text-loss">大跌 ≤−5% · {o.deepDown}</span>
        </div>
        <p className="mt-2 text-[11px] text-ink-dim">涨跌停按涨跌榜各前 200 名估算</p>
      </article>
    </div>
  );
}

const markets = { industries: 'A股申万行业', hkTech: '港股科技', usMega: '美股权重' };
type Market = keyof typeof markets;
const bases = { turnoverYi: '按成交额', mktCapYi: '按总市值' };

function Selector<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Record<T, string>;
  value: T;
  onChange: (key: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap items-center gap-2">
      {(Object.keys(options) as T[]).map((key) => (
        <button
          type="button"
          key={key}
          aria-pressed={key === value}
          onClick={() => onChange(key)}
          className={pillButton(key === value)}
        >
          {options[key]}
        </button>
      ))}
    </div>
  );
}

// Keep the tile luminance low enough for white labels, even in light themes.
function heatColor(change: number) {
  const intensity = Math.min(1, Math.abs(change) / 5);
  if (!intensity) return '#475569';
  return change > 0
    ? `hsl(354 ${28 + 50 * intensity}% ${32 + 12 * intensity}%)`
    : `hsl(162 ${30 + 55 * intensity}% ${23 + 5 * intensity}%)`;
}

export function HeatDetail({ item, market }: { item: RadarHeatmapItem; market: Market }) {
  const industry = market === 'industries';
  const symbol = industry ? item.leaderCode : item.code;
  return (
    <div className={`${panel} flex flex-col justify-center gap-4 text-ink`}>
      <div>
        <p className={muted}>{markets[market]} · 当日涨跌</p>
        <h4 className="mt-1.5 text-lg font-semibold">{localizeRadarText(item.name)}</h4>
        <div className={`${numeric} mt-1 text-2xl ${chgTone(item.chg)}`}>{fmtSigned(item.chg)}</div>
      </div>
      {industry ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-3 border-t border-line-subtle pt-4 text-xs text-ink-muted [&>dd]:text-right [&>dd]:tabular-nums">
          <dt>5日涨跌</dt>
          <dd className={chgTone(item.chg5)}>{fmtSigned(item.chg5)}</dd>
          <dt>20日涨跌</dt>
          <dd className={chgTone(item.chg20)}>{fmtSigned(item.chg20)}</dd>
          <dt>成交额</dt>
          <dd>{fmtNum(item.turnoverYi)} 亿元</dd>
          <dt>总市值</dt>
          <dd>{fmtNum(item.mktCapYi)} 亿元</dd>
          <dt>主力净流入</dt>
          <dd className={chgTone(item.netInflowYi)}>{fmtSigned(item.netInflowYi, 2, ' 亿元')}</dd>
          <dt>上涨 / 下跌与平盘</dt>
          <dd>
            <span className="text-gain">{item.upCount}</span> /{' '}
            <span className="text-loss">{item.totalCount - item.upCount}</span>
          </dd>
          <dt>领涨股</dt>
          <dd>
            {localizeRadarText(item.leaderName).replace(/^\*?ST/i, '特别处理') || '—'}{' '}
            <span className={chgTone(item.leaderChg)}>{fmtSigned(item.leaderChg)}</span>
          </dd>
        </dl>
      ) : (
        <p className="border-t border-line-subtle pt-4 text-sm">
          最新价 <strong className={numeric}>{fmtNum(item.price)}</strong>{' '}
          {market === 'hkTech' ? '港元' : '美元'}
        </p>
      )}
      {symbol && (
        <StockXRayLink
          symbol={symbol}
          className="inline-flex items-center gap-1.5 self-start rounded-full border border-line bg-surface-2 px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent/50 hover:text-accent"
        >
          深度体检
        </StockXRayLink>
      )}
      <p className="text-[11px] text-ink-dim">悬停查看详情，点击选中方块</p>
    </div>
  );
}

function Heatmap({ data }: { data: RadarSentimentSnapshot }) {
  const [market, setMarket] = useState<Market>('industries');
  const [basis, setBasis] = useState<keyof typeof bases>('turnoverYi');
  const [selected, setSelected] = useState('');
  const [hover, setHover] = useState('');
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(840);
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth || 840);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const height = width < 480 ? 460 : 398;
  const tiles = useMemo(() => {
    const items = data[market].map((item) => ({
      ...item,
      weight: market === 'industries' ? item[basis] : item.weight,
    }));
    return computeTreemap(items, width, height);
  }, [data, market, basis, width, height]);
  const active = tiles.find((t) => t.item.code === (hover || selected))?.item ?? tiles[0]?.item;

  return (
    <div className="mt-7">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h3 className="mr-1 text-base font-semibold text-ink">行业热力图</h3>
        <Selector
          label="切换市场"
          options={markets}
          value={market}
          onChange={(key) => {
            setMarket(key);
            setHover('');
            setSelected('');
          }}
        />
        <div className="sm:ml-auto">
          {market === 'industries' ? (
            <Selector label="切换面积口径" options={bases} value={basis} onChange={setBasis} />
          ) : (
            <span className={muted}>面积按相对市值分档</span>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_252px]">
        <div
          ref={container}
          className="relative min-w-0 overflow-hidden rounded-xl bg-surface-2"
          style={{ height }}
          onPointerLeave={() => setHover('')}
        >
          {!active && <p className={`${muted} grid h-full place-items-center`}>暂无可用行情</p>}
          {tiles.map(({ item, x, y, width: w, height: h }) => {
            const name = localizeRadarText(item.name);
            const size = Math.min(19, (w - 6) / Math.max(3, name.length), h / 3);
            const change = fmtSigned(item.chg);
            const changeSize = Math.min(size * 0.88, (w - 6) / (change.length * 0.65));
            const showBoth = changeSize >= 10 && h >= 38;
            return (
              <button
                key={item.code}
                type="button"
                aria-label={`${name} 当日涨跌 ${change}`}
                aria-pressed={item.code === selected}
                className="absolute overflow-hidden p-px text-white focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2"
                style={{ left: x, top: y, width: w, height: h }}
                onPointerEnter={() => setHover(item.code)}
                onFocus={() => setHover(item.code)}
                onBlur={() => setHover('')}
                onClick={() => setSelected(item.code)}
              >
                <span
                  className={`flex size-full flex-col items-center justify-center gap-0.5 overflow-hidden rounded-md leading-tight whitespace-nowrap ${active?.code === item.code ? 'ring-2 ring-white ring-inset' : ''}`}
                  style={{ backgroundColor: heatColor(item.chg) }}
                >
                  {w >= 31 && h >= 18 && (
                    <span
                      className="max-w-full truncate px-0.5 font-semibold"
                      style={{ fontSize: Math.max(10, size) }}
                    >
                      {name}
                    </span>
                  )}
                  {showBoth && (
                    <span className="font-mono tabular-nums" style={{ fontSize: changeSize }}>
                      {change}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        {active && <HeatDetail item={active} market={market} />}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <span>
          共 {tiles.length} {market === 'industries' ? '个行业' : '只股票'} · 红涨绿跌
        </span>
        <div className="flex items-center gap-1 font-mono">
          −5%{' '}
          {[-5, -3, -1, 0, 1, 3, 5].map((v) => (
            <span
              key={v}
              className="h-2.5 w-4 rounded-sm"
              style={{ backgroundColor: heatColor(v) }}
            />
          ))}{' '}
          +5%
        </div>
      </div>
    </div>
  );
}

const lines = [
  { key: 'ma20', label: '20日均线', color: 'var(--status-open)' },
  { key: 'ma60', label: '60日均线', color: 'var(--status-limited)' },
  { key: 'ma250', label: '年线', color: 'var(--ink)' },
] as const;

function Breadth({ points, zone }: { points: RadarSentimentBreadthPt[]; zone: string }) {
  const [enabled, setEnabled] = useState({ ma20: true, ma60: true, ma250: true });
  const { hoverIdx: cursor, setHoverIdx: setCursor, schedule, clear } = useRafIndexHover();
  const last = points.length - 1;
  if (last < 0) return <p className={`${muted} mt-6`}>正在等待市场宽度历史数据同步</p>;

  const index = Math.min(last, cursor ?? last);
  const point = points[index];
  const x = (i: number) => (last ? (100 * i) / last : 50);
  const enabledCount = lines.filter((l) => enabled[l.key]).length;
  const inspect = (e: PointerEvent<HTMLDivElement>) => {
    schedule(e.clientX, e.currentTarget, (cx, rect) =>
      Math.max(0, Math.min(last, Math.round(((cx - rect.left) * last) / (rect.width || 1))))
    );
  };
  const ticks = Array.from(new Set([0, Math.floor(last / 2), last]));
  const polylinePoints = useMemo(() => {
    const build = (key: (typeof lines)[number]['key']) =>
      points.map((p, i) => `${last ? (100 * i) / last : 50},${100 - p[key]}`).join(' ');
    return {
      ma20: build('ma20'),
      ma60: build('ma60'),
      ma250: build('ma250'),
    };
  }, [points, last]);

  return (
    <div className={`${panel} mt-6`}>
      <StaleNotice dateStr={points[last].d} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-ink">
          市场宽度{' '}
          <span className="ml-1 text-xs font-normal text-ink-muted">
            近 {points.length} 个交易日
          </span>
        </h3>
        <span className={muted}>30 只核心股 · 最新宽度 {zone}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs tabular-nums text-ink">
        <time className="mr-1 font-mono">{point.d}</time>
        {lines.map(({ key, color, label }) => (
          <button
            type="button"
            key={key}
            aria-pressed={enabled[key]}
            disabled={enabled[key] && enabledCount === 1}
            onClick={() => setEnabled((prev) => ({ ...prev, [key]: !prev[key] }))}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 ${enabled[key] ? 'border-line-strong bg-surface-2' : 'border-line-subtle text-ink-muted'}`}
          >
            <span
              className="size-2 rounded-full border"
              style={{ borderColor: color, backgroundColor: enabled[key] ? color : 'transparent' }}
            />
            {label} <strong className={numeric}>{fmtNum(point[key])}%</strong>
          </button>
        ))}
      </div>
      <div
        className="relative mt-6 mr-1 mb-8 ml-16 h-52 touch-pan-y outline-accent sm:h-60"
        role="slider"
        tabIndex={0}
        aria-label="查看各交易日站上均线的比例"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={`${point.d} ${lines.map((l) => l.label + fmtNum(point[l.key]) + '%').join('，')}`}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            setCursor(Math.max(0, Math.min(last, index + (e.key === 'ArrowRight' ? 1 : -1))));
          }
        }}
        onPointerMove={inspect}
        onPointerDown={inspect}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') clear();
        }}
        onBlur={clear}
      >
        {[100, 80, 50, 20, 0].map((v) => (
          <div key={v} className="absolute inset-x-0" style={{ top: `${100 - v}%` }}>
            <span
              className={`absolute right-full mr-2 -translate-y-1/2 text-[11px] whitespace-nowrap ${v === 80 ? 'text-gain' : v === 20 ? 'text-loss' : 'text-ink-dim'}`}
            >
              {v}%{v === 80 ? ' 过热线' : v === 20 ? ' 冰点线' : ''}
            </span>
            <div
              className={`border-t ${v === 80 ? 'border-dashed border-gain/60' : v === 20 ? 'border-dashed border-loss/60' : 'border-line-subtle'}`}
            />
          </div>
        ))}
        {ticks.map((i) => (
          <span
            key={i}
            className="absolute top-full mt-2 font-mono text-[11px] whitespace-nowrap text-ink-dim"
            style={{ left: `${x(i)}%`, transform: `translateX(-${x(i)}%)` }}
          >
            {points[i].d.slice(5)}
          </span>
        ))}
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          {lines.map(
            ({ key, color }) =>
              enabled[key] && (
                <polyline
                  key={key}
                  points={polylinePoints[key]}
                  fill="none"
                  stroke={color}
                  strokeWidth={1.8}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              )
          )}
        </svg>
        <div
          className="absolute inset-y-0 border-l border-dashed border-ink-muted"
          style={{ left: `${x(index)}%` }}
        />
        {lines.map(
          ({ key, color }) =>
            enabled[key] && (
              <span
                key={key}
                className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-bg"
                style={{
                  backgroundColor: color,
                  left: `${x(index)}%`,
                  top: `${100 - point[key]}%`,
                }}
              />
            )
        )}
      </div>
      <p className={muted}>
        曲线表示样本股中站上相应均线的比例。点击图例切换曲线，滑动查看每日数据。
      </p>
    </div>
  );
}

export function MarketSentimentSection({
  indexLabel,
  title,
  subtitle,
  data,
  health,
}: {
  indexLabel: string;
  title: string;
  subtitle: string;
  data?: RadarSentimentSnapshot | null;
  health?: RadarModuleHealth;
}) {
  return (
    <ModuleShell
      id="radar-sentiment"
      indexLabel={indexLabel}
      title={title}
      subtitle={subtitle}
      staleDate={data?.at}
      errorMsg={data && health?.status === 'error' ? '市场行情暂不可用' : undefined}
      rightSlot={
        data && (
          <span className={muted}>
            行情日期 {data.at} · 同步于 {data.snapAt}
          </span>
        )
      }
      methodology={
        data && (
          <>
            <p>
              综合情绪按上涨占比 40%、涨跌幅中位数 25%、三条均线平均宽度
              15%、涨跌停与大涨大跌中的上涨占比各 10% 加权。中位数从 −3% 到 +3% 线性换算为 0 至 100
              分，超出区间取边界值，缺少宽度或两端均无样本时该项取 50 分。
            </p>
            <p>
              上涨家数和成交额汇总自申万行业。背离差为全市场涨跌幅中位数减去沪深300涨跌幅。按板块涨跌幅阈值估算涨跌停，榜单截断时可能低估家数。涨跌幅达到
              5% 的家数会向榜单深处核对，最多查到第 5000 名。查询失败时只统计前 200 名。
            </p>
            <p>
              港股科技和美股权重按固定相对市值分档，仅展示有行情的股票。各市场交易时段不同，涨跌幅均相对各自前收盘价计算。
            </p>
            <p>
              市场宽度采用跨行业核心股前复权日线，年线按 250
              个交易日计算。盘中刷新沿用最近一次完整同步的宽度数据。
            </p>
          </>
        )
      }
    >
      {data ? (
        <>
          <Overview o={data.overview} />
          <Heatmap data={data} />
          <Breadth points={data.breadthHistory} zone={data.overview.breadthZone} />
        </>
      ) : (
        <p className={muted}>
          {health?.status === 'error'
            ? '市场行情暂不可用，请稍后刷新'
            : '正在等待市场情绪与板块热力图数据同步'}
        </p>
      )}
    </ModuleShell>
  );
}
