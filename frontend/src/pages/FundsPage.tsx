import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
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
  formatLimitByStatus,
  readSWRCache,
  writeSWRCache,
  type AuthMe,
  type FundItem,
  type FundsDashboard,
  type LimitEvent,
} from '../lib/api';
import { AddFundModal } from '../components/funds/AddFundModal';
import { AdminAuthModal } from '../components/layout/AdminAuthModal';
import { Skeleton } from '../components/layout/MotionPrimitives';

type IndexFilter = 'all' | 'nasdaq100' | 'sp500' | 'other';
type StatusFilter = 'all' | 'purchasable' | 'open' | 'limited' | 'suspended';
type ShareFilter = 'all' | 'CNY' | 'A' | 'C' | 'OTHER_CNY' | 'USD';
type SortKey = 'limit_desc' | 'return1y_desc' | 'daily_desc' | 'fee_asc';

const minLimitPresets = [
  { label: '额度不限', value: 0 },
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
  return '其他';
}

function statusCell(fund: FundItem) {
  if (fund.status === 'open') {
    return (
      <span className="inline-flex items-center gap-2 font-mono text-xs font-medium text-status-open">
        <span className="h-1.5 w-1.5 rounded-full bg-status-open" />
        开放不限额
      </span>
    );
  }
  if (fund.status === 'limited') {
    const limitLabel =
      fund.effectiveDailyLimit !== null && fund.effectiveDailyLimit !== undefined
        ? `${formatCurrencyCompact(fund.effectiveDailyLimit)} / 日`
        : '限额见直销/公告';
    return (
      <span className="inline-flex items-center gap-2 font-mono text-xs font-medium text-status-limited tabular-nums">
        <span className="h-1.5 w-1.5 rounded-full bg-status-limited" />
        限大额 · {limitLabel}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 font-mono text-xs text-ink-dim">
      <span className="h-1.5 w-1.5 rounded-full bg-status-suspended opacity-80" />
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
  if (val === null || val === undefined) return 'text-ink-dim';
  if (val > 0) return 'text-gain';
  if (val < 0) return 'text-loss';
  return 'text-ink-body';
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

function eventLabel(ev: LimitEvent) {
  switch (ev.changeType) {
    case 'relaxed':
      return { text: '额度放宽', cls: 'text-status-open border-ok-border' };
    case 'reopened':
      return { text: '恢复申购', cls: 'text-status-open border-ok-border' };
    case 'suspended':
      return { text: '暂停申购', cls: 'text-danger border-danger-border' };
    case 'tightened':
      return { text: '额度收紧', cls: 'text-status-limited border-status-limited/40' };
    default:
      return { text: '状态变更', cls: 'text-ink-2 border-line-strong' };
  }
}

export function FundsPage() {
  const [data, setData] = useState<FundsDashboard | null>(() =>
    readSWRCache<FundsDashboard>('funds', 1000 * 60 * 15)
  );
  const [loading, setLoading] = useState(() => !readSWRCache<FundsDashboard>('funds', 1000 * 60 * 15));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [canEdit, setCanEdit] = useState(
    () => Boolean(readSWRCache<AuthMe>('auth_me', 1000 * 60 * 60)?.authenticated)
  );

  const [indexFilter, setIndexFilter] = useState<IndexFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [shareFilter, setShareFilter] = useState<ShareFilter>('all');
  const [minLimit, setMinLimit] = useState<number>(0);
  const [starredOnly, setStarredOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('limit_desc');

  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api.getFunds();
      setData(res);
      writeSWRCache('funds', res);
    } catch (err) {
      setError((err as Error).message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleAdminRefresh = async () => {
    setError('');
    setRefreshing(true);
    try {
      const res = await api.refreshFunds();
      setData(res.dashboard);
      writeSWRCache('funds', res.dashboard);
    } catch (err) {
      const typed = err as Error & { needAuth?: boolean };
      if (typed.needAuth) setAuthOpen(true);
      else setError(typed.message || '同步失败');
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
    api
      .getAuthMe()
      .then((res) => setCanEdit(res.authenticated))
      .catch(() => setCanEdit(false));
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
        if (shareFilter === 'CNY' && f.shareClass === 'USD') return false;
        if (
          shareFilter === 'OTHER_CNY' &&
          (f.shareClass === 'A' || f.shareClass === 'C' || f.shareClass === 'USD')
        ) {
          return false;
        }
        if (
          shareFilter !== 'all' &&
          shareFilter !== 'CNY' &&
          shareFilter !== 'OTHER_CNY' &&
          f.shareClass !== shareFilter
        ) {
          return false;
        }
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
        if (f.shareClass !== 'USD' && f.effectiveDailyLimit && f.effectiveDailyLimit > 0) {
          sum += f.effectiveDailyLimit;
        }
      }
    }
    return { sum, hasUnlimited, purchasable };
  }, [filtered]);

  const toggleStar = async (fund: FundItem) => {
    try {
      await api.updateFund(fund.code, { starred: !fund.starred });
      await load();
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
      await load();
    } catch (err) {
      const typed = err as Error & { needAuth?: boolean };
      if (typed.needAuth) setAuthOpen(true);
      else setError(typed.message);
    }
  };

  const summary = data?.summary;

  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-6 border-b border-line px-6 py-10 sm:flex-row sm:items-end sm:px-10">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-dim">
            QDII MONITOR · NASDAQ-100 / S&P 500
          </div>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
            场外美股基金限购监控
          </h1>
          <p className="mt-2 text-xs text-ink-muted">
            每日自动扫描全市场跟踪纳斯达克 100 与标普 500 的全部场外 QDII 基金，实时同步申购状态与单日累计限额，暂停申购自动归零校验。
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAdminRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 border border-line-strong px-3.5 py-2 text-xs text-ink-2 transition-colors hover:border-accent hover:text-ink disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? '同步中...' : '手动同步'}
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              添加基金
            </button>
          </div>
        )}
      </div>

      {/* Seamless 4-Column Hairline KPI Bar */}
      <div className="grid divide-y divide-line border-b border-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-6 sm:px-8">
          <div className="font-mono text-[11px] text-ink-dim">监控基金总数</div>
          <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-ink">
            {summary?.totalFunds ?? '--'}
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-ink-dim">
            纳指 {summary?.nasdaqTotal ?? '-'} · 标普 {summary?.sp500Total ?? '-'}
          </div>
        </div>

        <div className="p-6 sm:px-8">
          <div className="font-mono text-[11px] text-ink-dim">今日可申购</div>
          <div className="mt-2 flex items-baseline gap-2 font-mono text-3xl font-semibold tabular-nums text-status-open">
            {summary?.purchasableCount ?? '--'}
            <span className="text-xs font-normal text-ink-dim">
              不限 {summary?.openCount ?? 0} / 限额 {summary?.limitedCount ?? 0}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-ink-dim">
            纳指可买 {summary?.nasdaqPurchasable ?? '-'} · 标普可买{' '}
            {summary?.sp500Purchasable ?? '-'}
          </div>
        </div>

        <div className="p-6 sm:px-8">
          <div className="font-mono text-[11px] text-ink-dim">今日理论可买总额</div>
          <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-ink">
            {summary
              ? `${formatCurrencyCompact(summary.totalDailyQuota)}${summary.hasUnlimited ? '+' : ''}`
              : '--'}
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-ink-dim">
            当前筛选：{formatCurrencyCompact(filteredQuotaSum.sum)}
            {filteredQuotaSum.hasUnlimited ? '+' : ''}（{filteredQuotaSum.purchasable} 只）
          </div>
        </div>

        <div className="p-6 sm:px-8">
          <div className="font-mono text-[11px] text-ink-dim">暂停申购 / 同步时间</div>
          <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-ink-muted">
            {summary?.suspendedCount ?? '--'}
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-ink-dim">
            更新于{' '}
            {summary?.lastUpdated
              ? new Date(summary.lastUpdated).toLocaleTimeString('zh-CN', { hour12: false })
              : '--'}
          </div>
        </div>
      </div>

      {/* Institutional Filter Toolbar */}
      <div className="space-y-3 border-b border-line bg-surface px-6 py-4 sm:px-10">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1">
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
                className={`px-3 py-1.5 text-xs transition-colors ${
                  indexFilter === val
                    ? 'bg-accent font-semibold text-accent-ink'
                    : 'border border-line text-ink-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setStarredOnly((v) => !v)}
              className={`ml-1 inline-flex items-center gap-1 px-3 py-1.5 text-xs transition-colors ${
                starredOnly
                  ? 'bg-accent font-semibold text-accent-ink'
                  : 'border border-line text-ink-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              <Star className={`h-3 w-3 ${starredOnly ? 'fill-current' : ''}`} />
              仅星标
            </button>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索代码、名称、公司或备注..."
              className="w-full border border-line bg-bg py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 font-mono text-[11px] text-ink-dim">状态:</span>
            {(
              [
                ['all', '全部'],
                ['purchasable', '仅看可买'],
                ['open', '不限额'],
                ['limited', '限大额'],
                ['suspended', '暂停'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`px-2.5 py-1 text-xs transition-colors ${
                  statusFilter === val
                    ? 'bg-accent font-semibold text-accent-ink'
                    : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[11px] text-ink-dim">份额:</span>
            <select
              value={shareFilter}
              onChange={(e) => setShareFilter(e.target.value as ShareFilter)}
              className="border border-line bg-bg px-2.5 py-1 text-xs text-ink-2 focus:border-accent focus:outline-none"
            >
              <option value="all">全部份额</option>
              <option value="CNY">仅人民币</option>
              <option value="A">A 类</option>
              <option value="C">C 类</option>
              <option value="OTHER_CNY">其他人民币 (D/E/F/I/T)</option>
              <option value="USD">美元</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[11px] text-ink-dim">门槛:</span>
            <select
              value={minLimit}
              onChange={(e) => setMinLimit(Number(e.target.value))}
              className="border border-line bg-bg px-2.5 py-1 text-xs text-ink-2 focus:border-accent focus:outline-none"
            >
              {minLimitPresets.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <span className="font-mono text-[11px] text-ink-dim">排序:</span>
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="border border-line bg-bg px-2.5 py-1 text-xs text-ink-2 focus:border-accent focus:outline-none"
            >
              <option value="limit_desc">单日限额：高 → 低</option>
              <option value="return1y_desc">近 1 年收益：高 → 低</option>
              <option value="daily_desc">日涨跌幅：高 → 低</option>
              <option value="fee_asc">申购费率：低 → 高</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="border-b border-danger-border bg-danger-bg px-6 py-3 text-xs text-danger sm:px-10">
          {error}
        </div>
      )}

      {/* High-Density Hairline Table */}
      <div className="border-b border-line">
        <div className="hidden grid-cols-12 gap-3 border-b border-line bg-surface-2 px-6 py-2.5 font-mono text-[10px] uppercase tracking-wider text-ink-dim sm:px-10 md:grid">
          <div className="col-span-4 pl-7">基金名称 / 代码</div>
          <div className="col-span-2">指数 / 份额</div>
          <div className="col-span-3">申购状态 / 单日限额</div>
          <div className="col-span-2 text-right">日涨跌 / 近1年 / 费率</div>
          <div className="col-span-1 text-right">操作</div>
        </div>

        {loading ? (
          <div className="divide-y divide-line-subtle">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="grid grid-cols-12 items-center gap-3 px-6 py-4 sm:px-10"
              >
                <div className="col-span-5 space-y-2 md:col-span-4">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-28" />
                </div>
                <div className="col-span-3 flex gap-1.5 md:col-span-2">
                  <Skeleton className="h-5 w-14" />
                  <Skeleton className="h-5 w-8" />
                </div>
                <div className="col-span-4 space-y-1.5 md:col-span-3">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <div className="hidden space-y-1.5 md:col-span-3 md:flex md:flex-col md:items-end">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center text-xs text-ink-dim">
            无匹配基金，请调整上方筛选条件。
          </div>
        ) : (
          <div className="divide-y divide-line-subtle">
            {filtered.map((fund, idx) => {
              const isOpen = expandedCode === fund.code;
              return (
                <div
                  key={fund.code}
                  style={{ animationDelay: `${Math.min(idx, 10) * 28}ms` }}
                  className="animate-fade-up transition-colors hover:bg-surface-hover"
                >
                  <div className="grid grid-cols-1 items-center gap-3 px-6 py-3.5 sm:px-10 md:grid-cols-12">
                    <div className="flex items-start gap-3 md:col-span-4">
                      <div className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => toggleStar(fund)}
                            title={fund.starred ? '取消星标' : '设为星标'}
                            className="text-ink-faint transition-all duration-200 hover:text-accent"
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${
                                fund.starred ? 'fill-accent text-accent' : ''
                              }`}
                            />
                          </button>
                        ) : (
                          <Star
                            className={`h-3.5 w-3.5 transition-opacity duration-200 ${
                              fund.starred
                                ? 'fill-ink-muted text-ink-muted opacity-100'
                                : 'opacity-0'
                            }`}
                            aria-hidden={!fund.starred}
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setExpandedCode(isOpen ? null : fund.code)}
                          className="text-left text-sm font-medium text-ink hover:underline"
                        >
                          {fund.name}
                        </button>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-dim">
                          <span className="text-ink-body">{fund.code}</span>
                          {fund.company && <span>{fund.company}</span>}
                          {fund.navDate && <span>{fund.navDate}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 md:col-span-2">
                      <span className="border border-line px-2 py-0.5 font-mono text-[11px] text-ink-2">
                        {indexLabel(fund.indexType)}
                      </span>
                      <span className="border border-line-subtle px-1.5 py-0.5 font-mono text-[11px] text-ink-dim">
                        {fund.shareClass}
                      </span>
                    </div>

                    <div className="space-y-0.5 md:col-span-3">
                      <div>{statusCell(fund)}</div>
                      {fund.statusRemark && (
                        <div className="line-clamp-1 text-[11px] text-ink-dim">
                          {fund.statusRemark}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums md:col-span-2 md:flex-col md:items-end md:gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className={pctColor(fund.dailyChange)}>
                          {formatPct(fund.dailyChange)}
                        </span>
                        <span className="text-line-strong">/</span>
                        <span className={pctColor(fund.return1y)}>
                          {formatPct(fund.return1y)}
                        </span>
                      </div>
                      <div className="text-[11px] text-ink-dim">
                        费率 {fund.feeRate || '--'} · 净值 {fund.nav?.toFixed(4) ?? '--'}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1 md:col-span-1">
                      <button
                        type="button"
                        onClick={() => setExpandedCode(isOpen ? null : fund.code)}
                        aria-label="展开详情"
                        className="p-1.5 text-ink-dim hover:text-ink"
                      >
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => removeFund(fund)}
                          aria-label="删除基金"
                          className="p-1.5 text-ink-faint hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isOpen && (
                    <div className="grid gap-4 border-t border-line-subtle bg-surface px-6 py-4 text-xs sm:grid-cols-2 sm:px-10 lg:grid-cols-5">
                      <div>
                        <div className="font-mono text-[10px] text-ink-dim">官方说明</div>
                        <div className="mt-1 text-ink-2">
                          {fund.statusRemark || fund.rawStatus || '--'}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] text-ink-dim">起购 / 费率</div>
                        <div className="mt-1 font-mono text-ink-2">
                          {fund.minSubscribe ? `¥${fund.minSubscribe}` : '--'} /{' '}
                          {fund.feeRate || '--'}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] text-ink-dim">阶段收益</div>
                        <div className="mt-1 flex gap-2 font-mono">
                          <span className={pctColor(fund.return1m)}>
                            1M {formatPct(fund.return1m)}
                          </span>
                          <span className={pctColor(fund.returnYtd)}>
                            YTD {formatPct(fund.returnYtd)}
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] text-ink-dim">规模 / 经理</div>
                        <div className="mt-1 font-mono text-ink-2">
                          {formatFundSize(fund.fundSize)} · {fund.manager || '--'}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] text-ink-dim">备注</div>
                        <div className="mt-1 text-ink-body">{fund.note || '—'}</div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Limit Change Event Log */}
      <div className="px-6 py-8 sm:px-10">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
          <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-muted">
            LIMIT CHANGE LOG / 限购异动记录
          </h2>
          <span className="font-mono text-[11px] text-ink-faint">
            SQLITE · FULL MARKET DAILY SCAN · SMART POLL
          </span>
        </div>

        {(data?.events || []).length === 0 ? (
          <div className="border border-line-subtle bg-surface px-5 py-4 text-xs text-ink-dim">
            暂无限购状态变更记录。后续后台巡检或手动刷新检测到单日限额放宽、收紧、恢复或暂停时，会自动记入此处。
          </div>
        ) : (
          <div className="divide-y divide-line-subtle border border-line">
            {data!.events.map((ev) => {
              const badge = eventLabel(ev);
              return (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-3 bg-surface px-4 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={`border px-2 py-0.5 font-mono text-[10px] ${badge.cls}`}>
                      {badge.text}
                    </span>
                    <span className="font-mono text-ink-muted">{ev.code}</span>
                    <span className="text-ink">{ev.fundName}</span>
                    <span className="font-mono text-ink-body">
                      {formatLimitByStatus(ev.prevStatus, ev.prevLimit)} →{' '}
                      {formatLimitByStatus(ev.newStatus, ev.newLimit)}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-ink-faint">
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
        onAdded={() => load()}
        onNeedAuth={() => setAuthOpen(true)}
      />

      <AdminAuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onUnlocked={() => load()}
      />
    </div>
  );
}
