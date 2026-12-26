import { Download } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import {
  embeddedLatestDate,
  history,
  type Mode,
  mergeHistory,
  milestones,
  type Result,
  simulate,
} from '../../lib/ndxHistory';
import { useTheme } from '../../lib/theme';
import { LabRange } from './LabRange';
import { chart, cutoff, downloadCard, metrics, money, percent } from './ndxCard';

function Curve({ result }: { result: Result }) {
  const { points } = result;
  const [focus, highlight] = useState<number | null>(null);
  const startMonth = points[0]?.month;
  useEffect(() => {
    highlight(null);
  }, [startMonth]);
  const end = points.length - 1;
  const current = focus !== null && focus <= end ? focus : end;
  const active = points[current];
  const { x, y, max, valuePoints, principalPoints, events } = useMemo(() => {
    const c = chart(result, 700, 230);
    const toPath = (key: 'value' | 'principal') =>
      points.map((p, i) => c.x(i) + ',' + c.y(p[key])).join(' ');
    const ev = milestones
      .map(([date, label]) => ({ date, label, i: points.findIndex((p) => p.month === date) }))
      .filter((m) => m.i >= 0);
    return {
      ...c,
      valuePoints: toPath('value'),
      principalPoints: toPath('principal'),
      events: ev,
    };
  }, [result, points]);
  return (
    <div className="@container">
      <div className="my-5 grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] gap-1 break-words font-mono text-[11px] @[240px]:text-xs @lg:grid-cols-3">
        <strong>{active.month}</strong>
        <span className="text-center text-ink-muted">
          ┄ 本金 <span className="block @lg:inline">{money(active.principal)}</span>
        </span>
        <span className="text-right text-accent">
          ● 纳指 100 <span className="block @lg:inline">{money(active.value)}</span>
        </span>
      </div>
      <svg
        viewBox="0 0 700 230"
        preserveAspectRatio="none"
        role="img"
        aria-label="人民币市值与累计本金比较"
        className="h-[clamp(180px,min(27vh,60vw),300px)] w-full touch-pan-y overflow-visible"
        onPointerLeave={() => highlight(null)}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const idx = Math.max(
            0,
            Math.min(end, Math.round(((e.clientX - rect.left) / (rect.width || 1)) * end))
          );
          highlight((prev) => (prev === idx ? prev : idx));
        }}
      >
        <defs>
          <linearGradient id="ndx-area" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="var(--accent)" stopOpacity=".24" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <line key={t} x2="700" y1={y(max * t)} y2={y(max * t)} stroke="var(--line)" />
        ))}
        <polygon points={`0,230 ${valuePoints} 700,230`} fill="url(#ndx-area)" />
        <polyline
          points={principalPoints}
          stroke="var(--ink-muted)"
          strokeDasharray="5 6"
          strokeWidth="1.5"
          fill="none"
        />
        <polyline
          points={valuePoints}
          stroke="var(--accent)"
          strokeWidth="2.6"
          strokeLinejoin="round"
          fill="none"
        />
        {events.map(({ i, date, label }) => (
          <circle
            key={i}
            cx={x(i)}
            cy={y(points[i].value)}
            r="5"
            fill="var(--surface)"
            stroke="var(--accent)"
            strokeWidth="2"
          >
            <title>{`${date} · ${label}`}</title>
          </circle>
        ))}
        <line
          x1={x(current)}
          x2={x(current)}
          y2="230"
          stroke="var(--ink-muted)"
          strokeDasharray="3 4"
        />
        <circle cx={x(current)} cy={y(active.value)} r="6" fill="var(--accent)" />
      </svg>
      <div className="mt-2 flex justify-between font-mono text-xs text-ink-dim">
        <span>{points[0].month}</span>
        <span>{points[end].month} *</span>
      </div>
      <div className="mt-4 grid gap-2 @[340px]:flex @[340px]:flex-wrap">
        {events.map(({ i, date, label }) => (
          <button
            key={date}
            className="choice"
            aria-pressed={current === i}
            onClick={() => highlight(current === i ? null : i)}
          >
            {date} · {label}
          </button>
        ))}
      </div>
    </div>
  );
}

let cachedNdxState: { series: typeof history; cutoffLabel: string; source: string } | null = null;
let ndxSessionFetched = false;

export function NdxTimeMachine() {
  const [{ series, cutoffLabel, source }, setHistory] = useState(
    () => cachedNdxState ?? { series: history, cutoffLabel: cutoff, source: '' }
  );
  useEffect(() => {
    let active = true;
    const silent = ndxSessionFetched;
    api
      .getNdxHistory({ silent })
      .then((data) => {
        ndxSessionFetched = true;
        if (!active || !Array.isArray(data.points) || !data.points.length) return;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(data.latestDate) || data.latestDate < embeddedLatestDate)
          return;
        const series = mergeHistory(history, data.points);
        const last = series[series.length - 1];
        if (last === history[history.length - 1] || !data.latestDate.startsWith(last.month + '-'))
          return;
        const next = {
          series,
          cutoffLabel: `截至 ${data.latestDate} 收盘 · 每日自动同步`,
          source: data.source,
        };
        cachedNdxState = next;
        setHistory(next);
      })
      .catch(() => {
        /* The embedded series remains usable offline. */
      });
    return () => {
      active = false;
    };
  }, []);

  const index = (month: string) => series.findIndex((p) => p.month === month);
  const presets = [
    ['2016 买 iPhone 7 的 ¥5,388', index('2016-09'), 5388, 'lump'],
    ['2019 毕业第一笔 ¥20,000', index('2019-06'), 20000, 'lump'],
    ['2020 熔断抄底 ¥50,000', index('2020-03'), 50000, 'lump'],
    ['每月定投 ¥1,000 坚持 5 年', series.length - 61, 1000, 'dca'],
  ] as const;
  const { theme } = useTheme();
  const [start, setStart] = useState<number>(presets[0][1]);
  const [amount, setAmount] = useState('5388');
  const [mode, setMode] = useState<Mode>('lump');
  const [error, setError] = useState('');
  const numAmount = Number(amount);
  const valid = numAmount >= 1 && numAmount <= 1e8;
  const r = useMemo(
    () => (valid ? simulate(start, numAmount, mode, series) : null),
    [valid, start, numAmount, mode, series]
  );
  const months = series.length - start - 1;
  const headline = `如果 ${Math.floor(months / 12) || ''}${months >= 12 ? ' 年' : ''}${months % 12 ? ' ' + (months % 12) + ' 个月' : ''}前买了纳指`;
  const strategy = (mode === 'dca' ? '每月定投 ' : '一次投入 ') + money(Number(amount));
  return (
    <section>
      <div className="font-mono text-[11px] tracking-wider text-ink-dim sm:text-xs sm:tracking-[0.14em]">
        02 / 纳指 100 时光机
      </div>
      <h2 className="mt-2 text-balance text-lg font-semibold tracking-tight text-ink sm:text-xl">
        {headline}
      </h2>
      <div className="my-5 grid gap-2 min-[460px]:grid-cols-2 lg:flex lg:flex-wrap">
        {presets.map(([title, from, sum, type]) => (
          <button
            key={title}
            className="choice"
            aria-pressed={start === from && mode === type && +amount === sum}
            onClick={() => {
              setStart(from);
              setAmount(String(sum));
              setMode(type);
            }}
          >
            {title}
          </button>
        ))}
      </div>
      <div className="lab-split">
        <div className="lab-panel min-w-0 border border-line bg-surface p-4 sm:p-6">
          {r ? (
            <>
              <div className="grid grid-cols-2 gap-4 border-b border-line pb-5 xl:grid-cols-4">
                {metrics(r).map(([label, value], i) => (
                  <div key={label}>
                    <div className="text-xs text-ink-muted">{label}</div>
                    <div
                      className={`mt-1 break-words font-mono text-lg font-semibold ${i ? '' : 'text-accent'}`}
                    >
                      {value}
                    </div>
                  </div>
                ))}
              </div>
              <Curve result={r} />
            </>
          ) : (
            <p role="alert" className="text-sm text-danger">
              请输入 1 至 100,000,000 元的金额。
            </p>
          )}
        </div>
        <div className="lab-panel flex min-w-0 flex-col gap-5 border border-line bg-surface p-4 text-xs sm:p-6">
          <div className="grid grid-cols-2 gap-2">
            <button
              className="choice"
              aria-pressed={mode === 'lump'}
              onClick={() => setMode('lump')}
            >
              一次投入
            </button>
            <button className="choice" aria-pressed={mode === 'dca'} onClick={() => setMode('dca')}>
              每月定投
            </button>
          </div>
          <label className="flex flex-col gap-1">
            <span className="flex justify-between">
              起始月份<span className="font-mono text-accent">{series[start].month}</span>
            </span>
            <LabRange
              min={0}
              max={series.length - 2}
              value={start}
              valueText={series[start].month}
              onChange={setStart}
            />
          </label>
          <label className="flex flex-col gap-2">
            {mode === 'dca' ? '每月投入' : '投入金额'}（人民币）
            <input
              type="number"
              className="min-w-0 border border-line bg-surface-2 px-3 py-2 font-mono text-sm text-ink"
              min={1}
              max={1e8}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          {r && (
            <dl className="space-y-2 border-y border-line py-4 text-xs text-ink-muted">
              {[
                [`累计本金 · ${mode === 'dca' ? months : 1} 笔`, money(r.principal)],
                ['期末市值', money(r.value)],
                ['累计收益', (r.value >= r.principal ? '+' : '') + money(r.value - r.principal)],
                ...(mode === 'dca' ? [['同期指数年化', percent(r.cagr)]] : []),
              ].map(([label, value]) => (
                <div key={label} className="flex flex-wrap justify-between gap-x-2">
                  <dt>{label}</dt>
                  <dd className="font-mono tabular-nums text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <button
            className="primary mt-auto bg-accent text-accent-ink"
            disabled={!r}
            onClick={() => {
              if (!r) return;
              try {
                downloadCard(
                  r,
                  {
                    themeId: theme.id,
                    themeName: theme.name,
                    mode: theme.mode,
                    headline,
                    milestoneDates: milestones.map(([d]) => d),
                  },
                  strategy,
                  cutoffLabel
                );
                setError('');
              } catch {
                setError('导出失败，请检查浏览器下载设置。');
              }
            }}
          >
            <Download size={16} />
            下载时光机报告卡 · 高清图
          </button>
          <p className="text-center text-xs text-ink-dim">
            卡片配色自动跟随当前皮肤（{theme.name}）
          </p>
          {error && <span role="alert">{error}</span>}
        </div>
      </div>
      <p className="mt-6 text-xs leading-6 text-ink-muted">
        * {cutoffLabel}。历史数据取自美联储经济数据库的{' '}
        <a className="underline" href="https://fred.stlouisfed.org/series/NASDAQ100">
          纳斯达克 100 指数
        </a>{' '}
        与{' '}
        <a className="underline" href="https://fred.stlouisfed.org/series/DEXCHUS">
          美元兑人民币汇率
        </a>{' '}
        每月末次观测。
        {source && (
          <>
            最新数据来自
            {source === 'EastMoney' ? '东方财富（离岸人民币）' : '美联储经济数据库（在岸人民币）'}
            ，当月汇率尚未发布时沿用上次汇率。
          </>
        )}
        定投从起始月末买入，末月只估值，虚线为累计投入本金。
        <br />
        累计收益率以全部本金为基数。
        {mode === 'dca'
          ? '定投年化收益按每笔钱实际投入的月数折算。同期指数年化按起止两个月的人民币指数点位计算。每次追加本金时，账户历史峰值也加上这笔钱，账户最大回撤反映已投入资金从调整后峰值到低点的最大跌幅。'
          : '年化收益率和最大回撤按人民币月度单位净值计算。'}
        未计股息、税费及跟踪误差，历史表现不代表未来收益。
      </p>
    </section>
  );
}
