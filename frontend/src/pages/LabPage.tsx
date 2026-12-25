import { useLayoutEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChartCandlestick, ChartSpline, Globe2, Layers3 } from 'lucide-react';
import { LiquidGlassStudio } from '../components/lab/LiquidGlassStudio';
import { VisitorGlobe } from '../components/lab/VisitorGlobe';
import { KlineTrainer } from '../components/lab/KlineTrainer';
import { NdxTimeMachine } from '../components/lab/NdxTimeMachine';
import { isWormholeTheme, useTheme } from '../lib/theme';
import '../components/lab/lab.css';

const tabs = [
  { id: 'globe', title: '访客星球', icon: Globe2, panel: VisitorGlobe },
  { id: 'ndx', title: '纳指时光机', icon: ChartSpline, panel: NdxTimeMachine },
  { id: 'glass', title: '液态玻璃', icon: Layers3, panel: LiquidGlassStudio },
  { id: 'kline', title: 'K线盲测', icon: ChartCandlestick, panel: KlineTrainer },
];

export default function LabPage() {
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(t => t.id === params.get('tab')) ?? tabs[0];
  const Panel = tab.panel;
  const { themeId } = useTheme();
  const segmented = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const container = segmented.current;
    const indicator = pill.current;
    const active = container?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (!container || !indicator || !active) return;

    const sync = () => {
      indicator.style.transform = `translate3d(${active.offsetLeft}px, 0, 0)`;
      indicator.style.width = `${active.offsetWidth}px`;
      indicator.dataset.ready = 'true';
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(container);
    observer.observe(active);
    return () => observer.disconnect();
  }, [themeId, tab]);

  return (
    <div className="lab mx-auto max-w-[1280px] border-x border-line-subtle tabular-nums">
      <header className="flex flex-col justify-between gap-6 border-b border-line px-3 py-8 min-[380px]:px-6 sm:px-10 md:flex-row md:items-end">
        <div>
          <div className="font-mono text-xs tracking-[0.18em] text-ink-dim">
            观测站实验室
          </div>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
            实验室
          </h1>
          <p className="mt-2 text-xs text-ink-muted">
            探索访客足迹、纳指历史、光学效果与交易策略。
          </p>
        </div>
        <nav ref={segmented} aria-label="实验项目" className="wormhole-segmented relative inline-flex shrink-0 border border-line text-xs">
          {isWormholeTheme(themeId) && (
            <span ref={pill} aria-hidden="true" className="wormhole-segmented-pill" />
          )}
          {tabs.map(({ id, title, icon: Icon }) => (
            <button key={id} type="button" aria-pressed={tab.id === id}
              className={`relative z-[1] flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-1 py-2 transition-colors sm:px-3.5 md:flex-auto ${
                tab.id === id ? 'bg-accent font-semibold text-accent-ink' : 'text-ink-muted hover:text-ink'
              }`}
              onClick={() => setParams(prev => { prev.set('tab', id); return prev; })}>
              <Icon size={15} aria-hidden="true" className="hidden min-[480px]:block" />
              {title}
            </button>
          ))}
        </nav>
      </header>
      <div className={tab.id === 'kline' ? 'px-3 py-6 sm:p-10' : 'p-6 sm:p-10'}>
        <Panel />
      </div>
    </div>
  );
}
