import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowDownUp,
  Bell,
  ChevronDown,
  ChevronUp,
  Filter,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import {
  api,
  formatCurrencyCompact,
  formatFundSize,
  type FundItem,
  type FundsDashboard,
  type LimitEvent,
} from '../lib/api';
import { AddFundModal } from '../components/funds/AddFundModal';
import { AdminAuthModal } from '../components/layout/AdminAuthModal';

type IndexFilter = 'all' | 'nasdaq100' | 'sp500' | 'other';
type StatusFilter = 'all' | 'purchasable' | 'open' | 'limited' | 'suspended';
type ShareFilter = 'all' | 'A' | 'C' | 'USD';
type SortKey = 'limit_desc' | 'return1y_desc' | 'daily_desc' | 'fee_asc';

const minLimitPresets = [
  { label: '不限额度', value: 0 },
  { label: '≥ ¥5', value: 5 },
  { label: '≥ ¥10', value: 10 },
  { label: '≥ ¥50', value: 50 },
  { label: '≥ ¥100', value: 100 },
  { label: '≥ ¥500', value: 500 },
  { label: '≥ ¥1,000', value: 1000 },
];

function indexLabel(t: string) {
  if (t === 'nasdaq100') return '纳指 100';
  if (t === 'sp500') return '标普 500';
  return '其他 QDII';
}

function statusBadge(fund: FundItem) {
  if (fund.status === 'open') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-400/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        开放不限额
      </span>
    );
  }
  if (fund.status === 'limited') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/15 px-2.5 py-0.5 text-xs font-semibold text-amber-200">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
        限大额 · {formatCurrencyCompact(fund.effectiveDailyLimit)}/日
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/35 bg-rose-500/10 px-2.5 py-0.5 text-xs font-medium text-rose-300">
      <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
      暂停申购
    </span>
  );
}

function formatPct(val: number | null | undefined) {
  if (val === null || val === undefined) return '--';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

function pctColor(val: number | null | undefined) {
  if (val === null || val === undefined) return 'text-slate-400';
  if (val > 0) return 'text-rose-400'; // A-share / China fund convention: red up, green down
  if (val < 0) return 'text-emerald-400';
  return 'text-slate-300';
}

function parseFeeRate(rate: string): number {
  const n = parseFloat(rate.replace('%', ''));
  return Number.isFinite(n) ? n : 99;
}

function limitNumericRank(f: FundItem): number {
  if (f.status === 'open') return Number.POSITIVE_INFINITY;
  if (f.status === 'limited') return f.effectiveDailyLimit ?? 0;
  return -1;
}

function eventBadge(ev: LimitEvent) {
  switch (ev.changeType) {
    case 'relaxed':
    case 'reopened':
      return { text: ev.changeType === 'reopened' ? '恢复申购' : '额度放宽', cls: 'text-emerald-300 border-emerald-400/35 bg-emerald-400/10' };
    case 'suspended':
      return { text: '暂停申购', cls: 'text-rose-300 border-rose-400/35 bg-rose-400/10' };
    case 'tightened':
      return { text: '额度收紧', cls: 'text-amber-300 border-amber-400/35 bg-amber-400/10' };
    default:
      return { text: '状态变更', cls: 'text-cyan-300 border-cyan-400/35 bg-cyan-400/10' };
  }
}

export function FundsPage() {
  const [data, setData] = useState<FundsDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [authProtected, setAuthProtected] = useState(false);

  // Filters
  const [indexFilter, setIndexFilter] = useState<IndexFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [shareFilter, setShareFilter] = useState<ShareFilter>('all');
  const [minLimit, setMinLimit] = useState<number>(0);
  const [starredOnly, setStarredOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('limit_desc');

  // UI states
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const load = useCallback(async (force = false) => {
    setError('');
    if (force) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await api.getFunds(force);
      setData(res);
    } catch (err) {
      setError((err as Error).message || '加载失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    api
      .getAuthStatus()
      .then((res) => setAuthProtected(res.protected))
      .catch(() => {});
  }, [load]);

  const filtered = useMemo(() => {
    const list = data?.funds || [];
    const q = query.trim().toLowerCase();

    return list
      .filter((f) => {
        if (indexFilter !== 'all' && f.indexType !== indexFilter) return false;
        if (statusFilter === 'purchasable' && f.status === 'suspended') return false;
        if (
          statusFilter !== 'all' &&
          statusFilter !== 'purchasable' &&
          f.status !== statusFilter
        ) {
          return false;
        }
        if (shareFilter !== 'all' && f.shareClass !== shareFilter) return false;
        if (starredOnly && !f.starred) return false;
        if (minLimit > 0) {
          if (f.status === 'suspended') return false;
          if (f.status === 'limited' && (f.effectiveDailyLimit ?? 0) < minLimit) {
            return false;
          }
        }
        if (q) {
          const hay = `${f.code} ${f.name} ${f.company} ${f.note}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (sortKey) {
          case 'return1y_desc':
            return (b.return1y ?? -9999) - (a.return1y ?? -9999);
          case 'daily_desc':
            return (b.dailyChange ?? -9999) - (a.dailyChange ?? -9999);
          case 'fee_asc':
            return parseFeeRate(a.feeRate) - parseFeeRate(b.feeRate);
          default: {
            const diff = limitNumericRank(b) - limitNumericRank(a);
            if (diff !== 0) return diff;
            if (a.starred !== b.starred) return a.starred ? -1 : 1;
            return a.code.localeCompare(b.code);
          }
        }
      });
  }, [data, indexFilter, statusFilter, shareFilter, minLimit, starredOnly, query, sortKey]);

  const filteredQuotaSum = useMemo(() => {
    let sum = 0;
    let hasUnlimited = false;
    let purchasable = 0;
    for (const f of filtered) {
      if (f.status === 'open') {
        hasUnlimited = true;
        purchasable++;
      } else if (f.status === 'limited') {
        purchasable++;
        sum += f.effectiveDailyLimit ?? 0;
      }
    }
    return { sum, hasUnlimited, purchasable };
  }, [filtered]);

  const toggleStar = async (fund: FundItem) => {
    try {
      await api.updateFund(fund.code, { starred: !fund.starred });
      await load(false);
    } catch (err) {
      const typed = err as Error & { needAuth?: boolean };
      if (typed.needAuth) setAuthOpen(true);
      else setError(typed.message);
    }
  };

  const removeFund = async (fund: FundItem) => {
    if (!window.confirm(`确定从监控列表移除「${fund.name} (${fund.code})」？`)) return;
    try {
      await api.deleteFund(fund.code);
      await load(false);
    } catch (err) {
      const typed = err as Error & { needAuth?: boolean };
      if (typed.needAuth) setAuthOpen(true);
      else setError(typed.message);
    }
  };

  const summary = data?.summary;

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 pt-28 pb-12 sm:px-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="inline-flex items-center gap-2 font-mono text-xs tracking-widest text-amber-400">
            <Activity className="h-3.5 w-3.5" />
            QDII QUOTA RADAR // 场外美股限购监控终端
          </div>
          <h1 className="mt-1.5 text-3xl font-bold text-white sm:text-4xl">
            纳斯达克 100 & 标普 500 限购雷达
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            实时抓取公募 QDII 申购状态与单日限购额度，自动归一化暂停/不限额边界，并在 SQLite 留存历史异动日志。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {authProtected && (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-400/20"
            >
              <KeyRound className="h-3.5 w-3.5" />
              管理员口令
            </button>
          )}
          <button
            type="button"
            onClick={() => load(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-400/40 hover:text-cyan-200 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? '实时同步中...' : '强制刷新行情'}
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-300"
          >
            <Plus className="h-4 w-4" />
            添加基金代码
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="hud-card rounded-2xl p-5"
        >
          <div className="text-xs text-slate-400">监控基金总数</div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-white">
            {summary?.totalFunds ?? '--'}
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-slate-500">
            纳指100: {summary?.nasdaqTotal ?? '-'} 只 · 标普500: {summary?.sp500Total ?? '-'} 只
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="hud-card rounded-2xl p-5"
        >
          <div className="text-xs text-slate-400">当前可申购标的</div>
          <div className="mt-2 flex items-baseline gap-2 font-mono text-3xl font-bold tabular-nums text-emerald-400">
            {summary?.purchasableCount ?? '--'}
            <span className="text-xs font-normal text-slate-400">
              (不限额 {summary?.openCount ?? 0} / 限大额 {summary?.limitedCount ?? 0})
            </span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-slate-500">
            纳指可买 {summary?.nasdaqPurchasable ?? '-'} · 标普可买 {summary?.sp500Purchasable ?? '-'}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="hud-card rounded-2xl p-5"
        >
          <div className="text-xs text-slate-400">今日理论最大可买总额</div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-amber-300">
            {summary
              ? `${formatCurrencyCompact(summary.totalDailyQuota)}${summary.hasUnlimited ? '+' : ''}`
              : '--'}
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-slate-500">
            当前筛选结果可买：{formatCurrencyCompact(filteredQuotaSum.sum)}
            {filteredQuotaSum.hasUnlimited ? '+' : ''} ({filteredQuotaSum.purchasable}只)
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="hud-card rounded-2xl p-5"
        >
          <div className="text-xs text-slate-400">暂停申购数量</div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-rose-400">
            {summary?.suspendedCount ?? '--'}
          </div>
          <div className="mt-1.5 truncate font-mono text-[11px] text-slate-500">
            同步时间：
            {summary?.lastUpdated
              ? new Date(summary.lastUpdated).toLocaleTimeString('zh-CN', { hour12: false })
              : '--'}
          </div>
        </motion.div>
      </div>

      {/* Multi-Dimensional Filter & Sort Console */}
      <div className="hud-card space-y-4 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Index Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', '全部指数'],
                ['nasdaq100', '纳斯达克 100'],
                ['sp500', '标普 500'],
                ['other', '其他'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setIndexFilter(val)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  indexFilter === val
                    ? 'bg-cyan-400 text-slate-950'
                    : 'border border-white/10 bg-white/5 text-slate-300 hover:border-cyan-400/40'
                }`}
              >
                {label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setStarredOnly((v) => !v)}
              className={`ml-1 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                starredOnly
                  ? 'border border-amber-400/50 bg-amber-400/15 text-amber-200'
                  : 'border border-white/10 bg-white/5 text-slate-400 hover:text-amber-200'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${starredOnly ? 'fill-amber-400 text-amber-400' : ''}`} />
              仅看星标
            </button>
          </div>

          {/* Search Input */}
          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索代码、基金名称、公司或备注..."
              className="w-full rounded-xl border border-white/15 bg-slate-950/75 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-3 text-xs">
          <div className="flex items-center gap-1.5 text-slate-400">
            <Filter className="h-3.5 w-3.5 text-cyan-400" />
            <span>状态:</span>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['all', '全部'],
                  ['purchasable', '仅看可买'],
                  ['open', '不限额'],
                  ['limited', '限大额'],
                  ['suspended', '暂停申购'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatusFilter(val)}
                  className={`rounded-lg px-2.5 py-1 text-xs transition ${
                    statusFilter === val
                      ? 'bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-400/45'
                      : 'bg-white/[0.04] text-slate-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-slate-400">
            <span>份额:</span>
            <select
              value={shareFilter}
              onChange={(e) => setShareFilter(e.target.value as ShareFilter)}
              className="rounded-lg border border-white/15 bg-slate-950/80 px-2.5 py-1 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
            >
              <option value="all">全部份额</option>
              <option value="A">A 类</option>
              <option value="C">C 类</option>
              <option value="USD">美元</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-slate-400">
            <span>最低额度:</span>
            <select
              value={minLimit}
              onChange={(e) => setMinLimit(Number(e.target.value))}
              className="rounded-lg border border-white/15 bg-slate-950/80 px-2.5 py-1 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
            >
              {minLimitPresets.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="ml-auto flex items-center gap-1.5 text-slate-400">
            <ArrowDownUp className="h-3.5 w-3.5 text-amber-400" />
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="rounded-lg border border-white/15 bg-slate-950/80 px-2.5 py-1 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
            >
              <option value="limit_desc">按单日限额：高 → 低</option>
              <option value="return1y_desc">按近 1 年收益：高 → 低</option>
              <option value="daily_desc">按日涨跌幅：高 → 低</option>
              <option value="fee_asc">按申购费率：低 → 高</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Fund List / Telemetry Table */}
      <div className="hud-card overflow-hidden rounded-2xl">
        <div className="hidden grid-cols-12 gap-3 border-b border-white/10 bg-white/[0.02] px-5 py-3 font-mono text-[11px] text-slate-400 md:grid">
          <div className="col-span-4">基金名称 / 代码 / 公司</div>
          <div className="col-span-2">指数 / 份额</div>
          <div className="col-span-3">实时申购状态与单日限额</div>
          <div className="col-span-2 text-right">日涨跌 / 近1年 / 费率</div>
          <div className="col-span-1 text-right">操作</div>
        </div>

        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-white/5" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center text-sm text-slate-400">
            没有符合当前筛选条件的基金，试试放宽「状态」或「最低额度」过滤条件。
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {filtered.map((fund) => {
              const isOpen = expandedCode === fund.code;
              return (
                <div
                  key={fund.code}
                  className="transition-colors hover:bg-white/[0.025]"
                >
                  <div className="grid grid-cols-1 items-center gap-3 px-5 py-4 md:grid-cols-12">
                    {/* Name & Code */}
                    <div className="flex items-start gap-3 md:col-span-4">
                      <button
                        type="button"
                        onClick={() => toggleStar(fund)}
                        title={fund.starred ? '取消星标' : '设为星标'}
                        className="mt-0.5 shrink-0 text-slate-500 transition hover:text-amber-300"
                      >
                        <Star
                          className={`h-4 w-4 ${
                            fund.starred ? 'fill-amber-400 text-amber-400' : ''
                          }`}
                        />
                      </button>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setExpandedCode(isOpen ? null : fund.code)}
                          className="text-left text-sm font-semibold text-white hover:text-cyan-200"
                        >
                          {fund.name}
                        </button>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500">
                          <span className="text-cyan-300/90">{fund.code}</span>
                          {fund.company && <span>{fund.company}</span>}
                          {fund.navDate && <span>净值 {fund.navDate}</span>}
                        </div>
                      </div>
                    </div>

                    {/* Index & Share */}
                    <div className="flex flex-wrap items-center gap-1.5 md:col-span-2">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                          fund.indexType === 'nasdaq100'
                            ? 'border-cyan-400/30 bg-cyan-400/10 text-cyan-200'
                            : fund.indexType === 'sp500'
                              ? 'border-violet-400/30 bg-violet-400/10 text-violet-200'
                              : 'border-white/15 bg-white/5 text-slate-300'
                        }`}
                      >
                        {indexLabel(fund.indexType)}
                      </span>
                      <span className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                        {fund.shareClass}类
                      </span>
                    </div>

                    {/* Status & Daily Quota */}
                    <div className="space-y-1 md:col-span-3">
                      <div>{statusBadge(fund)}</div>
                      {fund.statusRemark && (
                        <div className="line-clamp-1 text-[11px] text-slate-500">
                          {fund.statusRemark}
                        </div>
                      )}
                    </div>

                    {/* Returns & Fee */}
                    <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums md:col-span-2 md:flex-col md:items-end md:gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className={pctColor(fund.dailyChange)}>
                          日 {formatPct(fund.dailyChange)}
                        </span>
                        <span className="text-slate-600">|</span>
                        <span className={pctColor(fund.return1y)}>
                          1年 {formatPct(fund.return1y)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        费率 {fund.feeRate || '--'} · 净值 {fund.nav?.toFixed(4) ?? '--'}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center justify-end gap-1 md:col-span-1">
                      <button
                        type="button"
                        onClick={() => setExpandedCode(isOpen ? null : fund.code)}
                        aria-label="展开详情"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                      >
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFund(fund)}
                        aria-label="删除基金"
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Expanded Telemetry Panel */}
                  {isOpen && (
                    <div className="border-t border-white/[0.06] bg-slate-950/60 px-5 py-4">
                      <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-5">
                        <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                          <div className="text-slate-500">官方申购状态备注</div>
                          <div className="mt-1 font-medium text-slate-200">
                            {fund.statusRemark || fund.rawStatus || '--'}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                          <div className="text-slate-500">起购金额 / 费率</div>
                          <div className="mt-1 font-mono text-slate-200">
                            起购 {fund.minSubscribe ? `¥${fund.minSubscribe}` : '--'} · 费率{' '}
                            {fund.feeRate || '--'}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                          <div className="text-slate-500">阶段收益率</div>
                          <div className="mt-1 flex flex-wrap gap-2 font-mono">
                            <span className={pctColor(fund.return1m)}>
                              近1月 {formatPct(fund.return1m)}
                            </span>
                            <span className={pctColor(fund.returnYtd)}>
                              今年 {formatPct(fund.returnYtd)}
                            </span>
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                          <div className="text-slate-500">基金规模 / 经理</div>
                          <div className="mt-1 font-mono text-slate-200">
                            {formatFundSize(fund.fundSize)} · {fund.manager || '--'}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                          <div className="text-slate-500">个人备注</div>
                          <div className="mt-1 text-slate-300">
                            {fund.note || '暂无备注'}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Limit Change Event Log (SQLite powered) */}
      <div className="hud-card rounded-2xl p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-cyan-400" />
            <h2 className="text-base font-bold text-white">限购异动时间线（SQLite 自动留痕）</h2>
          </div>
          <span className="font-mono text-[11px] text-slate-500">
            后台每 30 分钟自动巡检比对
          </span>
        </div>

        {(data?.events || []).length === 0 ? (
          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            当前暂无新的限购额度异动记录。每当后台定时巡检或手动刷新发现任意基金的「申购状态」或「单日限额」相对上次快照发生变化时，系统会自动在此记录放宽、收紧、恢复或暂停事件。
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {data!.events.map((ev) => {
              const badge = eventBadge(ev);
              return (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-slate-950/60 px-4 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className={`rounded-md border px-2 py-0.5 font-medium ${badge.cls}`}>
                      {badge.text}
                    </span>
                    <span className="font-mono text-cyan-300">{ev.code}</span>
                    <span className="font-medium text-slate-200">{ev.fundName}</span>
                    <span className="font-mono text-slate-400">
                      {formatCurrencyCompact(ev.prevLimit)} → {formatCurrencyCompact(ev.newLimit)}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {new Date(ev.detectedAt).toLocaleString('zh-CN', { hour12: false })}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AddFundModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={() => load(false)}
        onNeedAuth={() => setAuthOpen(true)}
      />

      <AdminAuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onUnlocked={() => load(false)}
      />
    </div>
  );
}
