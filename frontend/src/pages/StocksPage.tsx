import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Network, Landmark, ScanSearch } from 'lucide-react';
import { isWormholeTheme, useTheme } from '../lib/theme';
import { Superinvestor13F } from '../components/stocks/Superinvestor13F';
import { SupplyChainMap } from '../components/stocks/SupplyChainMap';
import { StockXRay } from '../components/stocks/StockXRay';
import '../components/stocks/stocks.css';

const tabs = [
  { id: '13f', label: '大佬 13F 持仓', icon: Landmark, panel: Superinvestor13F },
  { id: 'chain', label: '产业链传导 & 财报日历', icon: Network, panel: SupplyChainMap },
  { id: 'xray', label: '个股 X 光机', icon: ScanSearch, panel: StockXRay },
];

export function StocksPage() {
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(t => t.id === params.get('tab')) ?? tabs[0];
  const Panel = tab.panel;
  const { themeId } = useTheme();
  const pill = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const indicator = pill.current;
    const active = indicator?.parentElement?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!indicator || !active) return;
    const sync = () => {
      indicator.style.transform = `translateX(${active.offsetLeft}px)`;
      indicator.style.width = `${active.offsetWidth}px`;
      indicator.dataset.ready = 'true';
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(active);
    return () => observer.disconnect();
  }, [themeId, tab]);

  return (
    <div className="stocks mx-auto max-w-[1280px] border-x border-line-subtle text-ink tabular-nums">
      <header className="flex flex-col justify-between gap-6 border-b border-line px-4 py-8 sm:px-10 sm:py-10 lg:flex-row lg:items-end">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs tracking-[.16em] text-ink-muted">
            <span className="h-px w-7 bg-accent" /> 观测站 · EQUITY RESEARCH
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">个股研报</h1>
          <p className="mt-2 text-sm text-ink-muted">追踪机构调仓与产业链联动，透视个股财报与估值。</p>
        </div>
        <nav aria-label="研报模块" className="wormhole-segmented relative inline-flex w-fit max-w-full rounded-full border border-line p-1 text-xs">
          {isWormholeTheme(themeId) && <span ref={pill} aria-hidden="true" className="wormhole-segmented-pill" />}
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} aria-pressed={tab.id === id} onClick={() => setParams(prev => {
              prev.set('tab', id);
              if (id !== 'xray') { prev.delete('symbol'); prev.delete('peers'); }
              return prev;
            })}
              className={`relative flex items-center justify-center gap-2 rounded-full px-2 py-2.5 transition-colors sm:px-3 sm:text-sm xl:px-5 ${tab.id === id ? 'bg-accent font-semibold text-accent-ink' : 'text-ink-muted hover:text-ink'}`}>
              <Icon size={16} aria-hidden className="hidden sm:block" />{label}
            </button>
          ))}
        </nav>
      </header>
      <div className="px-4 py-7 sm:p-10"><Panel /></div>
    </div>
  );
}
