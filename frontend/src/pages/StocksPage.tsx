import { Landmark, Network, ScanSearch } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { SegmentedNav } from '../components/layout/SegmentedNav';
import { StockXRay } from '../components/stocks/StockXRay';
import { Superinvestor13F } from '../components/stocks/Superinvestor13F';
import { SupplyChainMap } from '../components/stocks/SupplyChainMap';
import { prefetchStocksTab } from '../lib/routePrefetch';
import { isWormholeTheme, useTheme } from '../lib/theme';
import '../components/stocks/stocks.css';

const tabs = [
  {
    id: '13f',
    label: '大佬 13F 持仓',
    mobileLabel: '13F 持仓',
    icon: Landmark,
    panel: Superinvestor13F,
  },
  {
    id: 'chain',
    label: '产业链传导 & 财报日历',
    mobileLabel: '产业链·财报',
    icon: Network,
    panel: SupplyChainMap,
  },
  {
    id: 'xray',
    label: '个股 X 光机',
    mobileLabel: '个股 X 光机',
    icon: ScanSearch,
    panel: StockXRay,
  },
];

export function StocksPage() {
  const [params, setParams] = useSearchParams();
  const tab = tabs.find((t) => t.id === params.get('tab')) ?? tabs[0];
  const Panel = tab.panel;
  const { themeId } = useTheme();
  const wormhole = isWormholeTheme(themeId);

  return (
    <div className="stocks mx-auto max-w-[1280px] border-x border-line-subtle text-ink tabular-nums">
      <header className="relative overflow-hidden border-b border-line px-6 py-10 sm:px-10 sm:py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-36 -top-36 h-96 w-96 rounded-full opacity-[0.08]"
          style={{
            background: 'radial-gradient(circle, var(--accent) 0%, transparent 70%)',
          }}
        />
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 font-mono text-xs tracking-[0.18em] text-ink-muted">
              <span
                className={
                  wormhole ? 'wormhole-live-dot' : 'h-1.5 w-1.5 rounded-full bg-status-open'
                }
              />
              跨市场个股研报台 · 自动定时同步
            </div>
            <h1 className="mt-4 text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
              个股研报
            </h1>
            <p className="mt-2.5 max-w-2xl text-xs leading-relaxed text-ink-muted sm:text-[13px]">
              追踪机构调仓与产业链联动，透视个股财报与估值。
            </p>
          </div>
          <SegmentedNav label="研报模块" activeId={tab.id}>
            {tabs.map(({ id, label, mobileLabel, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab.id === id}
                onPointerEnter={() => prefetchStocksTab(id)}
                onFocus={() => prefetchStocksTab(id)}
                onClick={() =>
                  setParams((prev) => {
                    const next = new URLSearchParams(prev);
                    next.set('tab', id);
                    if (id !== 'xray') {
                      next.delete('symbol');
                      next.delete('peers');
                    }
                    return next;
                  })
                }
                className={`relative z-[1] flex items-center justify-center gap-1.5 whitespace-nowrap px-2.5 py-2 text-xs transition-colors sm:px-4 ${
                  tab.id === id
                    ? 'bg-accent font-semibold text-accent-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Icon size={15} aria-hidden="true" className="hidden sm:block" />
                <span className="sm:hidden">{mobileLabel}</span>
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </SegmentedNav>
        </div>
      </header>
      <div className="px-6 py-8 sm:px-10 sm:py-10">
        <Panel />
      </div>
    </div>
  );
}
