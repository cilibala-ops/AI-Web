import { useSearchParams } from 'react-router-dom';
import { ChartSpline, Globe2, Layers3 } from 'lucide-react';
import { LiquidGlassStudio } from '../components/lab/LiquidGlassStudio';
import { VisitorGlobe } from '../components/lab/VisitorGlobe';
import { NdxTimeMachine } from '../components/lab/NdxTimeMachine';
import '../components/lab/lab.css';

const tabs = [
  { id: 'globe', title: '访客星球', icon: Globe2, panel: VisitorGlobe },
  { id: 'ndx', title: '纳指时光机', icon: ChartSpline, panel: NdxTimeMachine },
  { id: 'glass', title: '液态玻璃', icon: Layers3, panel: LiquidGlassStudio },
];

export default function LabPage() {
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(t => t.id === params.get('tab')) ?? tabs[0];
  const Panel = tab.panel;
  return (
    <div className="lab mx-auto max-w-[1280px] border-x border-line-subtle px-4 py-6 sm:p-8 lg:p-10">
      <header className="mb-7 flex flex-wrap items-center justify-between gap-5 border-b border-line pb-6">
        <h1 className="flex items-baseline gap-4 text-2xl font-semibold tracking-wider sm:text-3xl">实验室
          <span className="font-mono text-[11px] font-normal tracking-[.22em] text-ink-muted">OBSERVATORY LAB</span>
        </h1>
        <nav aria-label="实验项目" className="flex w-full rounded-xl border border-line bg-surface-2 p-1 sm:w-auto">
          {tabs.map(({ id, title, icon: Icon }) => (
            <button key={id} aria-current={tab.id === id ? 'page' : undefined}
              className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1 py-2.5 text-xs transition-colors sm:gap-2 sm:px-5 sm:text-sm ${tab.id === id ? 'bg-accent text-accent-ink' : 'text-ink-muted hover:text-ink'}`}
              onClick={() => setParams(prev => { prev.set('tab', id); return prev; })}>
              <Icon size={15} />{title}
            </button>
          ))}
        </nav>
      </header>
      <Panel />
    </div>
  );
}
