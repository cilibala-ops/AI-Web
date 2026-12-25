import {
  Briefcase,
  ChartCandlestick,
  Database,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { api, type KlineMarket } from '../../lib/api';
import { percent, tone, usd } from '../stocks/shared';

type Props = { showToast: (message: string, type?: 'ok' | 'error') => void };
const control =
  'border border-line bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-accent disabled:opacity-50';
const button = `${control} inline-flex items-center justify-center gap-1.5 whitespace-nowrap hover:border-accent`;
const toolbar = 'flex flex-wrap items-center gap-3';
const heading = 'flex items-center gap-2 text-sm font-semibold text-ink';
const mono = 'font-mono tabular-nums';
const markets = { all: '全部市场', cn: 'A 股', us: '美股', hk: '港股', sh: '沪市', sz: '深市' };
const syncOptions = [
  ['all', '同步全部'],
  ['13f', '仅同步 13F'],
  ['chains', '仅同步产业链与财报'],
] as const;
const statuses = {
  ok: ['正常', 'bg-ok-bg text-ok'],
  pending: ['等待', 'bg-surface-2 text-ink-muted'],
  error: ['异常', 'bg-danger-bg text-danger'],
};
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function time(value?: string) {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? dateFormat.format(ms) : '—';
}

function useAdminData<T>(load: () => Promise<T>, showToast: Props['showToast']) {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState('');
  const [revision, setRevision] = useState(0);

  const refresh = useCallback(() => {
    setConfirm('');
    setLoading(true);
    setRevision((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    load()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (!active) return;
        setData(undefined);
        setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [load, revision]);

  const locked = loading || !!busy;
  async function run(key: string, operation: () => Promise<unknown>, message: string) {
    setConfirm('');
    setBusy(key);
    try {
      await operation();
      showToast(message);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      // Sync can commit part of a batch even when another upstream failed.
      setBusy('');
      refresh();
    }
  }

  function remove(
    key: string,
    label: string,
    question: string,
    operation: () => Promise<unknown>,
    message: string,
    empty = false
  ) {
    if (busy === key) return <span className="text-xs text-ink-dim">处理中…</span>;
    if (confirm === key)
      return (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="whitespace-normal break-all text-danger">{question}</span>
          <button
            type="button"
            disabled={locked}
            className="font-medium text-danger hover:underline"
            onClick={() => run(key, operation, message)}
          >
            确认{label.startsWith('清空') ? '清空' : label}
          </button>
          <button
            type="button"
            className="text-ink-muted hover:text-ink"
            onClick={() => setConfirm('')}
          >
            取消
          </button>
        </div>
      );
    return (
      <button
        type="button"
        disabled={locked || empty}
        onClick={() => setConfirm(key)}
        className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-ink-muted hover:text-danger disabled:opacity-40"
      >
        <Trash2 className="h-3.5 w-3.5" />
        {label}
      </button>
    );
  }
  return { data, loading, locked, error, busy, run, refresh, remove, confirm, setConfirm };
}

function DataTable({
  columns,
  children,
  empty,
}: {
  columns: string[];
  children: ReactNode;
  empty?: string;
}) {
  return (
    <div className="admin-table overflow-hidden border border-line">
      <div className="max-h-[28rem] overflow-auto overscroll-contain">
        <table className="w-full whitespace-nowrap text-left text-xs tabular-nums text-ink-2">
          <thead className="bg-surface text-ink-muted">
            <tr>
              {columns.map((label) => (
                <th key={label} className="px-4 py-3 font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line [&_td]:px-4 [&_td]:py-3 [&_tr:hover]:bg-surface/60">
            {children}
          </tbody>
        </table>
        {empty && <p className="py-8 text-center text-xs text-ink-dim">{empty}</p>}
      </div>
    </div>
  );
}

function SearchField({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
}) {
  return (
    <label className="relative min-w-0 flex-1 basis-44 sm:max-w-xs">
      <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-dim" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        className={`${control} w-full pl-9`}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}

function Metric({ label, value, detail }: { label: string; value: ReactNode; detail: ReactNode }) {
  return (
    <div className="admin-card flex min-w-0 flex-col justify-between gap-2 border border-line bg-surface p-3 sm:p-4">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="font-mono text-xl font-semibold tabular-nums text-ink">{value}</dd>
      <dd className="text-xs text-ink-dim">{detail}</dd>
    </div>
  );
}

export function StocksAdminPanel({ showToast }: Props) {
  const [symbol, setSymbol] = useState('');
  const [nickname, setNickname] = useState('');
  const [market, setMarket] = useState<KlineMarket>('all');
  const stocks = useAdminData(api.adminGetStocksOverview, showToast);
  const loadBoard = useCallback(() => api.adminGetKlineOverview(market), [market]);
  const board = useAdminData(loadBoard, showToast);
  const { data } = stocks;
  const cache = data?.xrayCache;
  const stats = board.data?.stats;
  const syncing = board.busy === 'sync' || board.data?.syncing;
  const stockQuery = symbol.trim().toLowerCase();
  const items =
    cache?.items.filter((x) =>
      [x.symbol, x.name].some((v) => v.toLowerCase().includes(stockQuery))
    ) ?? [];
  const entries =
    board.data?.entries.filter((e) =>
      e.nickname.toLowerCase().includes(nickname.trim().toLowerCase())
    ) ?? [];
  const errors = data?.managers.filter((m) => m.status === 'error').length;

  useEffect(() => {
    if (!syncing || board.locked || board.confirm) return;
    const timer = window.setTimeout(board.refresh, 5000);
    return () => window.clearTimeout(timer);
  }, [syncing, board.locked, board.confirm, board.refresh]);

  return (
    <div className="min-w-0 space-y-7 p-5 sm:p-8">
      <div className="space-y-3">
        <div className={toolbar}>
          <h2 className={heading}>个股与训练管理</h2>
          <button
            type="button"
            className={`${button} ml-auto`}
            disabled={stocks.locked || board.locked}
            onClick={() => {
              stocks.refresh();
              board.refresh();
            }}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${stocks.loading || board.loading ? 'animate-spin' : ''}`}
            />
            刷新
          </button>
        </div>
        <dl className="grid grid-cols-2 gap-2 sm:gap-4 xl:grid-cols-4">
          <Metric
            label="13F 已同步机构"
            value={
              data
                ? `${data.managers.filter((m) => m.reportDate).length} / ${data.managers.length}`
                : '—'
            }
            detail={
              data
                ? `${errors} 家异常 · ${data.managers.filter((m) => m.status === 'pending').length} 家等待`
                : '机构状态'
            }
          />
          <Metric
            label="产业链与财报"
            value={
              <span className="block text-xs leading-5">
                产业链 {time(data?.chainsUpdatedAt)}
                <br />
                财报 {time(data?.earningsUpdatedAt)}
              </span>
            }
            detail={
              data ? `${data.chainCount} 条产业链 · ${data.earningsCount} 家财报` : '更新时间'
            }
          />
          <Metric
            label="X 光机缓存"
            value={cache ? `${cache.count} / ${cache.capacity}` : '—'}
            detail={cache ? `${cache.ttlHours} 小时 TTL · LRU` : '缓存容量'}
          />
          <Metric
            label="K 线盲测题库"
            value={stats ? `${stats.synced} / ${stats.total}` : '—'}
            detail={board.data ? `全站榜单 ${board.data.entryCount} 条` : '全站榜单'}
          />
        </dl>
      </div>

      <section className="space-y-3">
        <div className={toolbar}>
          <h3 className={`${heading} mr-auto`}>
            <Briefcase className="h-4 w-4 text-ink-dim" />
            13F 季报与产业链同步中心
          </h3>
          <div className="flex flex-wrap gap-2">
            {syncOptions.map(([scope, label]) => (
              <button
                key={scope}
                type="button"
                className={button}
                disabled={stocks.locked}
                onClick={() =>
                  stocks.run(scope, () => api.adminSyncStocks(scope), '个股数据同步完成')
                }
              >
                {stocks.busy === scope && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {label}
              </button>
            ))}
          </div>
        </div>
        {stocks.error && (
          <p
            role="alert"
            className="border border-danger-border bg-danger-bg p-3 text-xs text-danger"
          >
            {stocks.error}
          </p>
        )}
        <p className="text-xs text-ink-muted">
          产业链历史行情 · {data?.chainsHistoryAt ? time(data.chainsHistoryAt) : '待同步'}
        </p>
        <DataTable
          columns={['机构', '风格', '最新报告期', '披露日', '持仓数', '上次同步', '状态']}
          empty={!data ? (stocks.loading ? '正在加载机构状态…' : '暂无机构数据') : undefined}
        >
          {data?.managers.map((m) => {
            const [label, color] = statuses[m.status] ?? statuses.error;
            return (
              <tr key={m.cik}>
                <td className="font-medium text-ink">
                  {m.name}
                  <div className="mt-1 font-normal text-ink-dim">{m.fund}</div>
                </td>
                <td>{m.style}</td>
                <td className={mono}>{m.reportDate || '—'}</td>
                <td className={mono}>{m.filingDate || '—'}</td>
                <td className={mono} title={m.reportDate ? usd(m.totalValueUSD) : undefined}>
                  {m.reportDate ? m.holdingCount : '—'}
                </td>
                <td className={mono}>{time(m.fetchedAt)}</td>
                <td>
                  <span
                    className={`admin-badge px-2 py-1 ${color}`}
                    title={m.errorMsg || undefined}
                  >
                    {label}
                  </span>
                  {m.errorMsg && (
                    <div className="mt-1 max-w-48 truncate text-danger" title={m.errorMsg}>
                      {m.errorMsg}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </DataTable>
      </section>

      <section className="space-y-3 border-t border-line pt-6">
        <div className={toolbar}>
          <h3 className={heading}>
            <Database className="h-4 w-4 text-ink-dim" />
            个股 X 光机缓存管理
          </h3>
          <span className="mr-auto text-xs text-ink-dim">
            {cache && `${cache.ttlHours} 小时 TTL · 上限 ${cache.capacity} 条 LRU`}
          </span>
          {stocks.remove(
            'cache',
            '清空全部缓存',
            `清空全部 ${cache?.count} 条缓存？`,
            () => api.adminDeleteXRayCache(),
            '缓存已清空',
            !cache?.count
          )}
        </div>
        <div className={toolbar}>
          <SearchField
            label="搜索代码或名称"
            value={symbol}
            change={(value) => {
              setSymbol(value);
              stocks.setConfirm('');
            }}
          />
          <span className="text-xs text-ink-dim">
            {items.length} 条{cache && cache.count > cache.items.length && ' · 仅筛选最近 100 条'}
          </span>
        </div>
        <DataTable
          columns={['代码', '名称', '市场', '缓存时间', '操作']}
          empty={
            !items.length
              ? stocks.loading
                ? '正在加载缓存…'
                : cache?.count
                  ? '没有匹配的缓存'
                  : '暂无缓存'
              : undefined
          }
        >
          {items.map((x) => (
            <tr key={x.symbol}>
              <td className={mono}>{x.symbol}</td>
              <td className="font-medium text-ink">{x.name || '—'}</td>
              <td>{markets[x.market] || '—'}</td>
              <td className={mono}>{time(x.fetchedAt)}</td>
              <td>
                {stocks.remove(
                  x.symbol,
                  '清除',
                  `清除 ${x.symbol} 的缓存？`,
                  () => api.adminDeleteXRayCache(x.symbol),
                  `${x.symbol} 缓存已清除`,
                  !x.symbol
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      </section>

      <section className="space-y-3 border-t border-line pt-6">
        <h3 className={heading}>
          <ChartCandlestick className="h-4 w-4 text-ink-dim" />K 线盲测题库与战绩榜审核
        </h3>
        {board.error && (
          <p
            role="alert"
            className="border border-danger-border bg-danger-bg p-3 text-xs text-danger"
          >
            {board.error}
          </p>
        )}
        <div
          className={`admin-card ${toolbar} border border-line bg-surface p-4 text-xs text-ink-muted`}
        >
          <span>
            已同步{' '}
            <strong className="text-ink">{stats ? `${stats.synced} / ${stats.total}` : '—'}</strong>{' '}
            只
          </span>
          <span>
            共{' '}
            <strong className="text-ink">{stats?.totalBars.toLocaleString('zh-CN') ?? '—'}</strong>{' '}
            根日线
          </span>
          <span className="mr-auto">最新日期 {stats?.latestDate || '—'}</span>
          <button
            type="button"
            className={button}
            disabled={board.locked || syncing}
            onClick={() => board.run('sync', api.adminSyncKline, '题库同步完成')}
          >
            {syncing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                题库同步中…
              </>
            ) : (
              '立即同步题库'
            )}
          </button>
        </div>
        <div className={toolbar}>
          <select
            className={control}
            aria-label="筛选榜单市场"
            value={market}
            disabled={board.locked}
            onChange={(e) => {
              setMarket(e.target.value as KlineMarket);
              board.setConfirm('');
            }}
          >
            {(['all', 'cn', 'us', 'hk'] as const).map((m) => (
              <option key={m} value={m}>
                {markets[m]}
              </option>
            ))}
          </select>
          <SearchField
            label="搜索昵称"
            value={nickname}
            change={(value) => {
              setNickname(value);
              board.setConfirm('');
            }}
          />
          <span className="mr-auto text-xs text-ink-dim">
            {entries.length} 条 · 当前市场前 100 名
          </span>
          {board.remove(
            'clear',
            '清空全部榜单',
            `永久删除所有市场的 ${board.data?.entryCount} 条战绩？`,
            api.adminClearKlineBoard,
            '全站榜单已清空',
            !board.data?.entryCount
          )}
        </div>
        <DataTable
          columns={['排名', '昵称', '超额 Alpha', '收益率', '标的', '历史区间', '提交时间', '操作']}
          empty={
            !entries.length
              ? board.loading
                ? '正在加载榜单…'
                : board.data?.entryCount
                  ? '没有匹配的战绩'
                  : '暂无战绩'
              : undefined
          }
        >
          {entries.map((e) => (
            <tr key={e.id}>
              <td className={mono}>{e.rank}</td>
              <td className="font-medium text-ink">
                {e.nickname}
                <div className="mt-1 font-normal text-ink-dim">
                  {e.rankTitle} · {e.rounds} 轮
                </div>
              </td>
              <td className={`${mono} ${tone(e.alpha)}`}>{percent(e.alpha * 100)}</td>
              <td className={`${mono} ${tone(e.totalReturn)}`}>{percent(e.totalReturn * 100)}</td>
              <td>
                {e.revealedName}
                <div className="mt-1 text-ink-dim">
                  {markets[e.market]} · {e.revealedSymbol}
                </div>
              </td>
              <td className={mono}>{e.periodLabel}</td>
              <td className={mono}>{time(e.createdAt)}</td>
              <td>
                {board.remove(
                  String(e.id),
                  '删除',
                  `删除「${e.nickname}」这条战绩？`,
                  () => api.adminDeleteKlineEntry(e.id),
                  '战绩已删除'
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      </section>
    </div>
  );
}
