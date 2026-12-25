import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Globe,
  History,
  MapPin,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type AdminVisitorsPayload, type AdminVisitorsQuery, api } from '../../lib/api';

type Props = { showToast: (message: string, type?: 'ok' | 'error') => void };
type ViewMode = 'ips' | 'logs';
type TimeRange = NonNullable<AdminVisitorsQuery['range']>;
type SortMode = NonNullable<AdminVisitorsQuery['sort']>;

const control =
  'border border-line bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-accent disabled:opacity-50';
const action =
  'inline-flex items-center gap-1 whitespace-nowrap text-xs text-ink-muted hover:text-accent disabled:opacity-40';

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function formatTime(value: string): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : dateFormat.format(d);
}

function summarizeUA(ua: string): string {
  if (!ua) return '—';
  const lower = ua.toLowerCase();
  if (/bot|spider|crawl|slurp|headless|curl|wget|python|go-http/i.test(ua)) {
    return '自动化 / 爬虫';
  }
  let browser = '浏览器';
  if (lower.includes('edg/')) browser = 'Edge';
  else if (lower.includes('opr/') || lower.includes('opera')) browser = 'Opera';
  else if (lower.includes('micromessenger')) browser = '微信';
  else if (lower.includes('chrome/') && !lower.includes('chromium')) browser = 'Chrome';
  else if (lower.includes('firefox/')) browser = 'Firefox';
  else if (lower.includes('safari/') && !lower.includes('chrome/')) browser = 'Safari';

  let os = '';
  if (lower.includes('iphone') || lower.includes('ipad')) os = 'iOS';
  else if (lower.includes('android')) os = 'Android';
  else if (lower.includes('mac os x') || lower.includes('macintosh')) os = 'macOS';
  else if (lower.includes('windows')) os = 'Windows';
  else if (lower.includes('linux')) os = 'Linux';

  return os ? `${browser} · ${os}` : browser;
}

function formatReferrer(ref: string): string {
  if (!ref) return '直接访问';
  try {
    const u = new URL(ref);
    return u.host + (u.pathname !== '/' ? u.pathname : '');
  } catch {
    return ref;
  }
}

export function VisitorsPanel({ showToast }: Props) {
  const [data, setData] = useState<AdminVisitorsPayload>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [view, setView] = useState<ViewMode>('ips');
  const [range, setRange] = useState<TimeRange>('all');
  const [sort, setSort] = useState<SortMode>('last_seen');
  const [ipFilter, setIpFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const [busy, setBusy] = useState(false);
  const [deletingIP, setDeletingIP] = useState<string | null>(null);
  const [confirmPrune, setConfirmPrune] = useState(false);
  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError('');
    setDeletingIP(null);
    try {
      const payload = await api.adminListVisitors({
        view,
        ip: ipFilter || undefined,
        q: query || undefined,
        range,
        sort,
        page,
        pageSize,
      });
      if (mountedRef.current && seq === reqSeqRef.current) {
        setData(payload);
      }
    } catch (err) {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setError((err as Error).message || '读取访客记录失败');
      }
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [view, ipFilter, query, range, sort, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setQuery(searchInput.trim());
  };

  const inspectIP = (ip: string) => {
    setIpFilter(ip);
    setView('logs');
    setPage(1);
    setDeletingIP(null);
  };

  const clearIPFilter = () => {
    setIpFilter('');
    setPage(1);
  };

  const handleDeleteIP = async (ip: string) => {
    setBusy(true);
    setDeletingIP(null);
    try {
      await api.adminDeleteVisitors({ ip });
      showToast(`已删除 ${ip} 的访客记录`);
      if (ipFilter === ip) setIpFilter('');
      await load();
    } catch (err) {
      showToast((err as Error).message || '删除失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePruneOld = async () => {
    setBusy(true);
    setConfirmPrune(false);
    try {
      const res = await api.adminDeleteVisitors({ olderThanDays: 90 });
      showToast(`已清理 ${res.deleted} 条 90 天前的访问明细`);
      await load();
    } catch (err) {
      showToast((err as Error).message || '清理失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const locked = loading || busy;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="min-w-0 space-y-5 p-5 sm:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <Eye className="h-4 w-4 text-ink-dim" />
        <h2 className="text-sm font-semibold text-ink">访客记录</h2>
        <span className="admin-badge border border-line bg-surface px-2.5 py-1 font-mono text-xs text-ink-muted">
          前台页面访问 · 自动排除后台
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {confirmPrune ? (
            <div className="flex items-center gap-2 border border-danger-border bg-danger-bg px-3 py-1.5 text-xs">
              <span className="text-danger">清理 90 天前明细？（不影响总计）</span>
              <button
                type="button"
                disabled={locked}
                onClick={handlePruneOld}
                className="font-semibold text-danger hover:underline"
              >
                确认
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => setConfirmPrune(false)}
                className="text-ink-muted hover:text-ink"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={locked}
              onClick={() => setConfirmPrune(true)}
              className={`${control} inline-flex items-center gap-1.5 text-ink-muted hover:border-accent hover:text-ink`}
            >
              <Trash2 className="h-3.5 w-3.5" /> 清理 90 天前明细
            </button>
          )}
          <button
            type="button"
            disabled={locked}
            onClick={() => void load()}
            className={`${control} inline-flex items-center gap-2 hover:border-accent`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> 刷新
          </button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="border border-danger-border bg-danger-bg p-4 text-xs text-danger"
        >
          {error}
        </p>
      )}
      {loading && !data && (
        <p className="py-10 text-center text-xs text-ink-dim">正在加载访客记录…</p>
      )}

      {data && (
        <>
          {/* Summary KPI Cards: Total PV, Total UV (by IP), Today, Last 7d */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
            <div className="admin-card border border-line bg-surface p-3.5 sm:p-5">
              <span className="text-xs text-ink-muted">网站总访问次数</span>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-ink">
                {data.summary.totalVisits.toLocaleString('zh-CN')}
              </div>
              <div className="mt-1 text-xs font-medium text-ink-muted">累计 PV</div>
            </div>
            <div className="admin-card border border-line bg-surface p-3.5 sm:p-5">
              <span className="text-xs text-ink-muted">网站总访客量</span>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-ink">
                {data.summary.uniqueIps.toLocaleString('zh-CN')}
              </div>
              <div className="mt-1 text-xs font-medium text-ink-muted">按独立 IP 统计</div>
            </div>
            <div className="admin-card border border-line bg-surface p-3.5 sm:p-5">
              <span className="text-xs text-ink-muted">今日访问</span>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-ink">
                {data.summary.todayVisits.toLocaleString('zh-CN')}
              </div>
              <div className="mt-1 text-xs font-medium text-ink-muted">
                今日独立 IP {data.summary.todayUniqueIps.toLocaleString('zh-CN')}
              </div>
            </div>
            <div className="admin-card border border-line bg-surface p-3.5 sm:p-5">
              <span className="text-xs text-ink-muted">近 7 天访问</span>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-ink">
                {data.summary.last7dVisits.toLocaleString('zh-CN')}
              </div>
              <div className="mt-1 text-xs font-medium text-ink-muted">近 7 日累计 PV</div>
            </div>
          </div>

          {/* Controls Bar */}
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="admin-segmented inline-flex border border-line bg-surface"
              role="group"
              aria-label="访客视图"
            >
              {(
                [
                  ['ips', '按 IP 汇总'],
                  ['logs', '访问时间线'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  aria-pressed={view === mode}
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    setView(mode);
                    setPage(1);
                    setDeletingIP(null);
                  }}
                  className={`px-3.5 py-2 text-xs transition-colors ${
                    view === mode
                      ? 'bg-accent font-semibold text-accent-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSearchSubmit} className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-dim" />
              <input
                type="search"
                aria-label="搜索 IP、归属地或路径"
                placeholder="搜索 IP、城市/国家或页面路径"
                value={searchInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchInput(val);
                  if (val === '' && query !== '') {
                    setQuery('');
                    setPage(1);
                  }
                }}
                className={`${control} w-full pl-9`}
              />
            </form>

            <select
              aria-label="时间范围"
              value={range}
              disabled={locked}
              onChange={(e) => {
                setRange(e.target.value as TimeRange);
                setPage(1);
              }}
              className={control}
            >
              <option value="all">全部时间</option>
              <option value="24h">近 24 小时</option>
              <option value="7d">近 7 天</option>
              <option value="30d">近 30 天</option>
            </select>

            {view === 'ips' && (
              <select
                aria-label="排序方式"
                value={sort}
                disabled={locked}
                onChange={(e) => {
                  setSort(e.target.value as SortMode);
                  setPage(1);
                }}
                className={control}
              >
                <option value="last_seen">按最近访问排序</option>
                <option value="visit_count">按访问次数排序</option>
              </select>
            )}

            <span className="font-mono text-xs text-ink-dim">
              共 {data.total.toLocaleString('zh-CN')} 条
            </span>
          </div>

          {/* Active single-IP filter banner */}
          {ipFilter && (
            <div className="admin-card flex flex-wrap items-center gap-2 border border-line bg-surface px-4 py-2.5 text-xs">
              <History className="h-3.5 w-3.5 text-ink-dim" />
              <span className="text-ink-muted">正在查看 IP 历史记录：</span>
              <span className="font-mono font-semibold text-ink">{ipFilter}</span>
              <button
                type="button"
                onClick={clearIPFilter}
                className="ml-auto inline-flex items-center gap-1 text-ink-muted hover:text-accent"
              >
                <X className="h-3.5 w-3.5" /> 清除筛选
              </button>
            </div>
          )}

          {/* View 1: Grouped by IP */}
          {view === 'ips' && (
            <div className="admin-table overflow-x-auto border border-line">
              <table className="w-full text-left text-xs text-ink-2">
                <thead className="whitespace-nowrap bg-surface text-ink-muted">
                  <tr>
                    {[
                      'IP 地址',
                      '归属地',
                      '访问次数',
                      '最近访问',
                      '首次访问',
                      '最近页面',
                      '设备 / 浏览器',
                      '操作',
                    ].map((label) => (
                      <th key={label} className="px-4 py-3 font-medium">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.ips.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-ink-dim">
                        暂无符合条件的访客记录
                      </td>
                    </tr>
                  ) : (
                    data.ips.map((row) => (
                      <tr key={row.ip} className="hover:bg-surface/60">
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono font-medium text-ink">
                          <button
                            type="button"
                            onClick={() => inspectIP(row.ip)}
                            className="hover:text-accent hover:underline"
                            title="点击查看该 IP 的全部访问时间线"
                          >
                            {row.ip}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-ink-2">
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="h-3 w-3 shrink-0 text-ink-dim" />
                            {row.location || <span className="text-ink-dim">解析中…</span>}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono font-semibold tabular-nums text-ink">
                          {row.visitCount.toLocaleString('zh-CN')}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs">
                          {formatTime(row.lastSeenAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-ink-muted">
                          {formatTime(row.firstSeenAt)}
                        </td>
                        <td
                          className="max-w-44 truncate px-4 py-3.5 font-mono text-xs"
                          title={row.lastPath}
                        >
                          {row.lastPath}
                        </td>
                        <td
                          className="whitespace-nowrap px-4 py-3.5 text-xs text-ink-muted"
                          title={row.lastUserAgent}
                        >
                          {summarizeUA(row.lastUserAgent)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          {deletingIP === row.ip ? (
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                disabled={locked}
                                onClick={() => void handleDeleteIP(row.ip)}
                                className="font-semibold text-danger"
                              >
                                确认删除
                              </button>
                              <button
                                type="button"
                                className={action}
                                onClick={() => setDeletingIP(null)}
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                className={action}
                                onClick={() => inspectIP(row.ip)}
                              >
                                <Clock className="h-3 w-3" /> 时间线
                              </button>
                              <button
                                type="button"
                                disabled={locked}
                                className={action}
                                onClick={() => setDeletingIP(row.ip)}
                              >
                                <Trash2 className="h-3 w-3" /> 删除
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* View 2: Chronological Visit Logs */}
          {view === 'logs' && (
            <div className="admin-table overflow-x-auto border border-line">
              <table className="w-full text-left text-xs text-ink-2">
                <thead className="whitespace-nowrap bg-surface text-ink-muted">
                  <tr>
                    {['访问时间', 'IP 地址', '归属地', '访问页面', '来源', '设备 / 浏览器'].map(
                      (label) => (
                        <th key={label} className="px-4 py-3 font-medium">
                          {label}
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.logs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-ink-dim">
                        暂无符合条件的访问明细
                      </td>
                    </tr>
                  ) : (
                    data.logs.map((log) => (
                      <tr key={log.id} className="hover:bg-surface/60">
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-ink">
                          {formatTime(log.visitedAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono font-medium text-ink">
                          <button
                            type="button"
                            onClick={() => inspectIP(log.ip)}
                            className="hover:text-accent hover:underline"
                          >
                            {log.ip}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-ink-2">
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="h-3 w-3 shrink-0 text-ink-dim" />
                            {log.location || <span className="text-ink-dim">解析中…</span>}
                          </span>
                        </td>
                        <td
                          className="max-w-52 truncate px-4 py-3.5 font-mono text-xs text-ink"
                          title={log.path}
                        >
                          {log.path}
                        </td>
                        <td
                          className="max-w-44 truncate px-4 py-3.5 text-xs text-ink-muted"
                          title={log.referrer || '直接访问'}
                        >
                          <span className="inline-flex items-center gap-1">
                            <Globe className="h-3 w-3 shrink-0 text-ink-dim" />
                            {formatReferrer(log.referrer)}
                          </span>
                        </td>
                        <td
                          className="whitespace-nowrap px-4 py-3.5 text-xs text-ink-muted"
                          title={log.userAgent}
                        >
                          {summarizeUA(log.userAgent)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-line-subtle pt-4 text-xs">
              <span className="font-mono text-xs text-ink-dim">
                第 {data.page} / {totalPages} 页
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={locked || page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className={`${control} inline-flex items-center gap-1 hover:border-accent`}
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> 上一页
                </button>
                <button
                  type="button"
                  disabled={locked || page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className={`${control} inline-flex items-center gap-1 hover:border-accent`}
                >
                  下一页 <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
