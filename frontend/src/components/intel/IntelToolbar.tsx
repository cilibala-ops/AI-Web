import { CheckCheck, EyeOff, Search } from 'lucide-react';
import { categories, categoryLabel } from '../../lib/intelState';
import type { IntelCategory } from '../../lib/intelTypes';
import { pillButton } from '../layout/pillButton';
import { SegmentedNav } from '../layout/SegmentedNav';

export type IntelTab = 'all' | IntelCategory | 'saved';

export function IntelToolbar({
  tab,
  onTab,
  total,
  savedCount,
  query,
  onQuery,
  hideRead,
  onHideRead,
  onMarkAll,
  hasUnread,
}: {
  tab: IntelTab;
  onTab: (tab: IntelTab) => void;
  total: number;
  savedCount: number;
  query: string;
  onQuery: (value: string) => void;
  hideRead: boolean;
  onHideRead: () => void;
  onMarkAll: () => void;
  hasUnread: boolean;
}) {
  const tabs = ['all', ...categories, 'saved'] as const;
  return (
    <div className="intel-inset flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-line-subtle py-4">
      <SegmentedNav label="情报分类" activeId={tab}>
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => onTab(id)}
            className={
              'relative z-[1] flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-2.5 transition-colors ' +
              (tab === id
                ? 'bg-accent font-semibold text-accent-ink'
                : 'text-ink-muted hover:text-ink')
            }
          >
            {id === 'all' ? '全部精选' : id === 'saved' ? '稍后阅读' : categoryLabel(id)}
            {(id === 'all' || id === 'saved') && (
              <span className="font-mono tabular-nums">{id === 'all' ? total : savedCount}</span>
            )}
          </button>
        ))}
      </SegmentedNav>
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <label className="relative w-full text-xs text-ink-dim sm:w-52">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
          />
          <input
            type="search"
            className="block w-full rounded-full border border-line bg-surface/60 py-2 pr-3 pl-9 text-ink outline-none focus:border-line-strong"
            aria-label="搜索情报"
            placeholder="标题、来源或关键词"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
          />
        </label>
        <button
          type="button"
          className={pillButton(hideRead)}
          aria-pressed={hideRead}
          onClick={onHideRead}
        >
          <EyeOff size={14} />
          隐藏已读
        </button>
        <button
          type="button"
          className={pillButton() + ' disabled:opacity-50'}
          title="标记当前筛选结果"
          disabled={!hasUnread}
          onClick={onMarkAll}
        >
          <CheckCheck size={14} />
          全部标为已读
        </button>
      </div>
    </div>
  );
}
