import {
  Activity,
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  Pause,
  Play,
  RefreshCw,
  Server,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type ServerMetricsHistoryPoint, type ServerMetricsReport } from '../../lib/api';

const GiB = 1024 * 1024 * 1024;
const MiB = 1024 * 1024;

function formatGiB(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.00';
  return (bytes / GiB).toFixed(2);
}

function formatBytesAuto(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= GiB) return `${(bytes / GiB).toFixed(2)} GiB`;
  if (bytes >= MiB) return `${(bytes / MiB).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '--';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (days > 0) return `${days} 天 ${hours} 小时 ${mins} 分`;
  if (hours > 0) return `${hours} 小时 ${mins} 分`;
  if (mins > 0) return `${mins} 分 ${secs} 秒`;
  return `${secs} 秒`;
}

function formatClock(iso: string): string {
  if (!iso) return '--:--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('zh-CN', { hour12: false });
}

function barColorClass(percent: number): string {
  if (percent >= 90) return 'bg-status-suspended';
  if (percent >= 70) return 'bg-status-limited';
  return 'bg-accent';
}

function clampPercent(v: number): number {
  if (!Number.isFinite(v) || v < 0) return 0;
  return Math.min(100, v);
}

interface MiniChartSeries {
  label: string;
  color: string;
  values: number[];
  latestText: string;
}

function TrendChart({
  title,
  unit,
  timestamps,
  series,
  maxY,
}: {
  title: string;
  unit: string;
  timestamps: string[];
  series: MiniChartSeries[];
  maxY: number;
}) {
  const width = 520;
  const height = 148;
  const padL = 36;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const safeMax = Math.max(maxY, 1);

  const count = timestamps.length;
  const xAt = (i: number) => {
    if (count <= 1) return padL + innerW;
    return padL + (i / (count - 1)) * innerW;
  };
  const yAt = (v: number) => {
    const ratio = Math.min(1, Math.max(0, v / safeMax));
    return padT + innerH * (1 - ratio);
  };

  const gridLevels = [0, 0.5, 1];
  const firstLabel = count > 0 ? formatClock(timestamps[0]) : '';
  const lastLabel = count > 0 ? formatClock(timestamps[count - 1]) : '';

  return (
    <div className="admin-card border border-line bg-surface p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink">{title}</span>
        <div className="flex flex-wrap items-center gap-4 font-mono text-xs">
          {series.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1.5 text-ink-2">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              <span className="text-ink-dim">{s.label}</span>
              <span className="font-semibold text-ink">{s.latestText}</span>
            </span>
          ))}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[156px] w-full overflow-visible"
        role="img"
        aria-label={title}
      >
        {gridLevels.map((lvl) => {
          const y = padT + innerH * (1 - lvl);
          const val = safeMax * lvl;
          const label = safeMax >= 10 ? `${Math.round(val)}${unit}` : `${val.toFixed(1)}${unit}`;
          return (
            <g key={lvl}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--line-subtle)"
                strokeDasharray={lvl === 0 ? undefined : '3 3'}
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                fill="var(--ink-dim)"
                fontSize="9"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {label}
              </text>
            </g>
          );
        })}

        {series.map((s) => {
          if (s.values.length === 0) return null;
          const pts = s.values.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
          const linePath = `M ${pts.join(' L ')}`;
          const areaPath =
            s.values.length > 1
              ? `${linePath} L ${xAt(s.values.length - 1).toFixed(1)},${(padT + innerH).toFixed(1)} L ${xAt(0).toFixed(1)},${(padT + innerH).toFixed(1)} Z`
              : '';
          return (
            <g key={s.label}>
              {areaPath && <path d={areaPath} fill={s.color} fillOpacity="0.1" />}
              {s.values.length > 1 ? (
                <path
                  d={linePath}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ) : (
                <circle cx={xAt(0)} cy={yAt(s.values[0])} r="3" fill={s.color} />
              )}
            </g>
          );
        })}

        {firstLabel && (
          <text
            x={padL}
            y={height - 4}
            textAnchor="start"
            fill="var(--ink-dim)"
            fontSize="9"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {firstLabel}
          </text>
        )}
        {lastLabel && count > 1 && (
          <text
            x={width - padR}
            y={height - 4}
            textAnchor="end"
            fill="var(--ink-dim)"
            fontSize="9"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {lastLabel}
          </text>
        )}
      </svg>
    </div>
  );
}

export function ServerMonitorPanel() {
  const [report, setReport] = useState<ServerMetricsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [error, setError] = useState('');
  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchMetrics = useCallback(async (silent: boolean) => {
    const seq = ++reqSeqRef.current;
    if (!silent) setRefreshing(true);
    try {
      const data = await api.adminGetServerMetrics(silent);
      if (mountedRef.current && seq === reqSeqRef.current) {
        setReport(data);
        setError('');
      }
    } catch (err) {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setError((err as Error).message || '获取服务器监控数据失败');
      }
    } finally {
      if (mountedRef.current) {
        if (seq === reqSeqRef.current) setLoading(false);
        if (!silent) setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchMetrics(false);
  }, [fetchMetrics]);

  useEffect(() => {
    if (!autoRefresh) return;
    const intervalMs = Math.max(2000, (report?.sampleIntervalSeconds || 3) * 1000);
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchMetrics(true);
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [autoRefresh, report?.sampleIntervalSeconds, fetchMetrics]);

  if (loading && !report) {
    return (
      <div className="p-8 text-center font-mono text-xs text-ink-dim">
        正在采集服务器监控指标...
      </div>
    );
  }

  const cur = report?.current;
  const history: ServerMetricsHistoryPoint[] = report?.history ?? [];

  const bwLimit = cur?.network.bandwidthLimitMbps || 200;
  const bwPct = cur?.network.available ? clampPercent((cur.network.totalMbps / bwLimit) * 100) : 0;
  const cpuPct = cur?.cpu.available ? clampPercent(cur.cpu.usagePercent) : 0;
  const memPct = cur?.memory.available ? clampPercent(cur.memory.usagePercent) : 0;
  const diskPct = cur?.disk.available ? clampPercent(cur.disk.usagePercent) : 0;

  const timestamps = history.map((h) => h.timestamp);
  const maxNetMbps = Math.max(1, ...history.map((h) => Math.max(h.rxMbps, h.txMbps) * 1.25));

  return (
    <div className="space-y-6 p-6 sm:p-8">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="admin-monitor-title flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-ink-dim" />
            <h2 className="text-sm font-semibold text-ink">服务器监控</h2>
          </div>
          {cur && (
            <span className="admin-badge inline-flex items-center gap-1.5 border border-line bg-surface px-2.5 py-0.5 font-mono text-xs text-ink-muted">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  autoRefresh ? 'bg-status-open animate-pulse' : 'bg-ink-dim'
                }`}
              />
              {autoRefresh ? `实时 · ${report?.sampleIntervalSeconds || 3} 秒` : '已暂停'}
              <span className="text-ink-dim">· 更新于 {formatClock(cur.timestamp)}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className="inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 font-mono text-xs text-ink-2 hover:border-accent hover:text-ink"
          >
            {autoRefresh ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {autoRefresh ? '暂停刷新' : '开启自动刷新'}
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => fetchMetrics(false)}
            className="inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 font-mono text-xs text-ink-2 hover:border-accent hover:text-ink disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
            立即刷新
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-danger-border bg-danger-bg px-4 py-3 text-xs text-danger">
          {error}
        </div>
      )}

      {cur && (
        <>
          {/* 4 Primary Resource Cards */}
          <div className="admin-resources grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* Public Bandwidth */}
            <div className="admin-card flex flex-col justify-between border border-line bg-surface p-5">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>实时公网带宽</span>
                <Network className="h-3.5 w-3.5 text-ink-dim" />
              </div>
              <div className="mt-3 flex items-baseline gap-1.5 font-mono">
                <span className="text-2xl font-semibold tracking-tight text-ink">
                  {cur.network.available ? cur.network.totalMbps.toFixed(2) : '-'}
                </span>
                <span className="text-xs text-ink-dim">Mbps / {bwLimit.toFixed(0)} Mbps</span>
              </div>
              <div className="admin-meter mt-3 h-1.5 w-full overflow-hidden bg-surface-2">
                <div
                  className={`h-full transition-all duration-300 ${barColorClass(bwPct)}`}
                  style={{ width: `${Math.max(bwPct, cur.network.totalMbps > 0 ? 1.5 : 0)}%` }}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-1 font-mono text-xs text-ink-dim">
                <span>
                  ↓ {cur.network.rxMbps.toFixed(2)} · ↑ {cur.network.txMbps.toFixed(2)} Mbps
                </span>
                <span>峰值 {cur.network.peakMbps.toFixed(2)}</span>
              </div>
            </div>

            {/* CPU */}
            <div className="admin-card flex flex-col justify-between border border-line bg-surface p-5">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>CPU 使用率</span>
                <Cpu className="h-3.5 w-3.5 text-ink-dim" />
              </div>
              <div className="mt-3 flex items-baseline gap-1.5 font-mono">
                <span className="text-2xl font-semibold tracking-tight text-ink">
                  {cur.cpu.available ? cur.cpu.usagePercent.toFixed(2) : '-'}
                </span>
                <span className="text-xs text-ink-dim">% / {cur.cpu.cores} 核</span>
              </div>
              <div className="admin-meter mt-3 h-1.5 w-full overflow-hidden bg-surface-2">
                <div
                  className={`h-full transition-all duration-300 ${barColorClass(cpuPct)}`}
                  style={{ width: `${Math.max(cpuPct, cpuPct > 0 ? 1.5 : 0)}%` }}
                />
              </div>
              <div className="mt-3 flex items-center justify-between font-mono text-xs text-ink-dim">
                <span>
                  负载 {cur.cpu.load1.toFixed(2)} / {cur.cpu.load5.toFixed(2)} /{' '}
                  {cur.cpu.load15.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Memory */}
            <div className="admin-card flex flex-col justify-between border border-line bg-surface p-5">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>内存</span>
                <MemoryStick className="h-3.5 w-3.5 text-ink-dim" />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2 font-mono">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold tracking-tight text-ink">
                    {cur.memory.available ? formatGiB(cur.memory.usedBytes) : '-'}
                  </span>
                  <span className="text-xs text-ink-dim">
                    / {cur.memory.available ? `${formatGiB(cur.memory.totalBytes)} GiB` : '--'}
                  </span>
                </div>
                {cur.memory.available && (
                  <span className="text-xs font-medium text-ink-2">
                    {cur.memory.usagePercent.toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="admin-meter mt-3 h-1.5 w-full overflow-hidden bg-surface-2">
                <div
                  className={`h-full transition-all duration-300 ${barColorClass(memPct)}`}
                  style={{ width: `${memPct}%` }}
                />
              </div>
              <div className="mt-3 flex items-center justify-between font-mono text-xs text-ink-dim">
                <span>
                  可用 {cur.memory.available ? formatBytesAuto(cur.memory.availableBytes) : '--'}
                </span>
                {cur.memory.swapTotalBytes > 0 && (
                  <span>
                    交换空间 <span>{formatBytesAuto(cur.memory.swapUsedBytes)}</span> /{' '}
                    <span>{formatBytesAuto(cur.memory.swapTotalBytes)}</span>
                  </span>
                )}
              </div>
            </div>

            {/* System Disk */}
            <div className="admin-card flex flex-col justify-between border border-line bg-surface p-5">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>系统盘 ({cur.disk.mount || '/'})</span>
                <HardDrive className="h-3.5 w-3.5 text-ink-dim" />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2 font-mono">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold tracking-tight text-ink">
                    {cur.disk.available ? formatGiB(cur.disk.usedBytes) : '-'}
                  </span>
                  <span className="text-xs text-ink-dim">
                    / {cur.disk.available ? `${formatGiB(cur.disk.totalBytes)} GiB` : '--'}
                  </span>
                </div>
                {cur.disk.available && (
                  <span className="text-xs font-medium text-ink-2">
                    {cur.disk.usagePercent.toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="admin-meter mt-3 h-1.5 w-full overflow-hidden bg-surface-2">
                <div
                  className={`h-full transition-all duration-300 ${barColorClass(diskPct)}`}
                  style={{ width: `${diskPct}%` }}
                />
              </div>
              <div className="mt-3 flex items-center justify-between font-mono text-xs text-ink-dim">
                <span>
                  剩余可用 {cur.disk.available ? formatBytesAuto(cur.disk.availableBytes) : '--'}
                </span>
              </div>
            </div>
          </div>

          {/* Live Trend Charts */}
          <div className="grid gap-4 lg:grid-cols-2">
            <TrendChart
              title="CPU 与内存趋势（近 3 分钟）"
              unit="%"
              timestamps={timestamps}
              maxY={100}
              series={[
                {
                  label: 'CPU',
                  color: '#3b82f6',
                  values: history.map((h) => h.cpuPercent),
                  latestText: cur.cpu.available ? `${cur.cpu.usagePercent.toFixed(2)}%` : '-',
                },
                {
                  label: '内存',
                  color: '#10b981',
                  values: history.map((h) => h.memPercent),
                  latestText: cur.memory.available ? `${cur.memory.usagePercent.toFixed(1)}%` : '-',
                },
              ]}
            />
            <TrendChart
              title="网络带宽趋势（Mbps）"
              unit=""
              timestamps={timestamps}
              maxY={maxNetMbps}
              series={[
                {
                  label: '入站 ↓',
                  color: '#10b981',
                  values: history.map((h) => h.rxMbps),
                  latestText: `${cur.network.rxMbps.toFixed(2)} Mbps`,
                },
                {
                  label: '出站 ↑',
                  color: '#f59e0b',
                  values: history.map((h) => h.txMbps),
                  latestText: `${cur.network.txMbps.toFixed(2)} Mbps`,
                },
              ]}
            />
          </div>

          {/* Host & Backend Service Details */}
          <div className="admin-card border border-line bg-surface">
            <div className="flex items-center gap-2 border-b border-line-subtle px-5 py-3">
              <Activity className="h-3.5 w-3.5 text-ink-dim" />
              <span className="text-xs font-semibold text-ink">主机与后端服务状态</span>
            </div>
            <div className="grid divide-y divide-line-subtle sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-3">
              <div className="space-y-1 border-line-subtle p-4 sm:border-r sm:border-b lg:border-b">
                <div className="font-mono text-xs uppercase tracking-wider text-ink-dim">
                  主机 / 系统
                </div>
                <div className="truncate font-mono text-xs text-ink">{cur.hostname}</div>
                <div className="truncate font-mono text-xs text-ink-muted">
                  {cur.os} ({cur.arch})
                </div>
              </div>

              <div className="space-y-1 border-line-subtle p-4 sm:border-b lg:border-r lg:border-b">
                <div className="font-mono text-xs uppercase tracking-wider text-ink-dim">
                  系统连续运行
                </div>
                <div className="font-mono text-xs text-ink">
                  {formatDuration(cur.uptimeSeconds)}
                </div>
                <div className="font-mono text-xs text-ink-muted">
                  后端已运行 {formatDuration(cur.process.uptimeSeconds)}
                </div>
              </div>

              <div className="space-y-1 border-line-subtle p-4 sm:border-r lg:border-r-0 lg:border-b">
                <div className="font-mono text-xs uppercase tracking-wider text-ink-dim">
                  累计公网流量
                </div>
                <div className="font-mono text-xs text-ink">
                  ↓ {formatBytesAuto(cur.network.rxTotalBytes)} · ↑{' '}
                  {formatBytesAuto(cur.network.txTotalBytes)}
                </div>
                <div className="truncate font-mono text-xs text-ink-muted">
                  网卡：
                  {cur.network.interfaces.length > 0 ? cur.network.interfaces.join(', ') : '--'}
                </div>
              </div>

              <div className="space-y-1 border-line-subtle p-4 sm:border-t lg:border-r lg:border-t-0">
                <div className="font-mono text-xs uppercase tracking-wider text-ink-dim">
                  Go 进程 (PID {cur.process.pid})
                </div>
                <div className="font-mono text-xs text-ink">
                  Go 协程数：{cur.process.goroutines}
                </div>
                <div className="font-mono text-xs text-ink-muted">常驻服务内存上限 128 MiB</div>
              </div>

              <div className="space-y-1 border-line-subtle p-4 sm:border-t sm:border-r lg:border-t-0">
                <div className="font-mono text-xs uppercase tracking-wider text-ink-dim">
                  Go 运行时内存
                </div>
                <div className="font-mono text-xs text-ink">
                  堆分配 {formatBytesAuto(cur.process.memAllocBytes)}
                </div>
                <div className="font-mono text-xs text-ink-muted">
                  系统保留 {formatBytesAuto(cur.process.memSysBytes)}
                </div>
              </div>

              <div className="space-y-1 border-line-subtle p-4 sm:border-t lg:border-t-0">
                <div className="font-mono text-xs uppercase tracking-wider text-ink-dim">
                  SQLite 数据库
                </div>
                <div className="font-mono text-xs text-ink">
                  {formatBytesAuto(cur.process.dbSizeBytes)}
                </div>
                <div className="font-mono text-xs text-ink-muted">observatory.db</div>
              </div>
            </div>
          </div>

          {!cur.cpu.available && (
            <div className="font-mono text-xs text-ink-dim">
              提示：当前运行在非 Linux 本地环境（{cur.os}），CPU / 内存 / 网卡实时采集在部署到 Linux
              服务器后自动生效。
            </div>
          )}
        </>
      )}
    </div>
  );
}
