import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EtfMethodologyFooter } from '../components/etf/EtfMethodologyFooter';
import { EtfPoolTable } from '../components/etf/EtfPoolTable';
import { EtfShareCharts } from '../components/etf/EtfShareCharts';
import { EtfVerdictHero } from '../components/etf/EtfVerdictHero';
import { formatSyncTimestamp } from '../components/etf/etfMath';
import '../components/etf/etf.css';
import { CooldownTicker } from '../components/layout/CooldownTicker';
import { FloatingToc, type TocItem } from '../components/layout/FloatingToc';
import { PageSkeleton } from '../components/layout/MotionPrimitives';
import { etfApi } from '../lib/etfApi';
import type { ETFPublicDashboard } from '../lib/etfTypes';
import { isWormholeTheme, useTheme } from '../lib/theme';

const ETF_TOC_ITEMS: readonly TocItem[] = [
  { key: 'etf-verdict', label: '今日信号研判' },
  { key: 'etf-charts', label: '份额变动与加仓指数' },
  { key: 'etf-pool', label: '宽基 ETF 跟踪池' },
  { key: 'etf-notes', label: '口径与合规说明' },
];

function marketDotClass(state: ETFPublicDashboard['marketState'], wormhole: boolean): string {
  if (state === 'live') {
    return wormhole ? 'wormhole-live-dot' : 'etf-live-pulse h-2 w-2 rounded-full bg-status-open';
  }
  if (state === 'lunch' || state === 'preopen') {
    return 'h-2 w-2 rounded-full bg-status-limited';
  }
  return 'h-2 w-2 rounded-full bg-ink-dim';
}

export function EtfPage() {
  const { themeId } = useTheme();
  const wormhole = isWormholeTheme(themeId);
  const [initial] = useState<ETFPublicDashboard | null>(() => etfApi.readCached());
  const [data, setData] = useState<ETFPublicDashboard | null>(initial);
  const [loading, setLoading] = useState(() => initial === null);
  const [refreshing, setRefreshing] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(() =>
    initial?.cooldownRemaining ? Date.now() + initial.cooldownRemaining * 1000 : 0
  );
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [bannerMsg, setBannerMsg] = useState('');
  const [error, setError] = useState('');
  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadDashboard = useCallback(async (silent = false) => {
    const seq = ++reqSeqRef.current;
    try {
      const expectedGen = etfApi.generation();
      const res = await etfApi.getDashboard({ silent });
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      if (etfApi.generation() !== expectedGen) return;
      setData(res);
      setCooldownUntil(res.cooldownRemaining ? Date.now() + res.cooldownRemaining * 1000 : 0);
      setError('');
    } catch (e) {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setError(e instanceof Error ? e.message : '汪汪队 ETF 数据加载失败');
      }
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadDashboard(Boolean(initial));
  }, [loadDashboard, initial]);

  // Visibility-aware background polling during live trading hours (uses ETag 304).
  useEffect(() => {
    if (!autoRefresh || data?.marketState !== 'live') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadDashboard(true);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, data?.marketState, loadDashboard]);

  const handleLiveRefresh = async () => {
    if (refreshing || Date.now() < cooldownUntil) return;
    const seq = ++reqSeqRef.current;
    setRefreshing(true);
    setBannerMsg('');
    try {
      const res = await etfApi.refreshLive();
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setData(res.dashboard);
      setCooldownUntil(Date.now() + (res.dashboard.cooldownRemaining || 15) * 1000);
      if (res.warning) {
        setBannerMsg(res.warning);
      } else if (res.executed) {
        setBannerMsg('已更新最新实时行情与同时点倍数');
      } else {
        setBannerMsg('短冷却内命中最近快照，数据已是最新');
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

  if (loading && !data) {
    return <PageSkeleton />;
  }

  if (error && !data) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-[1280px] items-center justify-center border-x border-line-subtle px-6 py-16">
        <div className="w-full max-w-md rounded-xl border border-line bg-surface p-8 text-center">
          <div className="font-mono text-xs tracking-[0.18em] text-ink-dim">数据加载受阻</div>
          <h2 className="mt-2 text-lg font-semibold text-ink">暂时无法读取汪汪队 ETF 看板</h2>
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">{error}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadDashboard(false);
            }}
            className="mt-6 inline-flex items-center justify-center rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
          >
            重新加载
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const isIntraday = data.marketState === 'live' || data.marketState === 'lunch';

  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      {/* Editorial Hero Header — aligned with RadarPage & FundsPage */}
      <header className="relative overflow-hidden border-b border-line px-6 py-10 sm:px-10 sm:py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-36 -top-36 h-96 w-96 rounded-full opacity-[0.08]"
          style={{
            background: 'radial-gradient(circle, var(--accent) 0%, transparent 70%)',
          }}
        />
        <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 font-mono text-xs tracking-[0.12em] text-ink-muted">
              <span className={marketDotClass(data.marketState, wormhole)} />
              <span>{data.marketLabel}</span>
            </div>
            <h1 className="mt-4 text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
              汪汪队 ETF 跟踪器
            </h1>
            <p className="mt-2.5 max-w-2xl text-xs leading-relaxed text-ink-muted sm:text-[13px]">
              今日国家队上班了吗 · A 股宽基 ETF 成交额同时点对齐、主动净买入与场内份额动态追踪
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-stretch gap-2.5">
            <CooldownTicker untilMs={cooldownUntil}>
              {(cooldown) => (
                <button
                  type="button"
                  disabled={refreshing || cooldown > 0}
                  onClick={handleLiveRefresh}
                  className="etf-hero-action group inline-flex items-center gap-3 rounded-xl border border-line bg-surface/80 px-3.5 py-2.5 text-left transition-all hover:border-accent/50 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent-soft text-accent transition-transform duration-200 group-hover:scale-105">
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="font-mono text-xs tracking-[0.12em] text-ink-dim">
                      盘中行情 · 手动触发
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-ink transition-colors group-hover:text-accent">
                      {refreshing
                        ? '正在刷新…'
                        : cooldown > 0
                          ? `冷却 ${cooldown} 秒`
                          : '刷新实时行情'}
                    </span>
                  </span>
                </button>
              )}
            </CooldownTicker>

            <div className="flex shrink-0 flex-col justify-center gap-1 rounded-xl border border-line bg-surface/80 px-4 py-2.5 sm:items-end">
              <span className="font-mono text-xs tracking-[0.12em] text-ink-dim">
                快照 {data.tradeDateLabel || data.tradeDate}
              </span>
              <span className="font-mono text-xs font-medium tabular-nums text-ink">
                基线同步 {formatSyncTimestamp(data.baselineUpdatedAt || data.liveUpdatedAt)}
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

      <EtfVerdictHero data={data} />

      <EtfShareCharts charts={data.shareCharts} />

      <EtfPoolTable
        items={data.items}
        coreSummary={data.coreSummary}
        ratioLabel={data.verdict.ratioLabel}
        isIntraday={isIntraday}
        strongRatio={data.thresholds.strongRatio}
        midRatio={data.thresholds.midRatio}
        quoteTime={data.quoteTime}
        autoRefresh={autoRefresh}
        onToggleAutoRefresh={setAutoRefresh}
        refreshing={refreshing}
        cooldownUntil={cooldownUntil}
        onRefresh={handleLiveRefresh}
      />

      <EtfMethodologyFooter
        strongRatio={data.thresholds.strongRatio}
        midRatio={data.thresholds.midRatio}
      />

      <FloatingToc items={ETF_TOC_ITEMS} ariaLabel="汪汪队 ETF 看板目录" />
    </div>
  );
}
