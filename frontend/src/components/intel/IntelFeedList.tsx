import { ArrowUpRight, CheckCircle2, Circle, Star } from 'lucide-react';
import { articleUrl, categoryLabel, formatIntelTime, type IntelRow } from '../../lib/intelState';

export function IntelFeedList({
  items,
  readIds,
  savedIds,
  onRead,
  onSave,
}: {
  items: IntelRow[];
  readIds: Set<string>;
  savedIds: Set<string>;
  onRead: (id: string, read: boolean) => void;
  onSave: (item: IntelRow) => void;
}) {
  return (
    <ul aria-label="精选条目">
      {items.map((item) => {
        const read = readIds.has(item.id);
        const saved = savedIds.has(item.id);
        const full = 'summary' in item ? item : null;
        const title = item.titleZh || item.title;
        const category = categoryLabel(item.category);
        const readLabel = read ? '标为未读' : '标为已读';
        const saveLabel = saved ? '移出稍后阅读' : '加入稍后阅读';
        return (
          <li
            key={item.id}
            className="intel-inset flex items-start gap-2 border-b border-line-subtle py-4 transition-colors hover:bg-surface/40 sm:gap-6"
          >
            <div className={'min-w-0 flex-1 ' + (read ? 'opacity-60' : '')}>
              <h3 className="text-[15px] font-semibold leading-6 sm:text-base">
                <a
                  href={articleUrl(item.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onRead(item.id, true)}
                  onAuxClick={(event) => {
                    if (event.button === 1) onRead(item.id, true);
                  }}
                  className="hover:underline underline-offset-4"
                >
                  {title}
                  <ArrowUpRight aria-hidden="true" size={14} className="ml-1 inline text-ink-dim" />
                </a>
              </h3>
              {title !== item.title && (
                <p className="mt-1 text-xs leading-5 text-ink-dim">{item.title}</p>
              )}
              {full?.summary && ![title, item.title].includes(full.summary.trim()) && (
                <p className="mt-1 line-clamp-2 max-w-4xl text-sm leading-6 text-ink-muted">
                  {full.summary}
                </p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-dim">
                <span className="rounded border border-line px-1.5 py-0.5 text-ink-muted">
                  {category}
                </span>
                {item.sourceName !== category && <span>{item.sourceName}</span>}
                {item.metricLabel && (
                  <span className="text-balance font-mono tabular-nums">{item.metricLabel}</span>
                )}
                {full?.important && <span className="font-medium text-status-limited">重要</span>}
                {full?.matchedKeywords?.map((word) => (
                  <span key={word} className="bg-accent-soft px-1.5 py-0.5 text-ink-muted">
                    {word}
                  </span>
                ))}
                <time
                  className="font-mono tabular-nums"
                  dateTime={full ? full.publishedAt || full.fetchedAt : item.dateKey}
                >
                  {full ? formatIntelTime(full.publishedAt || full.fetchedAt) : item.dateKey}
                </time>
              </div>
            </div>
            <div className="flex shrink-0 flex-col-reverse text-ink-dim sm:flex-row">
              <button
                type="button"
                className="intel-action"
                aria-pressed={read}
                title={readLabel}
                aria-label={readLabel + '，' + title}
                onClick={() => onRead(item.id, !read)}
              >
                {read ? <CheckCircle2 size={17} /> : <Circle size={16} />}
              </button>
              <button
                type="button"
                className="intel-action"
                aria-pressed={saved}
                title={saveLabel}
                aria-label={saveLabel + '，' + title}
                onClick={() => onSave(item)}
              >
                <Star size={18} className={saved ? 'fill-current text-status-limited' : ''} />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
