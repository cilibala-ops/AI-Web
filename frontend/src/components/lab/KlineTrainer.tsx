import { Download, RefreshCw, Trophy } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  type BlindBar,
  type KlineEntry,
  type KlineMarket,
  type KlineReveal,
  type KlineRounds,
  type KlineSession,
  type KlineStats,
  type KlineStep,
  type TradeAction,
} from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { KlineChart } from './KlineChart';
import { downloadKlineCard } from './klineCard';
import { curveScale, nextVisibleCount, pct, replay, sessionBars } from './klineEngine';

const markets = { all: '随机全市场', cn: 'A股', us: '美股', hk: '港股' };
const shortcuts: Record<string, 'buy' | 'sell' | 'wait' | 'skip'> = {
  b: 'buy',
  s: 'sell',
  ' ': 'wait',
  w: 'skip',
};
const primary = 'primary bg-accent text-accent-ink';
const money = (n: number) =>
  n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tone = (n: number) => (n > 0 ? 'text-gain' : n < 0 ? 'text-loss' : 'text-ink');
const message = (err: unknown) => (err instanceof Error ? err.message : '请求失败，请重试');

function Metric({
  label,
  value,
  color = 'text-ink',
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className={'mt-1 break-words font-mono text-base font-semibold sm:text-lg ' + color}>
        {value}
      </dd>
    </div>
  );
}

const Leaderboard = memo(function Leaderboard({ revision }: { revision: number }) {
  const [market, setMarket] = useState<KlineMarket>('all');
  const [entries, setEntries] = useState<KlineEntry[] | undefined>(
    () => api.readCachedKlineLeaderboard(market)?.entries
  );
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    const cached = revision === 0 ? api.readCachedKlineLeaderboard(market)?.entries : undefined;
    setEntries(cached);
    api
      .getKlineLeaderboard(market, 10, { force: revision > 0 })
      .then((res) => {
        if (active) setEntries(res.entries);
      })
      .catch((err) => {
        if (active && !cached) setError(message(err));
      });
    return () => {
      active = false;
    };
  }, [revision, market]);
  return (
    <section className="lab-panel min-w-0 border border-line bg-surface p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-semibold">
          <Trophy size={17} className="text-accent" />
          全站战绩榜
        </h3>
        <select
          aria-label="榜单市场"
          className="rounded-full border border-line bg-surface/80 px-3.5 py-1.5 text-xs text-ink transition-colors hover:border-line-strong focus:border-accent"
          value={market}
          onChange={(e) => setMarket(e.target.value as KlineMarket)}
        >
          {Object.entries(markets).map(([key, name]) => (
            <option key={key} value={key}>
              {key === 'all' ? '全部市场' : name}
            </option>
          ))}
        </select>
      </div>
      {entries?.length ? (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface/80">
          <table className="kline-board w-full whitespace-nowrap text-left text-xs">
            <thead className="bg-surface-2/70 font-mono text-xs text-ink-dim">
              <tr>
                {['名次', '昵称', '超额 Alpha', '收益率', '标的', '交易区间', '称号'].map(
                  (label) => (
                    <th key={label}>{label}</th>
                  )
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {entries.map((row) => (
                <tr key={row.rank} className="hover:bg-surface-hover/70">
                  <td className="font-mono text-accent tabular-nums">
                    {String(row.rank).padStart(2, '0')}
                  </td>
                  <td>
                    <bdi>{row.nickname}</bdi>
                  </td>
                  <td className={`font-mono tabular-nums ${tone(row.alpha)}`}>{pct(row.alpha)}</td>
                  <td className={`font-mono tabular-nums ${tone(row.totalReturn)}`}>
                    {pct(row.totalReturn)}
                  </td>
                  <td>
                    {markets[row.market]} · {row.revealedName}
                  </td>
                  <td className="font-mono tabular-nums">
                    {row.periodLabel} · {row.rounds} 日
                  </td>
                  <td>{row.rankTitle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-ink-muted">
          {error || (entries ? '还没有战绩，交卷后可提交你的成绩。' : '正在读取战绩…')}
        </p>
      )}
    </section>
  );
});

function Report({
  result: r,
  benchmark,
  busy,
  submit,
}: {
  result: KlineReveal;
  benchmark: number[];
  busy: boolean;
  submit: (name: string) => void;
}) {
  const { theme } = useTheme();
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  const scale = curveScale(r.equityCurve, benchmark, 640, 145);
  const path = (series: number[]) => series.map((v, i) => scale.x(i) + ',' + scale.y(v)).join(' ');
  return (
    <section
      ref={panel}
      className="lab-panel scroll-mt-20 border border-line bg-surface p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            {r.name} <span className="font-mono text-ink-muted">{r.displayCode}</span>
            <span className="lab-chip border border-line px-2 py-1 text-xs">
              {markets[r.market]}
            </span>
          </h3>
          <p className="mt-2 text-xs text-ink-muted">
            {r.fallback ? '模拟日期' : '交易区间'}　{r.periodLabel} · {benchmark.length - 1} 日
          </p>
        </div>
        <strong className="lab-chip border border-line-strong bg-accent-soft px-4 py-2 text-accent">
          {r.rankTitle}
        </strong>
      </div>
      <div className="mt-6 grid items-center gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <dl className="grid grid-cols-3 gap-1">
            <Metric label="你的收益" value={pct(r.totalReturn)} color={tone(r.totalReturn)} />
            <Metric
              label="同期躺平"
              value={pct(r.benchmarkReturn)}
              color={tone(r.benchmarkReturn)}
            />
            <Metric label="超额 Alpha" value={pct(r.alpha)} color={tone(r.alpha)} />
          </dl>
          <div className="my-4 flex gap-4 text-xs">
            <span className="text-accent">━ 账户权益</span>
            <span className="text-ink-muted">┄ 同期躺平</span>
          </div>
          <svg
            viewBox="0 0 640 145"
            preserveAspectRatio="none"
            className="h-36 w-full overflow-visible"
            role="img"
            aria-label="账户权益与同期躺平对比"
          >
            {[0, 1, 2, 3].map((i) => (
              <line key={i} x2="640" y1={(i * 145) / 3} y2={(i * 145) / 3} stroke="var(--line)" />
            ))}
            <polyline
              points={path(benchmark)}
              stroke="var(--ink-muted)"
              strokeDasharray="5 5"
              strokeWidth="1.6"
              fill="none"
            />
            <polyline
              points={path(r.equityCurve)}
              stroke="var(--accent)"
              strokeWidth="2.5"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
          <div className="mt-2 flex justify-between font-mono text-xs text-ink-dim">
            <span>{r.startDate}</span>
            {r.endDate}
          </div>
        </div>
        <div className="grid gap-4 text-xs">
          <p>
            交易 {r.tradesCount} 笔　·　卖出胜率 {(r.winRate * 100).toFixed(1)}%　·　最大回撤{' '}
            {pct(-r.maxDrawdown)}
          </p>
          {r.submitted ? (
            <p role="status" className="text-accent">
              战绩已提交，榜单展示超额收益前十名。
            </p>
          ) : (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                submit(nickname.trim());
              }}
            >
              <input
                type="text"
                aria-label="榜单昵称"
                value={nickname}
                placeholder="公开昵称（选填）"
                maxLength={16}
                className="min-w-0 flex-1 basis-40 rounded-full border border-line bg-surface/80 px-3.5 py-2 text-xs text-ink placeholder:text-ink-dim transition-colors focus:border-accent"
                onChange={(e) => setNickname(e.target.value)}
              />
              <button className="choice" disabled={busy || !nickname.trim()}>
                提交全站战绩榜
              </button>
            </form>
          )}
          <button
            className={primary}
            onClick={() => {
              try {
                downloadKlineCard(r, benchmark, theme);
                setError('');
              } catch (err) {
                setError(message(err));
              }
            }}
          >
            <Download size={16} />
            下载战绩卡片
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
    </section>
  );
}

export function KlineTrainer() {
  const [market, setMarket] = useState<KlineMarket>('all');
  const [rounds, setRounds] = useState<KlineRounds>(60);
  const [stats, setStats] = useState<KlineStats>();
  const [game, setGame] = useState<KlineSession>();
  const [allBars, setAllBars] = useState<BlindBar[]>([]);
  const [visibleCount, setVisibleCount] = useState(0);
  const [ratio, setRatio] = useState(1);
  const [actions, setActions] = useState<TradeAction[]>([]);
  const [result, setResult] = useState<KlineReveal>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<KlineStep>();
  const [revision, refresh] = useState(0);
  const started = useRef(false);
  const locked = useRef(false);
  const mountedRef = useRef(true);
  const lastRepeatAtRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const visibleBars = useMemo(
    () => (visibleCount > 0 ? allBars.slice(0, visibleCount) : []),
    [allBars, visibleCount]
  );
  const account = useMemo(
    () => (game && visibleBars.length ? replay(visibleBars, game.warmupCount, actions) : undefined),
    [game, visibleBars, actions]
  );
  const day = game ? visibleCount - game.warmupCount : 0;
  const finished = !!game && day >= game.rounds;
  const blocked = busy || !!retry || finished || !!result;
  const canBuy = !blocked && !!account && account.cash > 0;
  const canSell = !blocked && !!account && account.shares > 0;

  async function perform(task: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (err) {
      if (mountedRef.current) setError(message(err));
    } finally {
      locked.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  function start() {
    void api
      .getKlineStats(false)
      .then((s) => {
        if (mountedRef.current) setStats(s);
      })
      .catch(() => {});
    void perform(async () => {
      const next = await api.createKlineSession(market, rounds);
      if (!mountedRef.current) return;
      const combined = sessionBars(next.bars, next.futureBars);
      setGame(next);
      setAllBars(combined);
      setVisibleCount(next.bars.length);
      setActions([]);
      setRetry(undefined);
      setResult(undefined);
    });
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start();
  }, []);

  function advanceRemote(step: KlineStep) {
    if (!game) return;
    const prevActions = actions;
    void perform(async () => {
      if (step.action) setActions([...prevActions, step.action]);
      try {
        const { bars } = await api.stepKlineSession(game.sessionId, step);
        if (!mountedRef.current) return;
        setAllBars((prev) => [...prev, ...bars]);
        setVisibleCount((prev) => prev + bars.length);
        setRetry(undefined);
      } catch (err) {
        if (mountedRef.current) {
          setActions(prevActions);
          setRetry(step);
        }
        throw err;
      }
    });
  }

  function trade(command: 'buy' | 'sell' | 'wait' | 'skip') {
    if (!game || blocked || (command === 'buy' && !canBuy) || (command === 'sell' && !canSell))
      return;
    const barIdx = visibleCount - 1;
    const days: 1 | 5 = command === 'skip' ? 5 : 1;
    const action: TradeAction | undefined =
      command === 'buy' || command === 'sell' ? { barIdx, type: command, ratio } : undefined;

    // Fast path: full blind series already loaded locally -> instant 0ms step.
    if (visibleCount < allBars.length) {
      if (action) {
        setActions((prev) =>
          prev[prev.length - 1]?.barIdx === action.barIdx ? prev : [...prev, action]
        );
      }
      setVisibleCount((prev) => nextVisibleCount(prev, allBars.length, days));
      return;
    }

    // Legacy fallback if server response did not include futureBars.
    advanceRemote({ barIdx, action, days });
  }

  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>();
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (
      !game ||
      result ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.isComposing ||
      e.defaultPrevented
    )
      return;
    if (
      e.target instanceof HTMLElement &&
      (e.target.isContentEditable || e.target.closest('input, textarea, select'))
    )
      return;
    const command = shortcuts[e.key.toLowerCase()];
    if (!command) return;
    e.preventDefault();
    if (e.repeat) {
      // Never repeat buy/sell orders; allow smooth throttled hold for wait/skip.
      if (command === 'buy' || command === 'sell') return;
      const now = performance.now();
      const gap = command === 'skip' ? 130 : 75;
      if (now - lastRepeatAtRef.current < gap) return;
      lastRepeatAtRef.current = now;
    } else {
      lastRepeatAtRef.current = performance.now();
    }
    trade(command);
  };

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => keyHandlerRef.current?.(e);
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);

  function reveal(nickname?: string) {
    if (!game) return;
    void perform(async () => {
      const response = await api.revealKlineSession(game.sessionId, {
        actions,
        endIdx: visibleCount - 1,
        nickname,
        submitLeaderboard: !!nickname,
      });
      if (!mountedRef.current) return;
      setResult(response);
      if (response.submitted) refresh((n) => n + 1);
    });
  }

  const latestClose = visibleCount > 0 ? allBars[visibleCount - 1]?.close : undefined;

  return (
    <section className="kline grid min-w-0 gap-5 text-ink">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="font-mono text-[11px] tracking-wider text-ink-dim sm:text-xs sm:tracking-[0.14em]">
            K 线盲测
          </div>
          <h2 className="mt-2 text-balance text-lg font-semibold tracking-tight text-ink sm:text-xl">
            K 线双盲实盘训练营
          </h2>
          <p className="mt-2 text-xs leading-5 text-ink-muted">
            隐去股票和日期，从 100 点出发。每次按当前收盘价成交，再揭开下一根 K 线。
          </p>
        </div>
        {stats && (
          <span className="text-xs text-ink-dim">
            历史行情已同步 {stats.synced} / {stats.total} 只
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-ink-muted">新局设置</span>
        <div role="group" aria-label="新局市场" className="flex flex-wrap gap-1">
          {(Object.keys(markets) as KlineMarket[]).map((m) => (
            <button
              key={m}
              className="choice"
              aria-pressed={market === m}
              onClick={() => setMarket(m)}
            >
              {markets[m]}
            </button>
          ))}
        </div>
        <div role="group" aria-label="新局天数" className="flex gap-1">
          {([60, 90, 120] as const).map((n) => (
            <button
              key={n}
              className="choice"
              aria-pressed={rounds === n}
              onClick={() => setRounds(n)}
            >
              {n}日
            </button>
          ))}
        </div>
        <button className={primary} disabled={busy} onClick={start}>
          <RefreshCw size={15} />
          新开一局
        </button>
      </div>
      {error && (
        <div role="alert" className="flex items-center gap-3 text-sm text-danger">
          {error}
          {retry && (
            <button className="choice" disabled={busy} onClick={() => advanceRemote(retry)}>
              重试本步
            </button>
          )}
        </div>
      )}
      {!game && busy && <p role="status">正在抽取行情…</p>}
      {game && account && latestClose !== undefined && (
        <>
          {result && (
            <Report result={result} benchmark={account.benchmark} busy={busy} submit={reveal} />
          )}
          <div className="lab-panel min-w-0 border border-line bg-surface p-3 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="font-mono text-lg">{latestClose.toFixed(2)}</strong>
                <span className={tone(account.benchmarkReturn)}>
                  {pct(account.benchmarkReturn)}
                </span>
                <span className="text-ink-muted">
                  {game.fallback ? '内置模拟行情' : '历史行情'} · {result ? '复盘' : '盲测中'}
                </span>
              </div>
              <span role="status" className="font-mono text-accent">
                第 {day} / {game.rounds} 天
              </span>
            </div>
            <div className="mb-5 h-0.5 overflow-hidden bg-line">
              <div
                className="h-full origin-left bg-accent will-change-transform"
                style={{ transform: `scaleX(${Math.min(1, day / game.rounds)})` }}
              />
            </div>
            <dl className="mb-5 grid grid-cols-2 gap-3 border-b border-line pb-4 min-[480px]:grid-cols-3 lg:grid-cols-6">
              <Metric label="账户总资产" value={money(account.equity)} />
              <Metric
                label="收益率"
                value={pct(account.totalReturn)}
                color={tone(account.totalReturn)}
              />
              <Metric label="持仓仓位" value={(account.position * 100).toFixed(1) + '%'} />
              <Metric
                label="浮动盈亏"
                value={money(account.floating)}
                color={tone(account.floating)}
              />
              <Metric
                label="已实现盈亏"
                value={money(account.realized)}
                color={tone(account.realized)}
              />
              <Metric
                label="最大回撤"
                value={pct(-account.maxDrawdown)}
                color={tone(-account.maxDrawdown)}
              />
            </dl>
            <KlineChart
              key={game.sessionId}
              allBars={allBars}
              visibleCount={visibleCount}
              warmupCount={game.warmupCount}
              account={account}
              dates={result?.dates}
            />
            {!result && (
              <div className="mt-4 grid gap-3 border-t border-line pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                  <div role="group" aria-label="交易比例" className="flex items-center gap-1">
                    <span className="mr-1">交易比例</span>
                    {[0.25, 0.5, 1].map((n) => (
                      <button
                        key={n}
                        className="choice"
                        aria-pressed={ratio === n}
                        onClick={() => setRatio(n)}
                      >
                        {n * 100}%
                      </button>
                    ))}
                  </div>
                  <span>
                    可用 {money(account.cash)}　·　已交易 {actions.length} 笔
                  </span>
                </div>
                <div className="kline-deck grid grid-cols-2 gap-2 lg:grid-cols-5">
                  <button
                    className="choice kline-buy"
                    disabled={!canBuy}
                    onClick={() => trade('buy')}
                  >
                    买入 (B)
                  </button>
                  <button
                    className="choice kline-sell"
                    disabled={!canSell}
                    onClick={() => trade('sell')}
                  >
                    卖出 (S)
                  </button>
                  <button className="choice" disabled={blocked} onClick={() => trade('wait')}>
                    观望 +1日 (Space)
                  </button>
                  <button className="choice" disabled={blocked} onClick={() => trade('skip')}>
                    快进 +5日 (W)
                  </button>
                  <button
                    className={primary + ' col-span-2 lg:col-span-1'}
                    disabled={busy || !!retry || day < 10}
                    onClick={() => reveal()}
                  >
                    {finished ? '交卷揭晓' : '提前交卷揭晓'}
                  </button>
                </div>
                <p className="text-xs leading-5 text-ink-muted">
                  买入按可用资金、卖出按持仓计算，双向佣金万五。满 10
                  天可交卷，未卖出部分按收盘价计值。每局有效期 2 小时。
                </p>
              </div>
            )}
          </div>
        </>
      )}
      <Leaderboard revision={revision} />
    </section>
  );
}
