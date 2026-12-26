import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Skeleton } from '../components/layout/MotionPrimitives';
import { DivChannelSection } from '../components/radar/DivChannelSection';
import { DualMomentumSection } from '../components/radar/DualMomentumSection';
import { EquityBondSpreadSection } from '../components/radar/EquityBondSpreadSection';
import { FedCycleSection } from '../components/radar/FedCycleSection';
import { MarketSentimentSection } from '../components/radar/MarketSentimentSection';
import { RadarFloatingToc } from '../components/radar/RadarFloatingToc';
import { RatioThermometerSection } from '../components/radar/RatioThermometerSection';
import { RegimeMatrixSection } from '../components/radar/RegimeMatrixSection';
import {
  localizeRadarText,
  RADAR_MODULE_EYEBROW,
  radarAdviceMeta,
} from '../components/radar/radarLocale';
import { pickEnabledModuleKey, resolveActiveRadarModule } from '../components/radar/radarToc';
import '../components/radar/radar.css';
import {
  api,
  type RadarModuleConfig,
  type RadarModuleKey,
  type RadarPublicDashboard,
  readSWRCache,
} from '../lib/api';
import { isWormholeTheme, useTheme } from '../lib/theme';

const RADAR_CACHE_KEY = 'radar_dashboard_v1';

function formatSyncTime(iso?: string): string {
  if (!iso) return '等待首次同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', { hour12: false });
}

function readInitialRadar(): RadarPublicDashboard | null {
  return api.readCachedRadar?.() ?? readSWRCache<RadarPublicDashboard>(RADAR_CACHE_KEY);
}

export function RadarPage() {
  const { themeId } = useTheme();
  const wormhole = isWormholeTheme(themeId);
  const [initialRadar] = useState<RadarPublicDashboard | null>(readInitialRadar);
  const [data, setData] = useState<RadarPublicDashboard | null>(initialRadar);
  const [loading, setLoading] = useState(() => initialRadar === null);
  const [refreshing, setRefreshing] = useState(false);
  const [cooldown, setCooldown] = useState(() => initialRadar?.cooldownRemaining || 0);
  const [bannerMsg, setBannerMsg] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [activeMod, setActiveMod] = useState<RadarModuleKey | ''>('');
  const [showBackTop, setShowBackTop] = useState(false);
  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const scrollLockUntilRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadRadar = useCallback(async (silent = false) => {
    const seq = ++reqSeqRef.current;
    try {
      const promise = api.getRadar({ silent });
      const expectedGen = api.radarGeneration?.();
      const res = await promise;
      if (seq !== reqSeqRef.current) return;
      if (expectedGen !== undefined && api.radarGeneration?.() !== expectedGen) return;
      setData(res);
      setCooldown(res.cooldownRemaining || 0);
      setError('');
    } catch (e) {
      if (seq === reqSeqRef.current) {
        setError(e instanceof Error ? e.message : '市场雷达数据加载失败');
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadRadar(Boolean(data));
  }, [loadRadar]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((c) => (c > 1 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleLiveRefresh = async () => {
    if (refreshing || cooldown > 0) return;
    const seq = ++reqSeqRef.current;
    setRefreshing(true);
    setBannerMsg('');
    try {
      const res = await api.refreshRadarLive();
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setData(res.dashboard);
      setCooldown(res.dashboard.cooldownRemaining || 60);
      if (res.warning) {
        setBannerMsg(res.warning);
      } else if (res.executed) {
        setBannerMsg('已更新最新盘中与收盘行情');
      } else {
        setBannerMsg('刷新过于频繁，已返回最近缓存快照');
      }
    } catch (e) {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setBannerMsg(e instanceof Error ? e.message : '实时刷新失败，请稍后重试');
      }
    } finally {
      if (mountedRef.current) {
        setRefreshing(false);
      }
    }
  };

  const scrollToModule = useCallback((key: RadarModuleKey) => {
    setActiveMod(key);
    scrollLockUntilRef.current = Date.now() + 900;
    const el = document.getElementById(`radar-${key}`);
    if (!el) return;
    const navBottom =
      document.querySelector<HTMLElement>('.site-navbar')?.getBoundingClientRect().bottom ?? 64;
    const offset = Math.max(64, Math.round(navBottom) + 12);
    const targetTop = window.scrollY + el.getBoundingClientRect().top - offset;
    window.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, []);

  const scrollToTop = useCallback(() => {
    scrollLockUntilRef.current = Date.now() + 900;
    const firstKey = data?.modules?.[0]?.key ?? '';
    setActiveMod(firstKey);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [data?.modules]);

  useEffect(() => {
    const enabledModules = data?.modules ?? [];
    if (enabledModules.length === 0) return;

    let rafId = 0;
    const syncScroll = () => {
      rafId = 0;
      const scrollY = window.scrollY;
      const vh = window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;
      setShowBackTop(scrollY > 360);

      if (Date.now() < scrollLockUntilRef.current) return;

      const samples = enabledModules
        .map((m) => {
          const el = document.getElementById(`radar-${m.key}`);
          if (!el) return null;
          return { key: m.key, top: el.getBoundingClientRect().top };
        })
        .filter((item): item is { key: RadarModuleKey; top: number } => item !== null);

      const atBottom = scrollY + vh >= docHeight - 24;
      const triggerOffset = Math.min(240, Math.max(180, Math.round(vh * 0.25)));
      const nextActive = resolveActiveRadarModule(samples, {
        triggerOffset,
        atBottom,
      });
      if (nextActive) {
        setActiveMod((prev) => (prev === nextActive ? prev : nextActive));
      }
    };

    const onScrollOrResize = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(syncScroll);
    };

    syncScroll();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [data?.modules]);

  const renderModule = (mod: RadarModuleConfig, idx: number) => {
    const eyebrow = RADAR_MODULE_EYEBROW[mod.key] || '观测模块';
    const indexLabel = `${String(idx + 1).padStart(2, '0')} · ${eyebrow}`;
    const health = data?.health?.[mod.key];
    const cleanTitle = localizeRadarText(mod.title);
    const cleanSubtitle = localizeRadarText(mod.subtitle);
    switch (mod.key) {
      case 'regime':
        return (
          <RegimeMatrixSection
            key={mod.key}
            indexLabel={indexLabel}
            title={cleanTitle}
            subtitle={cleanSubtitle}
            data={data?.regime}
            health={health}
          />
        );
      case 'dual':
        return (
          <DualMomentumSection
            key={mod.key}
            indexLabel={indexLabel}
            title={cleanTitle}
            subtitle={cleanSubtitle}
            data={data?.dual}
            health={health}
          />
        );
      case 'ratio':
        return (
          <RatioThermometerSection
            key={mod.key}
            indexLabel={indexLabel}
            title={cleanTitle}
            subtitle={cleanSubtitle}
            data={data?.ratio}
            health={health}
          />
        );
      case 'sg':
        return (
          <EquityBondSpreadSection
            key={mod.key}
            indexLabel={indexLabel}
            title={cleanTitle}
            subtitle={cleanSubtitle}
            data={data?.sg}
            health={health}
          />
        );
      case 'div_channel':
        return (
          <DivChannelSection
            key={mod.key}
            indexLabel={indexLabel}
            title={cleanTitle}
            subtitle={cleanSubtitle}
            data={data?.divChannel}
            health={health}
          />
        );
      case 'sentiment':
        return (
          <MarketSentimentSection
            key={mod.key}
            indexLabel={indexLabel}
            title={cleanTitle}
            subtitle={cleanSubtitle}
            data={data?.sentiment}
            health={health}
          />
        );
      case 'fed':
        return (
          <FedCycleSection
            key={mod.key}
            indexLabel={indexLabel}
            title={cleanTitle}
            subtitle={cleanSubtitle}
            data={data?.fed}
            health={health}
          />
        );
      default:
        return null;
    }
  };

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
        <div className="border-b border-line px-6 py-10 sm:px-10 sm:py-12">
          <Skeleton className="h-6 w-56 rounded-full" />
          <Skeleton className="mt-4 h-10 w-64" />
          <Skeleton className="mt-3 h-4 w-96 max-w-full" />
        </div>
        <div className="grid divide-y divide-line border-b border-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-3 p-6 sm:px-8">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-8 w-36" />
              <Skeleton className="h-3 w-40" />
            </div>
          ))}
        </div>
        <div className="space-y-6 px-6 py-10 sm:px-10">
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  const modules = data?.modules ?? [];
  const kpiRegimeTarget = pickEnabledModuleKey(modules, ['regime']);
  const kpiDualTarget = pickEnabledModuleKey(modules, ['dual']);
  const kpiValuationTarget = pickEnabledModuleKey(modules, ['ratio', 'sg']);
  const kpiFedTarget = pickEnabledModuleKey(modules, ['fed']);
  const regimeTotal =
    (data?.regime?.bull ?? 0) + (data?.regime?.range ?? 0) + (data?.regime?.bear ?? 0);
  const bullPct = regimeTotal > 0 ? ((data?.regime?.bull ?? 0) / regimeTotal) * 100 : 0;
  const rangePct = regimeTotal > 0 ? ((data?.regime?.range ?? 0) / regimeTotal) * 100 : 0;
  const bearPct = regimeTotal > 0 ? ((data?.regime?.bear ?? 0) / regimeTotal) * 100 : 0;

  const dualAdvice = radarAdviceMeta(data?.dual?.advice?.type);
  const dualWeightPct = data?.dual ? Math.round(data.dual.blend.curW * 100) : 0;

  const sgWin = data?.sg?.w10 ?? data?.sg?.w5 ?? null;
  const ratioPct = data?.ratio?.pct ?? null;
  const fedPeakRatio =
    data?.fed && data.fed.peakLower > 0
      ? Math.max(0, Math.min(100, (data.fed.rate / data.fed.peakLower) * 100))
      : 0;

  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      {/* Editorial Hero Header — aligned with FundsPage & site pages */}
      <header className="relative overflow-hidden border-b border-line px-6 py-10 sm:px-10 sm:py-12">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-[0.06] blur-3xl"
          style={{ background: 'var(--accent)' }}
        />
        <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 font-mono text-xs tracking-[0.18em] text-ink-muted">
              <span
                className={
                  wormhole ? 'wormhole-live-dot' : 'h-1.5 w-1.5 rounded-full bg-status-open'
                }
              />
              跨市场宏观量化观测台 · 自动定时巡检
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
                    <path
                      d="M12 12V2.5A9.5 9.5 0 0 1 21.5 12Z"
                      fill="#7be8ff"
                      fillOpacity=".18"
                      stroke="none"
                    />
                    <path d="M12 12h9.5" strokeWidth="1.5" />
                  </g>
                  <circle cx="8" cy="17" r="1" fill="currentColor" />
                  <circle cx="16" cy="8" r="1" fill="currentColor" />
                </svg>
              )}
              <span>{localizeRadarText(data?.meta?.title) || '市场雷达'}</span>
            </h1>
            <p className="mt-2.5 max-w-2xl text-xs leading-relaxed text-ink-muted sm:text-[13px]">
              {localizeRadarText(data?.meta?.subtitle) ||
                '跨市场牛熊周期 · 双动量低波轮动 · 红利估值与股债温度计 · 美联储利率周期'}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-stretch gap-2.5">
            <button
              type="button"
              disabled={refreshing || cooldown > 0}
              onClick={handleLiveRefresh}
              className="group inline-flex items-center gap-3 rounded-xl border border-line bg-surface/80 px-3.5 py-2.5 text-left transition-all hover:border-accent/50 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent-soft text-accent transition-transform duration-200 group-hover:scale-105">
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="font-mono text-xs tracking-[0.12em] text-ink-dim">
                  盘中行情 · 手动触发
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink transition-colors group-hover:text-accent">
                  {refreshing ? '正在刷新…' : cooldown > 0 ? `冷却 ${cooldown} 秒` : '刷新实时行情'}
                </span>
              </span>
            </button>

            <div className="flex shrink-0 flex-col justify-center gap-1 rounded-xl border border-line bg-surface/80 px-4 py-2.5 sm:items-end">
              <span className="font-mono text-xs tracking-[0.14em] text-ink-dim">
                最近同步 · 后台自动巡检
              </span>
              <span className="font-mono text-xs font-medium tabular-nums text-ink">
                {formatSyncTime(data?.lastUpdated)}
              </span>
            </div>
          </div>
        </div>

        {bannerMsg && (
          <div className="relative mt-4 inline-flex items-center gap-2 rounded-full border border-line bg-surface/90 px-3.5 py-1 font-mono text-xs text-ink-2">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            <span>{bannerMsg}</span>
          </div>
        )}
      </header>

      {/* Seamless 4-Column Telemetry KPI Bar — clickable to jump to core modules */}
      <div className="grid divide-y divide-line border-b border-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        {/* KPI 1: Cross-market Regime Distribution */}
        <button
          type="button"
          disabled={!kpiRegimeTarget}
          data-clickable={kpiRegimeTarget ? 'true' : 'false'}
          onClick={() => kpiRegimeTarget && scrollToModule(kpiRegimeTarget)}
          className="radar-kpi-cell flex flex-col justify-between p-6 disabled:cursor-default sm:px-8"
        >
          <div className="w-full">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs text-ink-dim">跨市场状态分布</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-muted tabular-nums">
                {regimeTotal > 0 && <span>共 {regimeTotal} 个市场</span>}
                {kpiRegimeTarget && (
                  <ArrowUpRight className="radar-kpi-jump h-3.5 w-3.5" aria-hidden="true" />
                )}
              </span>
            </div>
            {data?.regime ? (
              <>
                <div className="mt-2.5 flex flex-wrap items-baseline gap-3 font-mono text-2xl font-semibold tracking-tight tabular-nums">
                  <span className="text-gain">牛 {data.regime.bull}</span>
                  <span className="text-status-limited">震 {data.regime.range}</span>
                  <span className="text-loss">熊 {data.regime.bear}</span>
                </div>
                <div className="mt-1.5 font-mono text-xs text-ink-muted">
                  最新收盘 {data.regime.at}
                </div>
              </>
            ) : (
              <div className="mt-2.5 font-mono text-sm text-ink-dim">等待同步…</div>
            )}
          </div>
          <div className="mt-4 flex h-1 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full bg-gain transition-all duration-700"
              style={{ width: `${bullPct}%` }}
            />
            <div
              className="h-full bg-status-limited transition-all duration-700"
              style={{ width: `${rangePct}%` }}
            />
            <div
              className="h-full bg-loss transition-all duration-700"
              style={{ width: `${bearPct}%` }}
            />
          </div>
        </button>

        {/* KPI 2: Dual Momentum Signal */}
        <button
          type="button"
          disabled={!kpiDualTarget}
          data-clickable={kpiDualTarget ? 'true' : 'false'}
          onClick={() => kpiDualTarget && scrollToModule(kpiDualTarget)}
          className="radar-kpi-cell flex flex-col justify-between p-6 disabled:cursor-default sm:px-8"
        >
          <div className="w-full">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs text-ink-dim">双动量当前信号</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-accent">
                {data?.dual && <span>{dualAdvice.label}</span>}
                {kpiDualTarget && (
                  <ArrowUpRight
                    className="radar-kpi-jump h-3.5 w-3.5 text-ink-muted"
                    aria-hidden="true"
                  />
                )}
              </span>
            </div>
            {data?.dual ? (
              <>
                <div className="mt-2.5 truncate text-2xl font-semibold tracking-tight text-ink">
                  {localizeRadarText(data.dual.advice.name || data.dual.targetName)}
                </div>
                <div className="mt-1.5 font-mono text-xs text-ink-muted tabular-nums">
                  策略仓位 {dualWeightPct}% · {localizeRadarText(data.dual.blend.cashName)}{' '}
                  {100 - dualWeightPct}%
                </div>
              </>
            ) : (
              <div className="mt-2.5 font-mono text-sm text-ink-dim">等待同步…</div>
            )}
          </div>
          <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-accent transition-all duration-700"
              style={{ width: `${dualWeightPct}%` }}
            />
          </div>
        </button>

        {/* KPI 3: Valuation & Equity-Bond Thermometer */}
        <button
          type="button"
          disabled={!kpiValuationTarget}
          data-clickable={kpiValuationTarget ? 'true' : 'false'}
          onClick={() => kpiValuationTarget && scrollToModule(kpiValuationTarget)}
          className="radar-kpi-cell flex flex-col justify-between p-6 disabled:cursor-default sm:px-8"
        >
          <div className="w-full">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs text-ink-dim">估值与股债温度</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-status-limited">
                {data?.ratio && <span>{data.ratio.zone}</span>}
                {kpiValuationTarget && (
                  <ArrowUpRight
                    className="radar-kpi-jump h-3.5 w-3.5 text-ink-muted"
                    aria-hidden="true"
                  />
                )}
              </span>
            </div>
            {ratioPct !== null ? (
              <>
                <div className="mt-2.5 flex items-baseline gap-2 font-mono text-2xl font-semibold tracking-tight tabular-nums text-ink">
                  <span>{ratioPct.toFixed(1)}%</span>
                  <span className="text-xs font-normal text-ink-dim">红利比价分位</span>
                </div>
                <div className="mt-1.5 font-mono text-xs text-ink-muted tabular-nums">
                  {sgWin
                    ? `股债收益差 ${sgWin.zone} · 分位 ${sgWin.pct.toFixed(1)}%`
                    : `比值 ${data?.ratio?.current.toFixed(4)} 倍`}
                </div>
              </>
            ) : (
              <div className="mt-2.5 font-mono text-sm text-ink-dim">等待同步…</div>
            )}
          </div>
          <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-status-limited transition-all duration-700"
              style={{ width: `${Math.max(0, Math.min(100, ratioPct ?? 0))}%` }}
            />
          </div>
        </button>

        {/* KPI 4: Federal Reserve Rate */}
        <button
          type="button"
          disabled={!kpiFedTarget}
          data-clickable={kpiFedTarget ? 'true' : 'false'}
          onClick={() => kpiFedTarget && scrollToModule(kpiFedTarget)}
          className="radar-kpi-cell flex flex-col justify-between p-6 disabled:cursor-default sm:px-8"
        >
          <div className="w-full">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs text-ink-dim">美联储目标利率</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                {data?.fed && (
                  <span className={data.fed.current.type === '加息' ? 'text-gain' : 'text-loss'}>
                    {data.fed.current.type}周期
                  </span>
                )}
                {kpiFedTarget && (
                  <ArrowUpRight
                    className="radar-kpi-jump h-3.5 w-3.5 text-ink-muted"
                    aria-hidden="true"
                  />
                )}
              </span>
            </div>
            {data?.fed ? (
              <>
                <div className="mt-2.5 font-mono text-2xl font-semibold tracking-tight tabular-nums text-ink">
                  {data.fed.range}
                </div>
                <div className="mt-1.5 font-mono text-xs text-ink-muted tabular-nums">
                  {data.fed.nextMeeting
                    ? `下次议息 ${data.fed.nextMeeting}`
                    : `历史峰值 ${data.fed.peakRange}`}
                </div>
              </>
            ) : (
              <div className="mt-2.5 font-mono text-sm text-ink-dim">等待同步…</div>
            )}
          </div>
          <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-status-open transition-all duration-700"
              style={{ width: `${fedPeakRatio}%` }}
            />
          </div>
        </button>
      </div>

      {error && (
        <div className="border-b border-danger-border bg-danger-bg px-6 py-3 text-xs text-danger sm:px-10">
          {error}
        </div>
      )}

      {modules.length === 0 ? (
        <div className="px-6 py-20 text-center font-mono text-sm text-ink-muted sm:px-10">
          当前没有启用的雷达模块，请在管理后台「市场雷达」面板开启。
        </div>
      ) : (
        <div>{modules.map((mod, idx) => renderModule(mod, idx))}</div>
      )}

      {/* Unified Disclaimer Footer */}
      <footer className="px-6 py-6 font-mono text-xs leading-relaxed text-ink-dim sm:px-10">
        {localizeRadarText(data?.meta?.disclaimer) ||
          '公开市场数据由服务端定时抓取并缓存，仅供研究与观测，不构成任何投资建议。'}
      </footer>

      <RadarFloatingToc
        modules={modules}
        health={data?.health}
        activeKey={activeMod}
        showBackTop={showBackTop}
        onSelect={scrollToModule}
        onScrollTop={scrollToTop}
      />
    </div>
  );
}
