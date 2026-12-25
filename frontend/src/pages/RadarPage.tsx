import { useCallback, useEffect, useState } from 'react';
import { Compass, RefreshCw, Radar as RadarIcon, Clock } from 'lucide-react';
import {
  api,
  readSWRCache,
  writeSWRCache,
  type RadarModuleConfig,
  type RadarPublicDashboard,
} from '../lib/api';
import { Skeleton } from '../components/layout/MotionPrimitives';
import { RegimeMatrixSection } from '../components/radar/RegimeMatrixSection';
import { DualMomentumSection } from '../components/radar/DualMomentumSection';
import { RatioThermometerSection } from '../components/radar/RatioThermometerSection';
import { EquityBondSpreadSection } from '../components/radar/EquityBondSpreadSection';
import { DivChannelSection } from '../components/radar/DivChannelSection';
import { FedCycleSection } from '../components/radar/FedCycleSection';

const RADAR_CACHE_KEY = 'radar_dashboard_v1';

function formatSyncTime(iso?: string): string {
  if (!iso) return '等待首次同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function RadarPage() {
  const [data, setData] = useState<RadarPublicDashboard | null>(() =>
    readSWRCache<RadarPublicDashboard>(RADAR_CACHE_KEY)
  );
  const [loading, setLoading] = useState(() => !readSWRCache<RadarPublicDashboard>(RADAR_CACHE_KEY));
  const [refreshing, setRefreshing] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [bannerMsg, setBannerMsg] = useState<string>('');
  const [error, setError] = useState<string>('');

  const loadRadar = useCallback(async (silent = false) => {
    try {
      const res = await api.getRadar({ silent });
      setData(res);
      setCooldown(res.cooldownRemaining || 0);
      setError('');
      writeSWRCache(RADAR_CACHE_KEY, res);
    } catch (e) {
      setError(e instanceof Error ? e.message : '市场雷达数据加载失败');
    } finally {
      setLoading(false);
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
    setRefreshing(true);
    setBannerMsg('');
    try {
      const res = await api.refreshRadarLive();
      setData(res.dashboard);
      setCooldown(res.dashboard.cooldownRemaining || 60);
      writeSWRCache(RADAR_CACHE_KEY, res.dashboard);
      if (res.warning) {
        setBannerMsg(res.warning);
      } else if (res.executed) {
        setBannerMsg('已更新最新盘中与收盘行情');
      } else {
        setBannerMsg('刷新过于频繁，已返回最近缓存快照');
      }
    } catch (e) {
      setBannerMsg(e instanceof Error ? e.message : '实时刷新失败，请稍后重试');
    } finally {
      setRefreshing(false);
    }
  };

  const scrollToModule = (key: string) => {
    const el = document.getElementById(`radar-${key}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const renderModule = (mod: RadarModuleConfig, idx: number) => {
    const indexLabel = `${String(idx + 1).padStart(2, '0')} / ${mod.key.toUpperCase()}`;
    const health = data?.health?.[mod.key];
    switch (mod.key) {
      case 'regime':
        return (
          <RegimeMatrixSection
            key={mod.key}
            indexLabel={indexLabel}
            title={mod.title}
            subtitle={mod.subtitle}
            data={data?.regime}
            health={health}
          />
        );
      case 'dual':
        return (
          <DualMomentumSection
            key={mod.key}
            indexLabel={indexLabel}
            title={mod.title}
            subtitle={mod.subtitle}
            data={data?.dual}
            health={health}
          />
        );
      case 'ratio':
        return (
          <RatioThermometerSection
            key={mod.key}
            indexLabel={indexLabel}
            title={mod.title}
            subtitle={mod.subtitle}
            data={data?.ratio}
            health={health}
          />
        );
      case 'sg':
        return (
          <EquityBondSpreadSection
            key={mod.key}
            indexLabel={indexLabel}
            title={mod.title}
            subtitle={mod.subtitle}
            data={data?.sg}
            health={health}
          />
        );
      case 'div_channel':
        return (
          <DivChannelSection
            key={mod.key}
            indexLabel={indexLabel}
            title={mod.title}
            subtitle={mod.subtitle}
            data={data?.divChannel}
            health={health}
          />
        );
      case 'fed':
        return (
          <FedCycleSection
            key={mod.key}
            indexLabel={indexLabel}
            title={mod.title}
            subtitle={mod.subtitle}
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
      <div className="mx-auto max-w-[1280px] border-x border-line-subtle px-4 py-10 sm:px-8">
        <div className="space-y-6">
          <Skeleton className="h-24 w-full" />
          <div className="grid gap-4 md:grid-cols-3">
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  const modules = data?.modules ?? [];

  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      {/* Observatory Telemetry Hero */}
      <header className="border-b border-line-subtle px-4 py-8 sm:px-8 sm:py-10">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-ink-dim">
              <RadarIcon className="h-3.5 w-3.5 text-accent" />
              <span>MACRO &amp; QUANT OBSERVATORY</span>
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              {data?.meta?.title || '市场雷达'}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              {data?.meta?.subtitle || '跨市场牛熊周期 · 双动量低波轮动 · 红利估值与股债温度计 · 美联储利率周期'}
            </p>
          </div>

          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 font-mono text-xs text-ink-muted">
                <Clock className="h-3.5 w-3.5 text-ink-dim" />
                同步 {formatSyncTime(data?.lastUpdated)}
              </span>
              <button
                type="button"
                disabled={refreshing || cooldown > 0}
                onClick={handleLiveRefresh}
                className="inline-flex items-center gap-1.5 border border-line-strong bg-surface px-3.5 py-1.5 font-mono text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-55"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                {refreshing ? '刷新中…' : cooldown > 0 ? `冷却 ${cooldown}s` : '刷新实时行情'}
              </button>
            </div>
            {bannerMsg && (
              <span className="font-mono text-[11px] text-ink-muted">{bannerMsg}</span>
            )}
          </div>
        </div>

        {/* High-signal Telemetry Strip */}
        {data && (
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <div className="border border-line bg-surface p-3.5">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-ink-dim">
                跨市场状态分布
              </div>
              {data.regime ? (
                <div className="mt-1.5 flex items-baseline gap-3 font-mono text-sm">
                  <span className="font-semibold text-gain">牛 {data.regime.bull}</span>
                  <span className="text-status-limited">震荡 {data.regime.range}</span>
                  <span className="font-semibold text-loss">熊 {data.regime.bear}</span>
                </div>
              ) : (
                <div className="mt-1.5 font-mono text-xs text-ink-dim">同步中…</div>
              )}
            </div>

            <div className="border border-line bg-surface p-3.5">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-ink-dim">
                双动量当前信号
              </div>
              {data.dual ? (
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-ink">
                    {data.dual.targetName}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-ink-muted">
                    {data.dual.advice.type} · 仓位 {Math.round(data.dual.blend.curW * 100)}%
                  </span>
                </div>
              ) : (
                <div className="mt-1.5 font-mono text-xs text-ink-dim">同步中…</div>
              )}
            </div>

            <div className="border border-line bg-surface p-3.5">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-ink-dim">
                美联储联邦基金利率
              </div>
              {data.fed ? (
                <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono text-sm">
                  <span className="font-semibold text-ink">{data.fed.range}</span>
                  <span className="text-xs text-ink-muted">
                    {data.fed.nextMeeting ? `FOMC ${data.fed.nextMeeting}` : data.fed.current.type}
                  </span>
                </div>
              ) : (
                <div className="mt-1.5 font-mono text-xs text-ink-dim">同步中…</div>
              )}
            </div>
          </div>
        )}

        {/* Quick Section Anchor Dock */}
        {modules.length > 0 && (
          <nav
            aria-label="雷达模块导航"
            className="mt-6 flex flex-wrap items-center gap-2 border-t border-line-subtle pt-4"
          >
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-dim">
              <Compass className="h-3.5 w-3.5" /> 快速定位
            </span>
            {modules.map((m, idx) => (
              <button
                key={m.key}
                type="button"
                onClick={() => scrollToModule(m.key)}
                className="border border-line bg-surface px-2.5 py-1 font-mono text-xs text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
              >
                {String(idx + 1).padStart(2, '0')} {m.title}
              </button>
            ))}
          </nav>
        )}
      </header>

      {error && (
        <div className="mx-4 mt-6 border border-danger-border bg-danger-bg px-4 py-3 text-xs text-danger sm:mx-8">
          {error}
        </div>
      )}

      {modules.length === 0 ? (
        <div className="px-4 py-16 text-center font-mono text-sm text-ink-muted sm:px-8">
          当前没有启用的雷达模块，请在管理后台「市场雷达」面板开启。
        </div>
      ) : (
        <div>{modules.map((mod, idx) => renderModule(mod, idx))}</div>
      )}

      {/* Unified Disclaimer Footer */}
      <footer className="px-4 py-6 font-mono text-[11px] leading-relaxed text-ink-dim sm:px-8">
        {data?.meta?.disclaimer ||
          '公开市场数据由服务端定时抓取并缓存，仅供研究与观测，不构成任何投资建议。'}
      </footer>
    </div>
  );
}
