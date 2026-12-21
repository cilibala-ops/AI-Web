import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Search,
  Star,
} from 'lucide-react';
import {
  api,
  formatCurrencyCompact,
  formatFundSize,
  formatLimitByStatus,
  readSWRCache,
  writeSWRCache,
  type FundItem,
  type FundsDashboard,
  type LimitEvent,
} from '../lib/api';
import { Skeleton } from '../components/layout/MotionPrimitives';

type IndexFilter = 'all' | 'nasdaq100' | 'sp500' | 'other';
type StatusFilter = 'all' | 'purchasable' | 'open' | 'limited' | 'suspended';
type ShareFilter = 'STANDARD' | 'A' | 'C' | 'OTHER_CNY' | 'USD' | 'ALL_RAW';
type SortKey = 'limit_desc' | 'direct_desc' | 'track_asc' | 'return1y_desc' | 'fee_asc';

const minLimitPresets = [
  { label: '额度不限', value: 0 },
  { label: '≥ ¥5', value: 5 },
  { label: '≥ ¥10', value: 10 },
  { label: '≥ ¥50', value: 50 },
  { label: '≥ ¥100', value: 100 },
  { label: '≥ ¥500', value: 500 },
  { label: '≥ ¥1,000', value: 1000 },
];

const COMPANY_DIRECT_URLS: Record<string, string> = {
  大成基金: 'https://www.dcfund.com.cn/',
  广发基金: 'https://www.gffunds.com.cn/',
  建信基金: 'https://www.ccbfund.cn/',
  南方基金: 'https://www.nffund.com/',
  宝盈基金: 'https://www.byfunds.com/',
  万家基金: 'https://www.wjasset.com/',
  华泰柏瑞基金: 'https://www.huatai-pb.com/',
  国泰基金: 'https://www.gtfund.com/',
  博时基金: 'https://www.bosera.com/',
  天弘基金: 'https://www.thfund.com.cn/',
  易方达基金: 'https://www.efunds.com.cn/',
  华安基金: 'https://www.huaan.com.cn/',
  华夏基金: 'https://www.chinaamc.com/',
  嘉实基金: 'https://www.jsfund.cn/',
  摩根基金: 'https://www.cifm.com/',
  汇添富基金: 'https://www.99fund.com/',
  招商基金: 'https://www.cmfchina.com/',
  景顺长城基金: 'https://www.igwfmc.com/',
  华宝基金: 'https://www.fsfund.com/',
  富国基金: 'https://www.fullgoal.com.cn/',
  工银瑞信基金: 'https://www.icbccs.com.cn/',
  鹏华基金: 'https://www.phfund.com.cn/',
};

function getCompanyDirectUrl(company: string): string | null {
  if (!company) return null;
  if (COMPANY_DIRECT_URLS[company]) return COMPANY_DIRECT_URLS[company];
  for (const [k, url] of Object.entries(COMPANY_DIRECT_URLS)) {
    const short = k.replace('基金', '');
    if (company.includes(short)) return url;
  }
  return null;
}

function isStandardDisplayFund(f: FundItem): boolean {
  if (f.shareClass === 'USD') return false;
  if ((f.rawStatus || '').includes('封闭')) return false;
  if (f.status === 'suspended' || f.status === 'open') return true;
  const hasAgency = f.effectiveDailyLimit !== null && f.effectiveDailyLimit !== undefined && f.effectiveDailyLimit > 0;
  const hasDirect = f.directDailyLimit !== null && f.directDailyLimit !== undefined && f.directDailyLimit > 0;
  return hasAgency || hasDirect;
}

function indexLabel(t: string) {
  if (t === 'nasdaq100') return '纳斯达克 100';
  if (t === 'sp500') return '标普 500';
  return '其他';
}

function statusPill(status: string) {
  if (status === 'open') {
    return (
      <span className="inline-flex items-center gap-1.5 border border-ok-border bg-bg px-2.5 py-0.5 font-mono text-[11px] font-medium text-status-open">
        <span className="h-1.5 w-1.5 rounded-full bg-status-open" />
        开放申购
      </span>
    );
  }
  if (status === 'limited') {
    return (
      <span className="inline-flex items-center gap-1.5 border border-status-limited/35 bg-bg px-2.5 py-0.5 font-mono text-[11px] font-medium text-status-limited">
        <span className="h-1.5 w-1.5 rounded-full bg-status-limited" />
        限大额申购
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 border border-line bg-bg px-2.5 py-0.5 font-mono text-[11px] text-ink-dim">
      <span className="h-1.5 w-1.5 rounded-full bg-status-suspended opacity-80" />
      暂停申购
    </span>
  );
}

function statusPlainLabel(status: string) {
  if (status === 'open') return '开放申购';
  if (status === 'limited') return '限大额申购';
  return '暂停申购';
}

function formatDailyAmount(limit: number | null | undefined): string {
  if (limit === null || limit === undefined || limit <= 0) return '—';
  if (limit >= 1e9) return '不限额';
  if (limit >= 10000) {
    const wan = limit / 10000;
    return `${Number.isInteger(wan) ? wan : wan.toFixed(1)} 万元/日`;
  }
  return `${limit.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 元/日`;
}

function formatAgencyLimitCell(status: string, limit: number | null | undefined) {
  if (status === 'suspended') return '—';
  if (status === 'open') return '不限额';
  return formatDailyAmount(limit);
}

function formatDirectLimitCell(status: string, limit: number | null | undefined) {
  if (status === 'suspended') return '—';
  if (status === 'open' && (limit === null || limit === undefined)) return '不限额';
  return formatDailyAmount(limit);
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

function formatFeeCell(rate: string): string {
  if (!rate) return '--';
  const n = parseFloat(rate.replace('%', ''));
  if (Number.isFinite(n) && n === 0) return '免';
  return rate;
}

function agencyNumericRank(f: FundItem): number {
  if (f.status === 'open') return Number.POSITIVE_INFINITY;
  if (f.status === 'limited') return f.effectiveDailyLimit ?? 0;
  return -1;
}

function directNumericRank(f: FundItem): number {
  if (f.status === 'open') return Number.POSITIVE_INFINITY;
  if (f.status === 'limited') return f.directDailyLimit ?? 0;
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

function formatDateOnly(iso: string | undefined) {
  if (!iso) return '--';
  return iso.slice(0, 10);
}

export function FundsPage() {
  const [data, setData] = useState<FundsDashboard | null>(() =>
    readSWRCache<FundsDashboard>('funds', 1000 * 60 * 15)
  );
  const [loading, setLoading] = useState(
    () => !readSWRCache<FundsDashboard>('funds', 1000 * 60 * 15)
  );
  const [error, setError] = useState('');

  const [indexFilter, setIndexFilter] = useState<IndexFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [shareFilter, setShareFilter] = useState<ShareFilter>('STANDARD');
  const [minLimit, setMinLimit] = useState<number>(0);
  const [starredOnly, setStarredOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('limit_desc');

  const [expandedCode, setExpandedCode] = useState<string | null>(null);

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

  useEffect(() => {
    load();
  }, [load]);

  const shareScoped = useMemo(() => {
    const list = data?.funds || [];
    const q = query.trim().toLowerCase();
    return list.filter((f) => {
      if (shareFilter === 'STANDARD' && !isStandardDisplayFund(f)) return false;
      if (shareFilter === 'A' && (!isStandardDisplayFund(f) || f.shareClass !== 'A')) return false;
      if (shareFilter === 'C' && (!isStandardDisplayFund(f) || f.shareClass !== 'C')) return false;
      if (
        shareFilter === 'OTHER_CNY' &&
        (!isStandardDisplayFund(f) || f.shareClass === 'A' || f.shareClass === 'C')
      ) {
        return false;
      }
      if (shareFilter === 'USD' && f.shareClass !== 'USD') return false;
      if (starredOnly && !f.starred) return false;
      if (q) {
        const hay = `${f.code} ${f.name} ${f.company} ${f.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, shareFilter, starredOnly, query]);

  const counts = useMemo(() => {
    const idx = { all: shareScoped.length, nasdaq100: 0, sp500: 0, other: 0 };
    for (const f of shareScoped) {
      if (f.indexType === 'nasdaq100') idx.nasdaq100++;
      else if (f.indexType === 'sp500') idx.sp500++;
      else idx.other++;
    }
    const indexScoped =
      indexFilter === 'all'
        ? shareScoped
        : shareScoped.filter((f) => f.indexType === indexFilter);

    const st = { all: indexScoped.length, purchasable: 0, open: 0, limited: 0, suspended: 0 };
    for (const f of indexScoped) {
      if (f.status === 'open') {
        st.open++;
        st.purchasable++;
      } else if (f.status === 'limited') {
        st.limited++;
        st.purchasable++;
      } else {
        st.suspended++;
      }
    }
    return { idx, st };
  }, [shareScoped, indexFilter]);

  const filtered = useMemo(() => {
    return shareScoped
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
        if (minLimit > 0) {
          if (f.status === 'suspended') return false;
          const maxAvail = Math.max(f.effectiveDailyLimit ?? 0, f.directDailyLimit ?? 0);
          if (f.status === 'limited' && maxAvail < minLimit) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        switch (sortKey) {
          case 'direct_desc': {
            const diff = directNumericRank(b) - directNumericRank(a);
            if (diff !== 0) return diff;
            return agencyNumericRank(b) - agencyNumericRank(a);
          }
          case 'track_asc':
            return (a.trackingError ?? 9999) - (b.trackingError ?? 9999);
          case 'return1y_desc':
            return (b.return1y ?? -9999) - (a.return1y ?? -9999);
          case 'fee_asc':
            return parseFeeRate(a.feeRate) - parseFeeRate(b.feeRate);
          default: {
            const diff = agencyNumericRank(b) - agencyNumericRank(a);
            if (diff !== 0) return diff;
            const dDiff = directNumericRank(b) - directNumericRank(a);
            if (dDiff !== 0) return dDiff;
            if (a.starred !== b.starred) return a.starred ? -1 : 1;
            return a.code.localeCompare(b.code);
          }
        }
      });
  }, [shareScoped, indexFilter, statusFilter, minLimit, sortKey]);

  const filteredQuotaSum = useMemo(() => {
    let agencySum = 0;
    let directSum = 0;
    let hasUnlimited = false;
    let purchasable = 0;
    for (const f of filtered) {
      if (f.status === 'open') {
        hasUnlimited = true;
        purchasable++;
      } else if (f.status === 'limited') {
        purchasable++;
        if (f.shareClass !== 'USD') {
          const ag = f.effectiveDailyLimit && f.effectiveDailyLimit > 0 ? f.effectiveDailyLimit : 0;
          const dr =
            f.directDailyLimit && f.directDailyLimit > 0 && f.directDailyLimit < 1e9
              ? f.directDailyLimit
              : 0;
          agencySum += ag;
          directSum += Math.max(ag, dr);
        }
      }
    }
    return { agencySum, directSum, hasUnlimited, purchasable };
  }, [filtered]);

  const summary = data?.summary;

  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      {/* Page Header (strictly read-only for all visitors) */}
      <div className="flex flex-col justify-between gap-4 border-b border-line px-6 py-10 sm:flex-row sm:items-end sm:px-10">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-dim">
            QDII MONITOR · NASDAQ-100 / S&amp;P 500
          </div>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
            场外美股基金限购监控
          </h1>
          <p className="mt-2 text-xs text-ink-muted">
            每日自动扫描全市场跟踪纳斯达克 100 与标普 500 的场外人民币 QDII 基金，同步代销与基金公司直销单日限额、费率及年化跟踪误差。
          </p>
        </div>

        <div className="font-mono text-[11px] text-ink-dim">
          最近扫描：
          {summary?.lastUpdated
            ? new Date(summary.lastUpdated).toLocaleString('zh-CN', { hour12: false })
            : '--'}
        </div>
      </div>

      {/* Seamless 4-Column Hairline KPI Bar (aligned 100% with standard CNY scope) */}
      <div className="grid divide-y divide-line border-b border-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-6 sm:px-8">
          <div className="font-mono text-[11px] text-ink-dim">跟踪基金总数（人民币）</div>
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
              开放 {summary?.openCount ?? 0} / 限大额 {summary?.limitedCount ?? 0}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-ink-dim">
            纳指可买 {summary?.nasdaqPurchasable ?? '-'} · 标普可买{' '}
            {summary?.sp500Purchasable ?? '-'}
          </div>
        </div>

        <div className="p-6 sm:px-8">
          <div className="font-mono text-[11px] text-ink-dim">今日理论可买总额</div>
          <div className="mt-2 flex items-baseline gap-2 font-mono text-3xl font-semibold tabular-nums text-ink">
            <span>
              {summary
                ? `${formatCurrencyCompact(summary.totalDailyQuota)}${summary.hasUnlimited ? '+' : ''}`
                : '--'}
            </span>
            {summary && summary.totalDirectQuota > summary.totalDailyQuota && (
              <span className="text-xs font-normal text-ink-dim">
                含直销 {formatCurrencyCompact(summary.totalDirectQuota)}
              </span>
            )}
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-ink-dim">
            当前筛选：代销 {formatCurrencyCompact(filteredQuotaSum.agencySum)}
            {filteredQuotaSum.directSum > filteredQuotaSum.agencySum
              ? ` · 含直销 ${formatCurrencyCompact(filteredQuotaSum.directSum)}`
              : ''}
            （{filteredQuotaSum.purchasable} 只）
          </div>
        </div>

        <div className="p-6 sm:px-8">
          <div className="font-mono text-[11px] text-ink-dim">暂停申购</div>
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

      {/* Institutional Filter Toolbar with Live Counts */}
      <div className="space-y-3 border-b border-line bg-surface px-6 py-4 sm:px-10">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[11px] text-ink-dim">跟踪标的:</span>
            {(
              [
                ['all', '全部', counts.idx.all],
                ['nasdaq100', '纳斯达克 100', counts.idx.nasdaq100],
                ['sp500', '标普 500', counts.idx.sp500],
                ...(counts.idx.other > 0 ? ([['other', '其他', counts.idx.other]] as const) : []),
              ] as const
            ).map(([val, label, cnt]) => (
              <button
                key={val}
                type="button"
                onClick={() => setIndexFilter(val)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs transition-colors ${
                  indexFilter === val
                    ? 'bg-accent font-semibold text-accent-ink'
                    : 'border border-line text-ink-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                <span>{label}</span>
                <span className="font-mono text-[10px] opacity-75">{cnt}</span>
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
              仅关注
            </button>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索代码、名称或基金公司..."
              className="w-full border border-line bg-bg py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 font-mono text-[11px] text-ink-dim">状态:</span>
            {(
              [
                ['all', '全部', counts.st.all],
                ['purchasable', '仅看可买', counts.st.purchasable],
                ['open', '开放申购', counts.st.open],
                ['limited', '限大额申购', counts.st.limited],
                ['suspended', '暂停申购', counts.st.suspended],
              ] as const
            ).map(([val, label, cnt]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs transition-colors ${
                  statusFilter === val
                    ? 'bg-accent font-semibold text-accent-ink'
                    : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
                }`}
              >
                <span>{label}</span>
                <span className="font-mono text-[10px] opacity-75">{cnt}</span>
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
              <option value="STANDARD">人民币（标准口径）</option>
              <option value="A">A 类</option>
              <option value="C">C 类</option>
              <option value="OTHER_CNY">其他人民币 (D/E/F/I/T)</option>
              <option value="USD">美元份额</option>
              <option value="ALL_RAW">全市场原始池（含美元）</option>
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
              <option value="limit_desc">代销限额：高 → 低</option>
              <option value="direct_desc">直销限额：高 → 低</option>
              <option value="track_asc">年化跟踪误差：低 → 高</option>
              <option value="return1y_desc">近 1 年收益：高 → 低</option>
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
        <div className="hidden items-center gap-3 border-b border-line bg-surface-2 px-6 py-2.5 font-mono text-[10px] uppercase tracking-wider text-ink-dim sm:px-10 lg:grid lg:grid-cols-[76px_minmax(0,1.7fr)_136px_118px_112px_112px_84px_76px]">
          <div>代码</div>
          <div>基金简称</div>
          <div>跟踪标的</div>
          <div>申购状态</div>
          <div className="text-right">日累计限额(代销)</div>
          <div className="text-right">日累计限额(直销)</div>
          <div className="text-right">年化跟踪误差</div>
          <div className="text-right">手续费</div>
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
                  <Skeleton className="h-5 w-16" />
                </div>
                <div className="col-span-4 space-y-1.5 md:col-span-2">
                  <Skeleton className="h-5 w-24" />
                </div>
                <div className="hidden md:col-span-4 md:flex md:justify-end">
                  <Skeleton className="h-4 w-36" />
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
              const directUrl = getCompanyDirectUrl(fund.company);
              const holdingsUrl = `https://fundf10.eastmoney.com/ccmx_${fund.code}.html`;
              const historyList = fund.history || [];

              return (
                <div
                  key={fund.code}
                  style={{ animationDelay: `${Math.min(idx, 10) * 20}ms` }}
                  className="animate-fade-up"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedCode(isOpen ? null : fund.code)}
                    aria-expanded={isOpen}
                    className={`grid w-full grid-cols-1 items-center gap-2.5 px-6 py-3.5 text-left transition-colors hover:bg-surface-hover sm:px-10 lg:grid-cols-[76px_minmax(0,1.7fr)_136px_118px_112px_112px_84px_76px] lg:gap-3 ${
                      isOpen ? 'bg-surface-hover/60' : ''
                    }`}
                  >
                    {/* Code */}
                    <div className="hidden font-mono text-xs tabular-nums text-ink-dim lg:block">
                      {fund.code}
                    </div>

                    {/* Name (with code inline on mobile) */}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-medium text-ink">
                        <span className="shrink-0 font-mono text-xs text-ink-dim lg:hidden">
                          {fund.code}
                        </span>
                        <span className="truncate">{fund.name}</span>
                        {fund.starred && (
                          <Star className="h-3 w-3 shrink-0 fill-accent text-accent" />
                        )}
                      </div>
                      {fund.statusRemark &&
                        fund.status === 'suspended' &&
                        fund.statusRemark.includes('定投') && (
                          <div className="mt-0.5 font-mono text-[10px] text-ink-dim">
                            {fund.statusRemark}
                          </div>
                        )}
                    </div>

                    {/* Index + Share Class */}
                    <div className="flex items-center gap-1.5">
                      <span className="border border-line px-2 py-0.5 font-mono text-[11px] text-ink-2">
                        {indexLabel(fund.indexType)}
                      </span>
                      <span className="border border-line-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-dim">
                        {fund.shareClass}
                      </span>
                    </div>

                    {/* Purchase Status Pill */}
                    <div>{statusPill(fund.status)}</div>

                    {/* Agency Daily Limit */}
                    <div className="flex items-center justify-between font-mono text-xs tabular-nums lg:block lg:text-right">
                      <span className="text-[11px] text-ink-dim lg:hidden">
                        代销 {formatAgencyLimitCell(fund.status, fund.effectiveDailyLimit)} · 直销{' '}
                        {formatDirectLimitCell(fund.status, fund.directDailyLimit)}
                      </span>
                      <span className="hidden font-medium text-ink lg:inline">
                        {formatAgencyLimitCell(fund.status, fund.effectiveDailyLimit)}
                      </span>
                    </div>

                    {/* Direct Daily Limit */}
                    <div className="hidden font-mono text-xs font-medium tabular-nums text-ink lg:block lg:text-right">
                      {formatDirectLimitCell(fund.status, fund.directDailyLimit)}
                    </div>

                    {/* Annualized Tracking Error */}
                    <div className="hidden font-mono text-xs tabular-nums text-ink-body lg:block lg:text-right">
                      {fund.trackingError !== null && fund.trackingError !== undefined
                        ? `${fund.trackingError.toFixed(2)}%`
                        : '--'}
                    </div>

                    {/* Subscribe Fee + Expand Chevron */}
                    <div className="flex items-center justify-between gap-1.5 font-mono text-xs tabular-nums text-ink-body lg:justify-end">
                      <span className="text-[11px] text-ink-dim lg:hidden">
                        误差{' '}
                        {fund.trackingError !== null && fund.trackingError !== undefined
                          ? `${fund.trackingError.toFixed(2)}%`
                          : '--'}{' '}
                        · 手续费 {formatFeeCell(fund.feeRate)}
                      </span>
                      <span className="hidden lg:inline">{formatFeeCell(fund.feeRate)}</span>
                      {isOpen ? (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0 text-ink-dim" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-dim" />
                      )}
                    </div>
                  </button>

                  {/* Expanded Detail Drawer: OVERVIEW + HISTORY */}
                  {isOpen && (
                    <div className="border-t border-line-subtle bg-surface px-6 py-6 sm:px-10">
                      {/* SECTION 1: OVERVIEW · 基金概况 */}
                      <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-dim">
                        OVERVIEW · 基金概况
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-3">
                        {/* Row 1: 1M / 6M / 1Y */}
                        <div>
                          <div className="text-[11px] text-ink-dim">近1月收益率</div>
                          <div
                            className={`mt-1 font-mono text-sm font-semibold tabular-nums ${pctColor(
                              fund.return1m
                            )}`}
                          >
                            {formatPct(fund.return1m)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-ink-dim">近6月收益率</div>
                          <div
                            className={`mt-1 font-mono text-sm font-semibold tabular-nums ${pctColor(
                              fund.return6m
                            )}`}
                          >
                            {formatPct(fund.return6m)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-ink-dim">近1年收益率</div>
                          <div
                            className={`mt-1 font-mono text-sm font-semibold tabular-nums ${pctColor(
                              fund.return1y
                            )}`}
                          >
                            {formatPct(fund.return1y)}
                          </div>
                        </div>

                        {/* Row 2: 3Y / Since Inception / Inception Date */}
                        <div>
                          <div className="text-[11px] text-ink-dim">近3年收益率</div>
                          <div
                            className={`mt-1 font-mono text-sm font-semibold tabular-nums ${pctColor(
                              fund.return3y
                            )}`}
                          >
                            {formatPct(fund.return3y)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-ink-dim">成立以来收益率</div>
                          <div
                            className={`mt-1 font-mono text-sm font-semibold tabular-nums ${pctColor(
                              fund.returnSince
                            )}`}
                          >
                            {formatPct(fund.returnSince)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-ink-dim">成立日</div>
                          <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-ink">
                            {fund.inceptionDate || '--'}
                          </div>
                        </div>

                        {/* Row 3: Fund Size / Management Fee / Custody Fee */}
                        <div>
                          <div className="text-[11px] text-ink-dim">基金规模</div>
                          <div className="mt-1 flex flex-wrap items-baseline gap-2 font-mono text-sm font-semibold tabular-nums text-ink">
                            <span>{formatFundSize(fund.fundSize)}</span>
                            {fund.fundSizeDate && (
                              <span className="text-[10px] font-normal text-ink-dim">
                                截至 {fund.fundSizeDate}
                              </span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-ink-dim">管理费率 / 年</div>
                          <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-ink">
                            {fund.managementFee || '--'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-ink-dim">托管费率 / 年</div>
                          <div className="mt-1 flex flex-wrap items-baseline gap-2 font-mono text-sm font-semibold tabular-nums text-ink">
                            <span>{fund.custodyFee || '--'}</span>
                            {fund.salesServiceFee && parseFeeRate(fund.salesServiceFee) > 0 && (
                              <span className="text-[10px] font-normal text-ink-dim">
                                销售服务费 {fund.salesServiceFee}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Row 4: Channels & Holdings */}
                        <div>
                          <div className="text-[11px] text-ink-dim">代销渠道</div>
                          <div className="mt-1 text-xs text-ink-2">
                            天天基金、支付宝等第三方平台
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-ink-dim">直销渠道</div>
                          <div className="mt-1 text-xs text-ink-2">
                            {directUrl ? (
                              <a
                                href={directUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:text-accent hover:decoration-accent"
                              >
                                {fund.company || '基金公司'}官网/APP
                                <ArrowUpRight className="h-3 w-3" />
                              </a>
                            ) : (
                              <span>{fund.company ? `${fund.company}官网/APP` : '--'}</span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-ink-dim">持仓明细</div>
                          <div className="mt-1 text-xs">
                            <a
                              href={holdingsUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:text-accent hover:decoration-accent"
                            >
                              基金持仓分布
                              <ArrowUpRight className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                      </div>

                      {/* Supplemental metadata strip */}
                      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line-subtle pt-3 font-mono text-[11px] text-ink-dim">
                        <span>最新净值 {fund.nav?.toFixed(4) ?? '--'}</span>
                        {fund.navDate && <span>净值日期 {fund.navDate}</span>}
                        {fund.minSubscribe && <span>起购 ¥{fund.minSubscribe}</span>}
                        {fund.manager && <span>基金经理 {fund.manager}</span>}
                        {fund.statusRemark && <span>说明：{fund.statusRemark}</span>}
                      </div>

                      {/* SECTION 2: HISTORY · 变化节点 */}
                      <div className="mt-6 border-t border-line-subtle pt-5">
                        <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-dim">
                          HISTORY · 变化节点
                        </div>

                        <div className="mt-3 overflow-x-auto">
                          <table className="w-full min-w-[520px] text-left text-xs">
                            <thead>
                              <tr className="border-b border-line-subtle font-mono text-[10px] text-ink-dim">
                                <th className="py-2 pr-4 font-normal">日期</th>
                                <th className="py-2 pr-4 font-normal">申购状态</th>
                                <th className="py-2 pr-4 font-normal">代销额度</th>
                                <th className="py-2 pr-4 font-normal">直销额度</th>
                                <th className="py-2 font-normal">节点说明</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line-subtle/60">
                              {/* Current state node */}
                              <tr>
                                <td className="py-2.5 pr-4 font-mono tabular-nums text-ink">
                                  <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" />
                                  {formatDateOnly(fund.fetchedAt)}
                                </td>
                                <td className="py-2.5 pr-4 font-medium text-ink">
                                  {statusPlainLabel(fund.status)}
                                </td>
                                <td className="py-2.5 pr-4 font-mono tabular-nums text-ink">
                                  {formatAgencyLimitCell(fund.status, fund.effectiveDailyLimit)}
                                </td>
                                <td className="py-2.5 pr-4 font-mono tabular-nums text-ink">
                                  {formatDirectLimitCell(fund.status, fund.directDailyLimit)}
                                </td>
                                <td className="py-2.5">
                                  <span className="border border-line-strong px-2 py-0.5 font-mono text-[10px] text-ink-2">
                                    当前
                                  </span>
                                </td>
                              </tr>

                              {/* Historical change nodes from SQLite */}
                              {historyList.map((ev) => {
                                const badge = eventLabel(ev);
                                return (
                                  <tr key={ev.id} className="text-ink-muted">
                                    <td className="py-2 pr-4 font-mono tabular-nums">
                                      <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-line-strong align-middle" />
                                      {formatDateOnly(ev.detectedAt)}
                                    </td>
                                    <td className="py-2 pr-4">
                                      {statusPlainLabel(ev.newStatus)}
                                    </td>
                                    <td className="py-2 pr-4 font-mono tabular-nums">
                                      {formatAgencyLimitCell(ev.newStatus, ev.newLimit)}
                                    </td>
                                    <td className="py-2 pr-4 font-mono tabular-nums">—</td>
                                    <td className="py-2">
                                      <span
                                        className={`mr-2 border px-1.5 py-0.5 font-mono text-[10px] ${badge.cls}`}
                                      >
                                        {badge.text}
                                      </span>
                                      <span className="font-mono text-[11px] text-ink-dim">
                                        {formatLimitByStatus(ev.prevStatus, ev.prevLimit)} →{' '}
                                        {formatLimitByStatus(ev.newStatus, ev.newLimit)}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {historyList.length === 0 && (
                          <div className="mt-2 font-mono text-[11px] text-ink-faint">
                            后台巡检持续追踪中，后续发生限额或申购状态变更时将自动记录历史变化节点。
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Global Limit Change Event Log & Attribution */}
      <div className="px-6 py-8 sm:px-10">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
          <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-muted">
            LIMIT CHANGE LOG / 全市场限购异动记录
          </h2>
          <span className="font-mono text-[11px] text-ink-faint">
            数据来源：东方财富 · 直销额度参考{' '}
            <a
              href="https://anxinletech.com/instrument-qdii.html"
              target="_blank"
              rel="noreferrer"
              className="underline decoration-line-strong underline-offset-2 hover:text-ink"
            >
              QDII额度日报
            </a>
          </span>
        </div>

        {(data?.events || []).length === 0 ? (
          <div className="border border-line-subtle bg-surface px-5 py-4 text-xs text-ink-dim">
            暂无限购状态变更记录。后续后台定时巡检检测到单日限额放宽、收紧、恢复或暂停时，会自动记入此处。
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
    </div>
  );
}
