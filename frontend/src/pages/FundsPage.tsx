import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Bell,
  Building2,
  ChevronDown,
  ChevronUp,
  PieChart,
  RotateCcw,
  Search,
  Star,
  Store,
  X,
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
import { SubscribeModal } from '../components/funds/SubscribeModal';
import { Skeleton } from '../components/layout/MotionPrimitives';
import { useTheme } from '../lib/theme';

type IndexFilter = 'all' | 'nasdaq100' | 'sp500' | 'other';
type StatusFilter = 'all' | 'purchasable' | FundItem['status'];
type ShareFilter = 'STANDARD' | 'A' | 'C' | 'OTHER_CNY' | 'USD' | 'ALL_RAW';
type SortKey = 'limit_desc' | 'direct_desc' | 'track_asc' | 'return1y_desc' | 'fee_asc';

const LOCAL_WATCHLIST_KEY = 'yellven_watched_funds_v1';

function readLocalWatchlist(): Set<string> {
  try {
    const raw = localStorage.getItem(LOCAL_WATCHLIST_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((c): c is string => typeof c === 'string' && c.length > 0));
  } catch {
    return new Set();
  }
}

function writeLocalWatchlist(codes: Set<string>): void {
  try {
    localStorage.setItem(LOCAL_WATCHLIST_KEY, JSON.stringify(Array.from(codes)));
  } catch {
    // ignore storage quota or privacy mode errors
  }
}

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
  if (f.status === 'pending' || f.status === 'suspended' || f.status === 'open') return true;
  const hasAgency =
    f.effectiveDailyLimit !== null &&
    f.effectiveDailyLimit !== undefined &&
    f.effectiveDailyLimit > 0;
  const hasDirect =
    f.directDailyLimit !== null &&
    f.directDailyLimit !== undefined &&
    f.directDailyLimit > 0;
  return hasAgency || hasDirect;
}

function indexLabel(t: string) {
  if (t === 'nasdaq100') return '纳斯达克 100';
  if (t === 'sp500') return '标普 500';
  return '其他';
}

function statusPill(status: string) {
  if (status === 'pending') return <span className="text-xs text-ink-muted">等待同步</span>;
  if (status === 'open') {
    return (
      <span className="pill-status-open inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs font-medium">
        <span className="h-1.5 w-1.5 rounded-full bg-status-open" />
        开放申购
      </span>
    );
  }
  if (status === 'limited') {
    return (
      <span className="pill-status-limited inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs font-medium">
        <span className="h-1.5 w-1.5 rounded-full bg-status-open" />
        限大额申购
      </span>
    );
  }
  return (
    <span className="pill-status-suspended inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs">
      <span className="h-1.5 w-1.5 rounded-full bg-status-suspended opacity-70" />
      暂停申购
    </span>
  );
}

function statusPlainLabel(status: string) {
  if (status === 'pending') return '等待同步';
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

function directAdvantageBadge(fund: FundItem): string | null {
  if (fund.status !== 'limited') return null;
  const dr = fund.directDailyLimit ?? 0;
  const ag = fund.effectiveDailyLimit ?? 0;
  if (dr <= 0 || dr >= 1e9) return null;
  if (ag <= 0) return '仅直销';
  if (dr > ag) {
    const ratio = dr / ag;
    if (ratio >= 2) {
      return `${Number.isInteger(ratio) ? ratio : ratio.toFixed(1)}×`;
    }
  }
  return null;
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

function isZeroFee(rate: string): boolean {
  if (!rate) return false;
  const n = parseFloat(rate.replace('%', ''));
  return Number.isFinite(n) && n === 0;
}

function formatFeeCell(rate: string): string {
  if (!rate) return '--';
  if (isZeroFee(rate)) return '免';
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
    case 'added':
      return { text: '新增跟踪', cls: 'pill-accent-soft' };
    case 'direct_relaxed':
      return { text: '直销放宽', cls: 'pill-status-open' };
    case 'direct_tightened':
      return { text: '直销收紧', cls: 'pill-status-warn' };
    case 'relaxed':
      return { text: '额度放宽', cls: 'pill-status-open' };
    case 'reopened':
      return { text: '恢复申购', cls: 'pill-status-open' };
    case 'suspended':
      return { text: '暂停申购', cls: 'text-danger border-danger-border bg-danger-bg' };
    case 'tightened':
      return { text: '额度收紧', cls: 'pill-status-warn' };
    default:
      return { text: '状态变更', cls: 'text-ink-2 border-line-strong bg-bg' };
  }
}

function isDirectEvent(ev: LimitEvent): boolean {
  return ev.limitChannel === 'direct' || ev.changeType === 'direct_relaxed' || ev.changeType === 'direct_tightened';
}

function formatDirectEventAmount(limit: number | null): string {
  if (limit === null) return '未披露';
  if (limit <= 0) return '暂停申购';
  return formatDailyAmount(limit);
}

function unknownInitialChannel(ev: LimitEvent): boolean {
  return ev.changeType === 'added' && !ev.limitChannel && ev.newStatus === 'limited' && ev.newLimit !== null;
}

function formatEventDetail(ev: LimitEvent): string {
  if (ev.changeType === 'added') {
    if (unknownInitialChannel(ev)) return `初始额度：${formatDailyAmount(ev.newLimit)}（渠道未记录）`;
    if (isDirectEvent(ev)) return `初始直销额度：${formatDirectEventAmount(ev.newLimit)}`;
    return `初始状态：${formatLimitByStatus(ev.newStatus, ev.newLimit)}`;
  }
  if (isDirectEvent(ev)) {
    return `直销 ${formatDirectEventAmount(ev.prevLimit)} → ${formatDirectEventAmount(ev.newLimit)}`;
  }
  return `${formatLimitByStatus(ev.prevStatus, ev.prevLimit)} → ${formatLimitByStatus(ev.newStatus, ev.newLimit)}`;
}

function formatDateOnly(iso: string | undefined) {
  if (!iso) return '--';
  return iso.slice(0, 10);
}

let fundsSessionCache: FundsDashboard | null = null;

function readInitialFunds(): FundsDashboard | null {
  return fundsSessionCache ?? readSWRCache<FundsDashboard>('funds', 1000 * 60 * 15);
}

export function FundsPage() {
  const { themeId } = useTheme();
  const wormhole = themeId === 'wormhole';
  const [data, setData] = useState<FundsDashboard | null>(readInitialFunds);
  const [loading, setLoading] = useState(() => !readInitialFunds());
  const [error, setError] = useState('');

  const [indexFilter, setIndexFilter] = useState<IndexFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [shareFilter, setShareFilter] = useState<ShareFilter>('STANDARD');
  const [minLimit, setMinLimit] = useState<number>(0);
  const [starredOnly, setStarredOnly] = useState(false);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [watchedCodes, setWatchedCodes] = useState<Set<string>>(() => readLocalWatchlist());
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('limit_desc');

  const [expandedCode, setExpandedCode] = useState<string | null>(null);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_WATCHLIST_KEY) {
        setWatchedCodes(readLocalWatchlist());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const toggleWatch = useCallback((code: string) => {
    setWatchedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) {
        next.delete(code);
      } else {
        next.add(code);
      }
      writeLocalWatchlist(next);
      return next;
    });
  }, []);

  const load = useCallback(async () => {
    setError('');
    const silent = Boolean(readInitialFunds());
    try {
      const res = await api.getFunds({ silent });
      fundsSessionCache = res;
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

  const hasCustomFilter =
    indexFilter !== 'all' ||
    statusFilter !== 'all' ||
    shareFilter !== 'STANDARD' ||
    minLimit > 0 ||
    starredOnly ||
    query.trim() !== '';

  const resetFilters = () => {
    setIndexFilter('all');
    setStatusFilter('all');
    setShareFilter('STANDARD');
    setMinLimit(0);
    setStarredOnly(false);
    setQuery('');
    setSortKey('limit_desc');
  };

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
      if (starredOnly && !watchedCodes.has(f.code)) return false;
      if (q) {
        const hay = `${f.code} ${f.name} ${f.company}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, shareFilter, starredOnly, watchedCodes, query]);

  const watchedInCurrentShareCount = useMemo(() => {
    const list = data?.funds || [];
    let count = 0;
    for (const f of list) {
      if (!watchedCodes.has(f.code)) continue;
      if (shareFilter === 'STANDARD' && !isStandardDisplayFund(f)) continue;
      if (shareFilter === 'A' && (!isStandardDisplayFund(f) || f.shareClass !== 'A')) continue;
      if (shareFilter === 'C' && (!isStandardDisplayFund(f) || f.shareClass !== 'C')) continue;
      if (
        shareFilter === 'OTHER_CNY' &&
        (!isStandardDisplayFund(f) || f.shareClass === 'A' || f.shareClass === 'C')
      ) {
        continue;
      }
      if (shareFilter === 'USD' && f.shareClass !== 'USD') continue;
      count++;
    }
    return count;
  }, [data, shareFilter, watchedCodes]);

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

    const st = { all: indexScoped.length, purchasable: 0, open: 0, limited: 0, suspended: 0, pending: 0 };
    for (const f of indexScoped) {
      if (f.status === 'open') {
        st.open++;
        st.purchasable++;
      } else if (f.status === 'limited') {
        st.limited++;
        st.purchasable++;
      } else if (f.status === 'pending') {
        st.pending++;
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
        if (statusFilter === 'purchasable' && (f.status === 'pending' || f.status === 'suspended')) return false;
        if (
          statusFilter !== 'all' &&
          statusFilter !== 'purchasable' &&
          f.status !== statusFilter
        ) {
          return false;
        }
        if (minLimit > 0) {
          if (f.status === 'pending' || f.status === 'suspended') return false;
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
          const ag =
            f.effectiveDailyLimit && f.effectiveDailyLimit > 0 ? f.effectiveDailyLimit : 0;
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
  const totalFunds = summary?.totalFunds || 0;
  const purchasablePct = totalFunds > 0 ? Math.round(((summary?.purchasableCount || 0) / totalFunds) * 100) : 0;
  const suspendedPct = totalFunds > 0 ? Math.round(((summary?.suspendedCount ?? 0) / totalFunds) * 100) : 0;
  const nasdaqPct = totalFunds > 0 ? Math.round(((summary?.nasdaqTotal || 0) / totalFunds) * 100) : 0;

  const sortHeaderBtn = (key: SortKey, label: string, dir: 'desc' | 'asc') => {
    const active = sortKey === key;
    return (
      <button
        type="button"
        onClick={() => setSortKey(key)}
        className={`inline-flex items-center justify-end gap-1 transition-colors hover:text-ink ${
          active ? 'font-semibold text-ink' : 'text-ink-dim'
        }`}
      >
        <span>{label}</span>
        {active ? (
          dir === 'desc' ? (
            <ArrowDown className="h-3 w-3 text-accent" />
          ) : (
            <ArrowUp className="h-3 w-3 text-accent" />
          )
        ) : (
          <ArrowUpDown className="h-2.5 w-2.5 opacity-45" />
        )}
      </button>
    );
  };

  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      {subscribeOpen && <SubscribeModal watchedCodes={watchedCodes} onClose={() => setSubscribeOpen(false)} />}
      {/* Editorial Hero Header */}
      <div className="relative overflow-hidden border-b border-line px-6 py-10 sm:px-10 sm:py-12">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-[0.06] blur-3xl"
          style={{ background: 'var(--accent)' }}
        />
        <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-ink-muted">
              <span className={wormhole ? 'wormhole-live-dot' : 'h-1.5 w-1.5 rounded-full bg-status-open'} />
              场外 QDII 雷达 · 纳斯达克 100 &amp; 标普 500
            </div>
            <h1 className="mt-4 flex items-center gap-3 text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
              {wormhole && (
                <svg
                  className="wormhole-radar-emblem wormhole-radar-emblem-lg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.25"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9.5" opacity=".85" />
                  <circle cx="12" cy="12" r="5.6" opacity=".55" />
                  <circle cx="12" cy="12" r="1.6" fill="currentColor" />
                  <g className="wormhole-radar-spin">
                    <path d="M12 12V2.5A9.5 9.5 0 0 1 21.5 12Z" fill="#7be8ff" fillOpacity=".18" stroke="none" />
                    <path d="M12 12h9.5" strokeWidth="1.5" />
                  </g>
                  <circle cx="8" cy="17" r="1" fill="currentColor" />
                  <circle cx="16" cy="8" r="1" fill="currentColor" />
                </svg>
              )}
              <span>场外美股基金限购监控</span>
            </h1>
            <p className="mt-2.5 max-w-2xl text-xs leading-relaxed text-ink-muted sm:text-[13px]">
              每日自动扫描全市场跟踪纳斯达克 100 与标普 500 的场外人民币 QDII 基金，同步第三方代销与基金公司直销单日累计限额、持仓费率及年化跟踪误差。
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-stretch gap-2.5">
            <button
              type="button"
              onClick={() => setSubscribeOpen(true)}
              className="group inline-flex items-center gap-3 rounded-xl border border-line bg-surface/80 px-3.5 py-2.5 text-left transition-all hover:border-accent/50 hover:bg-surface"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent-soft text-accent transition-transform duration-200 group-hover:scale-105">
                <Bell className="h-3.5 w-3.5" />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="font-mono text-xs tracking-[0.12em] text-ink-dim">
                  邮件推送 · 限购异动
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink transition-colors group-hover:text-accent">
                  订阅异动提醒
                  <ArrowUpRight className="h-3 w-3 text-ink-dim transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-accent" />
                </span>
              </span>
            </button>
            <div className="flex shrink-0 flex-col justify-center gap-1 rounded-xl border border-line bg-surface/80 px-4 py-2.5 sm:items-end">
              <span className="font-mono text-xs uppercase tracking-[0.16em] text-ink-dim">
                最近同步 · {summary?.pendingCount ? `${summary.pendingCount} 只等待同步` : '后台自动巡检'}
              </span>
              <span className="font-mono text-xs font-medium tabular-nums text-ink">
                {summary?.lastUpdated
                  ? new Date(summary.lastUpdated).toLocaleString('zh-CN', { hour12: false })
                  : '--'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Seamless 4-Column Telemetry KPI Bar */}
      <div className="grid divide-y divide-line border-b border-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        {/* KPI 1: Universe */}
        <div className="flex flex-col justify-between p-6 sm:px-8">
          <div>
            <div className="font-mono text-xs text-ink-dim">跟踪基金总数（人民币）</div>
            <div className="mt-2.5 font-mono text-3xl font-semibold tracking-tight tabular-nums text-ink">
              {summary?.totalFunds ?? '--'}
            </div>
            <div className="mt-1.5 font-mono text-xs text-ink-muted">
              纳指 {summary?.nasdaqTotal ?? '-'} · 标普 {summary?.sp500Total ?? '-'}
            </div>
          </div>
          <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-accent/70 transition-all duration-700"
              style={{ width: `${nasdaqPct}%` }}
            />
          </div>
        </div>

        {/* KPI 2: Purchasable */}
        <div className="flex flex-col justify-between p-6 sm:px-8">
          <div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-ink-dim">今日可申购</span>
              <span className="font-mono text-xs text-status-open tabular-nums">
                {purchasablePct}% 可买
              </span>
            </div>
            <div className="mt-2.5 flex items-baseline gap-2.5 font-mono text-3xl font-semibold tracking-tight tabular-nums text-status-open">
              {summary?.purchasableCount ?? '--'}
              <span className="text-xs font-normal text-ink-dim">
                开放 {summary?.openCount ?? 0} / 限额 {summary?.limitedCount ?? 0}
              </span>
            </div>
            <div className="mt-1.5 font-mono text-xs text-ink-muted">
              纳指可买 {summary?.nasdaqPurchasable ?? '-'} · 标普可买{' '}
              {summary?.sp500Purchasable ?? '-'}
            </div>
          </div>
          <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-status-open transition-all duration-700"
              style={{ width: `${purchasablePct}%` }}
            />
          </div>
        </div>

        {/* KPI 3: Daily Quota */}
        <div className="flex flex-col justify-between p-6 sm:px-8">
          <div>
            <div className="font-mono text-xs text-ink-dim">今日理论可买总额</div>
            <div className="mt-2.5 flex flex-wrap items-baseline gap-2 font-mono text-3xl font-semibold tracking-tight tabular-nums text-ink">
              <span>
                {summary
                  ? `${formatCurrencyCompact(summary.totalDailyQuota)}${summary.hasUnlimited ? '+' : ''}`
                  : '--'}
              </span>
              {summary && summary.totalDirectQuota > summary.totalDailyQuota && (
                <span className="pill-accent-soft rounded-full border px-2 py-0.5 text-xs font-medium">
                  含直销 {formatCurrencyCompact(summary.totalDirectQuota)}
                </span>
              )}
            </div>
            <div className="mt-1.5 font-mono text-xs text-ink-muted">
              当前筛选：代销 {formatCurrencyCompact(filteredQuotaSum.agencySum)}
              {filteredQuotaSum.directSum > filteredQuotaSum.agencySum
                ? ` · 含直销 ${formatCurrencyCompact(filteredQuotaSum.directSum)}`
                : ''}
            </div>
          </div>
          <div className="mt-4 font-mono text-xs text-ink-faint">
            单日各标的买满一次理论合计（共 {filteredQuotaSum.purchasable} 只可买）
          </div>
        </div>

        {/* KPI 4: Suspended */}
        <div className="flex flex-col justify-between p-6 sm:px-8">
          <div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-ink-dim">暂停申购</span>
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {suspendedPct}% 暂停
              </span>
            </div>
            <div className="mt-2.5 font-mono text-3xl font-semibold tracking-tight tabular-nums text-ink-muted">
              {summary?.suspendedCount ?? '--'}
            </div>
            <div className="mt-1.5 font-mono text-xs text-ink-dim">
              更新于{' '}
              {summary?.lastUpdated
                ? new Date(summary.lastUpdated).toLocaleTimeString('zh-CN', { hour12: false })
                : '--'}
            </div>
          </div>
          <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-ink-faint/50 transition-all duration-700"
              style={{ width: `${suspendedPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Refined Pill Filter Toolbar */}
      <div className="space-y-3.5 border-b border-line bg-surface/85 px-6 py-5 sm:px-10">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-xs text-ink-dim">跟踪标的</span>
            {(
              [
                ['all', '全部', counts.idx.all],
                ['nasdaq100', '纳斯达克 100', counts.idx.nasdaq100],
                ['sp500', '标普 500', counts.idx.sp500],
                ...(counts.idx.other > 0 ? ([['other', '其他', counts.idx.other]] as const) : []),
              ] as const
            ).map(([val, label, cnt]) => {
              const active = indexFilter === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => setIndexFilter(val)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition-all ${
                    active
                      ? 'bg-accent font-semibold text-accent-ink shadow-xs'
                      : 'border border-line bg-bg/70 text-ink-muted hover:border-line-strong hover:text-ink'
                  }`}
                >
                  <span>{label}</span>
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'opacity-80' : 'text-ink-dim'
                    }`}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setStarredOnly((v) => !v)}
              title="仅保存在当前浏览器的本地关注列表"
              className={`ml-0.5 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-all ${
                starredOnly
                  ? 'bg-accent font-semibold text-accent-ink'
                  : 'border border-line bg-bg/70 text-ink-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              <Star className={`h-3 w-3 ${starredOnly ? 'fill-current' : ''}`} />
              <span>仅关注</span>
              {watchedInCurrentShareCount > 0 && (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    starredOnly ? 'opacity-80' : 'text-ink-dim'
                  }`}
                >
                  {watchedInCurrentShareCount}
                </span>
              )}
            </button>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索代码、基金简称或公司..."
              className="w-full rounded-full border border-line bg-bg py-1.5 pl-9 pr-8 text-xs text-ink placeholder:text-ink-faint transition-colors focus:border-accent focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-ink-dim hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-line-subtle pt-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 font-mono text-xs text-ink-dim">申购状态</span>
            {(
              [
                ['all', '全部', counts.st.all],
                ['purchasable', '仅看可买', counts.st.purchasable],
                ['open', '开放申购', counts.st.open],
                ['limited', '限大额', counts.st.limited],
                ['suspended', '暂停申购', counts.st.suspended],
                ...(counts.st.pending || statusFilter === 'pending' ? ([['pending', '等待同步', counts.st.pending]] as const) : []),
              ] as const
            ).map(([val, label, cnt]) => {
              const active = statusFilter === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatusFilter(val)}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs transition-all ${
                    active
                      ? 'bg-accent font-semibold text-accent-ink'
                      : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
                  }`}
                >
                  <span>{label}</span>
                  <span className={`font-mono text-xs tabular-nums ${active ? 'opacity-80' : 'text-ink-dim'}`}>
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs text-ink-dim">份额</span>
              <select
                value={shareFilter}
                onChange={(e) => setShareFilter(e.target.value as ShareFilter)}
                className="rounded-lg border border-line bg-bg px-2.5 py-1 text-xs text-ink-2 transition-colors focus:border-accent focus:outline-none"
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
              <span className="font-mono text-xs text-ink-dim">门槛</span>
              <select
                value={minLimit}
                onChange={(e) => setMinLimit(Number(e.target.value))}
                className="rounded-lg border border-line bg-bg px-2.5 py-1 text-xs text-ink-2 transition-colors focus:border-accent focus:outline-none"
              >
                {minLimitPresets.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 lg:hidden">
              <span className="font-mono text-xs text-ink-dim">排序</span>
              <select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                className="rounded-lg border border-line bg-bg px-2.5 py-1 text-xs text-ink-2 focus:border-accent focus:outline-none"
              >
                <option value="limit_desc">代销限额：高 → 低</option>
                <option value="direct_desc">直销限额：高 → 低</option>
                <option value="track_asc">跟踪误差：低 → 高</option>
                <option value="return1y_desc">近 1 年收益：高 → 低</option>
                <option value="fee_asc">手续费：低 → 高</option>
              </select>
            </div>

            {hasCustomFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 font-mono text-xs text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
              >
                <RotateCcw className="h-3 w-3" />
                重置
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="border-b border-danger-border bg-danger-bg px-6 py-3 text-xs text-danger sm:px-10">
          {error}
        </div>
      )}

      {/* High-Craft Data Table with Interactive Sortable Headers */}
      <div className="border-b border-line">
        <div className="hidden items-center gap-3 border-b border-line bg-surface-2/80 px-6 py-3 font-mono text-xs text-ink-dim sm:px-10 lg:grid lg:grid-cols-[24px_74px_minmax(0,1.8fr)_118px_118px_120px_138px_88px_72px]">
          <div className="flex justify-center" title="本地关注">
            <Star className="h-3 w-3 opacity-50" />
          </div>
          <div>代码</div>
          <div>基金简称</div>
          <div>跟踪标的</div>
          <div>申购状态</div>
          <div className="text-right">{sortHeaderBtn('limit_desc', '日累计限额(代销)', 'desc')}</div>
          <div className="text-right">{sortHeaderBtn('direct_desc', '日累计限额(直销)', 'desc')}</div>
          <div className="text-right">{sortHeaderBtn('track_asc', '跟踪误差', 'asc')}</div>
          <div className="text-right">{sortHeaderBtn('fee_asc', '手续费', 'asc')}</div>
        </div>

        {loading ? (
          <div className="divide-y divide-line-subtle">
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="grid grid-cols-12 items-center gap-3 px-6 py-4 sm:px-10"
              >
                <div className="col-span-5 space-y-2 md:col-span-4">
                  <Skeleton className="h-4 w-52" />
                  <Skeleton className="h-3 w-28" />
                </div>
                <div className="col-span-3 flex gap-1.5 md:col-span-2">
                  <Skeleton className="h-5 w-20 rounded-full" />
                </div>
                <div className="col-span-4 space-y-1.5 md:col-span-2">
                  <Skeleton className="h-5 w-24 rounded-full" />
                </div>
                <div className="hidden md:col-span-4 md:flex md:justify-end">
                  <Skeleton className="h-4 w-44" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-20 text-center">
            <div className="text-sm font-medium text-ink-muted">
              {starredOnly && watchedCodes.size === 0 ? '暂无本地关注的基金' : '无匹配基金'}
            </div>
            <p className="mt-1.5 text-xs text-ink-dim">
              {starredOnly && watchedCodes.size === 0
                ? '点击任意基金左侧的 ☆ 即可收藏，关注列表仅保存在你的浏览器本地'
                : '尝试放宽上方筛选条件或清空搜索关键词'}
            </p>
            {hasCustomFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-line-strong px-4 py-1.5 text-xs text-ink transition-colors hover:border-accent"
              >
                <RotateCcw className="h-3 w-3" />
                恢复默认视图
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-line-subtle">
            {filtered.map((fund, idx) => {
              const isOpen = expandedCode === fund.code;
              const isWatched = watchedCodes.has(fund.code);
              const isSuspended = fund.status === 'suspended';
              const directUrl = getCompanyDirectUrl(fund.company);
              const holdingsUrl = `https://fundf10.eastmoney.com/ccmx_${fund.code}.html`;
              const historyList = fund.history || [];
              const advBadge = directAdvantageBadge(fund);
              const zeroFee = isZeroFee(fund.feeRate);

              const returnsGrid = [
                { label: '近 1 月收益率', value: fund.return1m },
                { label: '近 6 月收益率', value: fund.return6m },
                { label: '近 1 年收益率', value: fund.return1y },
                { label: '近 3 年收益率', value: fund.return3y },
                { label: '成立以来收益率', value: fund.returnSince },
              ];

              return (
                <div
                  key={fund.code}
                  style={{ animationDelay: `${Math.min(idx, 12) * 18}ms` }}
                  className={`animate-fade-up relative transition-colors ${
                    isOpen ? 'bg-surface/50' : ''
                  }`}
                >
                  {isOpen && (
                    <div className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-accent" />
                  )}

                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setExpandedCode(isOpen ? null : fund.code)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setExpandedCode(isOpen ? null : fund.code);
                      }
                    }}
                    aria-expanded={isOpen}
                    className={`group grid w-full cursor-pointer grid-cols-1 items-center gap-3 px-6 py-4 text-left transition-colors hover:bg-surface-hover/80 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent sm:px-10 lg:grid-cols-[24px_74px_minmax(0,1.8fr)_118px_118px_120px_138px_88px_72px] ${
                      isSuspended && !isOpen ? 'opacity-75 hover:opacity-100' : ''
                    } ${isOpen ? 'bg-surface-hover/70' : ''}`}
                  >
                    {/* Local Watchlist Star (desktop) */}
                    <div className="hidden justify-center lg:flex">
                      <button
                        type="button"
                        data-watched={isWatched ? 'true' : undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleWatch(fund.code);
                        }}
                        aria-label={isWatched ? `取消关注 ${fund.name}` : `关注 ${fund.name}`}
                        aria-pressed={isWatched}
                        title={isWatched ? '取消本地关注' : '加入本地关注（仅存浏览器）'}
                        className={`wormhole-star rounded-full p-1 transition-colors ${
                          isWatched
                            ? 'text-accent hover:opacity-80'
                            : 'text-ink-faint hover:text-accent'
                        }`}
                      >
                        <Star className={`h-3.5 w-3.5 ${isWatched ? 'fill-current' : ''}`} />
                      </button>
                    </div>

                    {/* Code (desktop) */}
                    <div className="hidden font-mono text-xs tabular-nums text-ink-dim transition-colors group-hover:text-ink-muted lg:block">
                      {fund.code}
                    </div>

                    {/* Name + Mobile top line */}
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-3 lg:block">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
                            <button
                              type="button"
                              data-watched={isWatched ? 'true' : undefined}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleWatch(fund.code);
                              }}
                              aria-label={isWatched ? `取消关注 ${fund.name}` : `关注 ${fund.name}`}
                              aria-pressed={isWatched}
                              title={isWatched ? '取消本地关注' : '加入本地关注（仅存浏览器）'}
                              className={`wormhole-star shrink-0 rounded-full p-0.5 transition-colors lg:hidden ${
                                isWatched
                                  ? 'text-accent'
                                  : 'text-ink-faint hover:text-accent'
                              }`}
                            >
                              <Star className={`h-3.5 w-3.5 ${isWatched ? 'fill-current' : ''}`} />
                            </button>
                            <span className="shrink-0 font-mono text-xs text-ink-dim lg:hidden">
                              {fund.code}
                            </span>
                            <span className="truncate">{fund.name}</span>
                          </div>
                          {fund.statusRemark &&
                            fund.status === 'suspended' &&
                            fund.statusRemark.includes('定投') && (
                              <div className="mt-1 inline-flex items-center gap-1 font-mono text-xs text-status-limited">
                                {fund.statusRemark}
                              </div>
                            )}
                        </div>
                        <div className="shrink-0 lg:hidden">{statusPill(fund.status)}</div>
                      </div>
                    </div>

                    {/* Index Tag */}
                    <div className="flex items-center">
                      <span className="rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-xs text-ink-2">
                        {indexLabel(fund.indexType)}
                      </span>
                    </div>

                    {/* Status Pill (desktop) */}
                    <div className="hidden lg:block">{statusPill(fund.status)}</div>

                    {/* Agency Daily Limit (desktop) */}
                    <div className="hidden text-right font-mono text-xs font-medium tabular-nums text-ink lg:block">
                      {formatAgencyLimitCell(fund.status, fund.effectiveDailyLimit)}
                    </div>

                    {/* Direct Daily Limit with Advantage Badge (desktop) */}
                    <div className="hidden items-center justify-end gap-1.5 font-mono text-xs font-medium tabular-nums text-ink lg:flex">
                      {advBadge && (
                        <span className="pill-accent-soft rounded-full border px-1.5 py-0.5 text-[9px] font-semibold leading-none">
                          {advBadge}
                        </span>
                      )}
                      <span>{formatDirectLimitCell(fund.status, fund.directDailyLimit)}</span>
                    </div>

                    {/* Tracking Error (desktop) */}
                    <div className="hidden text-right font-mono text-xs tabular-nums text-ink-body lg:block">
                      {fund.trackingError !== null && fund.trackingError !== undefined
                        ? `${fund.trackingError.toFixed(2)}%`
                        : '--'}
                    </div>

                    {/* Fee + Chevron (desktop) */}
                    <div className="hidden items-center justify-end gap-2 font-mono text-xs tabular-nums lg:flex">
                      <span
                        className={
                          zeroFee
                            ? 'font-medium text-status-open'
                            : 'text-ink-body'
                        }
                      >
                        {formatFeeCell(fund.feeRate)}
                      </span>
                      <span className="flex h-5 w-5 items-center justify-center rounded-full text-ink-dim transition-colors group-hover:bg-surface-active group-hover:text-ink">
                        {isOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </div>

                    {/* Mobile / Tablet Compact Stat Grid */}
                    <div className="grid grid-cols-4 gap-2 rounded-lg border border-line-subtle bg-surface/70 px-3 py-2 font-mono text-xs tabular-nums lg:hidden">
                      <div>
                        <div className="text-xs text-ink-dim">代销限额</div>
                        <div className="mt-0.5 font-medium text-ink">
                          {formatAgencyLimitCell(fund.status, fund.effectiveDailyLimit)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-ink-dim">直销限额</div>
                        <div className="mt-0.5 flex items-center gap-1 font-medium text-ink">
                          <span>{formatDirectLimitCell(fund.status, fund.directDailyLimit)}</span>
                          {advBadge && (
                            <span className="text-[9px] text-accent">{advBadge}</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-ink-dim">跟踪误差</div>
                        <div className="mt-0.5 text-ink-body">
                          {fund.trackingError !== null && fund.trackingError !== undefined
                            ? `${fund.trackingError.toFixed(2)}%`
                            : '--'}
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-xs text-ink-dim">手续费</div>
                          <div className={`mt-0.5 ${zeroFee ? 'font-medium text-status-open' : 'text-ink-body'}`}>
                            {formatFeeCell(fund.feeRate)}
                          </div>
                        </div>
                        {isOpen ? (
                          <ChevronUp className="h-3.5 w-3.5 text-ink-dim" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-ink-dim" />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Expanded Editorial Dossier Drawer */}
                  {isOpen && (
                    <div className="animate-drawer-open border-t border-line-subtle bg-surface px-6 py-6 sm:px-10 sm:py-7">
                      {/* SECTION 1: OVERVIEW · 基金概况 */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-ink-dim">
                          基金概况
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-ink-dim">
                          <span>最新净值 {fund.nav?.toFixed(4) ?? '--'}</span>
                          {fund.navDate && <span>净值日 {fund.navDate}</span>}
                          {fund.minSubscribe && <span>起购 ¥{fund.minSubscribe}</span>}
                          {fund.manager && <span>经理 {fund.manager}</span>}
                        </div>
                      </div>

                      {/* 5-Column Returns Metric Strip */}
                      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                        {returnsGrid.map((r) => (
                          <div
                            key={r.label}
                            className="rounded-xl border border-line-subtle bg-bg/75 px-4 py-3"
                          >
                            <div className="text-xs text-ink-dim">{r.label}</div>
                            <div
                              className={`mt-1.5 font-mono text-base font-semibold tabular-nums ${pctColor(
                                r.value
                              )}`}
                            >
                              {formatPct(r.value)}
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* 4-Column Profile & Fee Tiles */}
                      <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                        <div className="rounded-xl border border-line-subtle bg-bg/50 px-4 py-3">
                          <div className="text-xs text-ink-dim">成立日</div>
                          <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-ink">
                            {fund.inceptionDate || '--'}
                          </div>
                        </div>

                        <div className="rounded-xl border border-line-subtle bg-bg/50 px-4 py-3">
                          <div className="text-xs text-ink-dim">基金规模</div>
                          <div className="mt-1 flex flex-wrap items-baseline gap-1.5 font-mono text-sm font-semibold tabular-nums text-ink">
                            <span>{formatFundSize(fund.fundSize)}</span>
                            {fund.fundSizeDate && (
                              <span className="text-xs font-normal text-ink-dim">
                                截至 {fund.fundSizeDate}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="rounded-xl border border-line-subtle bg-bg/50 px-4 py-3">
                          <div className="text-xs text-ink-dim">管理费率 / 年</div>
                          <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-ink">
                            {fund.managementFee || '--'}
                          </div>
                        </div>

                        <div className="rounded-xl border border-line-subtle bg-bg/50 px-4 py-3">
                          <div className="text-xs text-ink-dim">托管费率 / 年</div>
                          <div className="mt-1 flex flex-wrap items-baseline gap-1.5 font-mono text-sm font-semibold tabular-nums text-ink">
                            <span>{fund.custodyFee || '--'}</span>
                            {fund.salesServiceFee && parseFeeRate(fund.salesServiceFee) > 0 && (
                              <span className="text-xs font-normal text-ink-dim">
                                销售费 {fund.salesServiceFee}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* 3-Column Interactive Channel & Holdings Cards */}
                      <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                        <div className="flex items-center gap-3 rounded-xl border border-line-subtle bg-bg/40 px-4 py-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted">
                            <Store className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs text-ink-dim">代销渠道</div>
                            <div className="mt-0.5 truncate text-xs font-medium text-ink-2">
                              天天基金、支付宝等第三方平台
                            </div>
                          </div>
                        </div>

                        {directUrl ? (
                          <a
                            href={directUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="group/link flex items-center justify-between gap-3 rounded-xl border border-line-subtle bg-bg/40 px-4 py-3 transition-all hover:border-accent/50 hover:bg-surface-hover"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted transition-colors group-hover/link:border-accent/40 group-hover/link:text-accent">
                                <Building2 className="h-3.5 w-3.5" />
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs text-ink-dim">直销渠道</div>
                                <div className="mt-0.5 truncate text-xs font-medium text-ink group-hover/link:text-accent">
                                  {fund.company || '基金公司'}官网 / APP
                                </div>
                              </div>
                            </div>
                            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-ink-dim transition-transform group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5 group-hover/link:text-accent" />
                          </a>
                        ) : (
                          <div className="flex items-center gap-3 rounded-xl border border-line-subtle bg-bg/40 px-4 py-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted">
                              <Building2 className="h-3.5 w-3.5" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs text-ink-dim">直销渠道</div>
                              <div className="mt-0.5 truncate text-xs font-medium text-ink-2">
                                {fund.company ? `${fund.company}官网 / APP` : '--'}
                              </div>
                            </div>
                          </div>
                        )}

                        <a
                          href={holdingsUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="group/link flex items-center justify-between gap-3 rounded-xl border border-line-subtle bg-bg/40 px-4 py-3 transition-all hover:border-accent/50 hover:bg-surface-hover"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted transition-colors group-hover/link:border-accent/40 group-hover/link:text-accent">
                              <PieChart className="h-3.5 w-3.5" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs text-ink-dim">持仓明细</div>
                              <div className="mt-0.5 truncate text-xs font-medium text-ink group-hover/link:text-accent">
                                基金重仓与资产分布
                              </div>
                            </div>
                          </div>
                          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-ink-dim transition-transform group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5 group-hover/link:text-accent" />
                        </a>
                      </div>

                      {fund.statusRemark && (
                        <div className="mt-3 rounded-lg border border-line-subtle bg-bg/30 px-3.5 py-2 font-mono text-xs text-ink-muted">
                          官方说明：{fund.statusRemark}
                        </div>
                      )}

                      {/* SECTION 2: HISTORY · 变化节点 */}
                      <div className="mt-6 border-t border-line-subtle pt-5">
                        <div className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-ink-dim">
                          历史变化节点
                        </div>

                        <div className="mt-3 overflow-x-auto rounded-xl border border-line-subtle bg-bg/50 px-4 py-2">
                          <table className="w-full min-w-[520px] text-left text-xs">
                            <thead>
                              <tr className="border-b border-line-subtle text-xs font-medium text-ink-muted">
                                <th className="py-2 pr-4 font-normal">日期</th>
                                <th className="py-2 pr-4 font-normal">申购状态</th>
                                <th className="py-2 pr-4 font-normal">代销额度</th>
                                <th className="py-2 pr-4 font-normal">直销额度</th>
                                <th className="py-2 font-normal">节点说明</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line-subtle/60">
                              {/* Current Node */}
                              <tr>
                                <td className="py-3 pr-4 font-mono tabular-nums text-ink">
                                  <span className="mr-2.5 inline-block h-2 w-2 rounded-full bg-accent ring-4 ring-accent/15 align-middle" />
                                  {formatDateOnly(fund.fetchedAt)}
                                </td>
                                <td className="py-3 pr-4 font-medium text-ink">
                                  {statusPlainLabel(fund.status)}
                                </td>
                                <td className="py-3 pr-4 font-mono font-medium tabular-nums text-ink">
                                  {formatAgencyLimitCell(fund.status, fund.effectiveDailyLimit)}
                                </td>
                                <td className="py-3 pr-4 font-mono font-medium tabular-nums text-ink">
                                  {formatDirectLimitCell(fund.status, fund.directDailyLimit)}
                                </td>
                                <td className="py-3">
                                  <span className="pill-accent-soft rounded-full border px-2.5 py-0.5 font-mono text-xs font-medium">
                                    当前
                                  </span>
                                </td>
                              </tr>

                              {/* Historical Change Nodes */}
                              {historyList.map((ev) => {
                                const badge = eventLabel(ev);
                                const direct = isDirectEvent(ev);
                                return (
                                  <tr key={ev.id} className="text-ink-muted">
                                    <td className="py-2.5 pr-4 font-mono tabular-nums">
                                      <span className="mr-2.5 inline-block h-1.5 w-1.5 rounded-full bg-line-strong align-middle" />
                                      {formatDateOnly(ev.detectedAt)}
                                    </td>
                                    <td className="py-2.5 pr-4">
                                      {statusPlainLabel(ev.newStatus)}
                                    </td>
                                    <td className="py-2.5 pr-4 font-mono tabular-nums">
                                      {direct || unknownInitialChannel(ev) ? '—' : formatAgencyLimitCell(ev.newStatus, ev.newLimit)}
                                    </td>
                                    <td className="py-2.5 pr-4 font-mono tabular-nums">
                                      {direct ? formatDirectLimitCell(ev.newStatus, ev.newLimit) : '—'}
                                    </td>
                                    <td className="py-2.5">
                                      <span
                                        className={`mr-2 inline-block rounded-full border px-2 py-0.5 font-mono text-xs ${badge.cls}`}
                                      >
                                        {badge.text}
                                      </span>
                                      <span className="font-mono text-xs text-ink-dim">
                                        {formatEventDetail(ev)}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {historyList.length === 0 && (
                          <div className="mt-2.5 font-mono text-xs text-ink-faint">
                            后台巡检持续追踪中，后续发生限额或申购状态变更时将自动追加历史变化节点。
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
          <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-ink-muted">
            全市场限购异动记录
          </h2>
          <span className="font-mono text-xs text-ink-faint">
            数据来源：天天基金（东方财富） · 直销额度参考{' '}
            <a
              href="https://anxinletech.com/instrument-qdii.html"
              target="_blank"
              rel="noreferrer"
              className="underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink"
            >
              QDII额度日报
            </a>
          </span>
        </div>

        {(data?.events || []).length === 0 ? (
          <div className="rounded-xl border border-line-subtle bg-surface px-5 py-4 text-xs text-ink-dim">
            暂无异动记录。新增跟踪的基金、代销或直销额度变动、申购暂停与恢复都会自动记录在这里。
          </div>
        ) : (
          <div className="divide-y divide-line-subtle overflow-hidden rounded-xl border border-line">
            {data!.events.map((ev) => {
              const badge = eventLabel(ev);
              return (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-3 bg-surface px-4 py-3 text-xs transition-colors hover:bg-surface-hover"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={`rounded-full border px-2.5 py-0.5 font-mono text-xs ${badge.cls}`}>
                      {badge.text}
                    </span>
                    <span className="font-mono text-ink-muted">{ev.code}</span>
                    <span className="font-medium text-ink">{ev.fundName}</span>
                    <span className="font-mono text-ink-body">
                      {formatEventDetail(ev)}
                    </span>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-ink-faint">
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
