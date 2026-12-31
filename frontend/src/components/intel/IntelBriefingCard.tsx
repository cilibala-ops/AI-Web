import { ArrowUpRight, CalendarDays } from 'lucide-react';
import { articleUrl, categoryLabel } from '../../lib/intelState';
import type { IntelPublicPayload } from '../../lib/intelTypes';
import { pillButton } from '../layout/pillButton';

export function IntelBriefingCard({
  data,
  onDate,
  onRead,
}: {
  data: IntelPublicPayload;
  onDate: (date: string) => void;
  onRead: (id: string) => void;
}) {
  const { date, availableDates, briefing } = data;
  const dates = availableDates.includes(date) ? availableDates : [date, ...availableDates];
  return (
    <section
      aria-label="早报综述"
      className="intel-inset border-b border-line-subtle bg-surface/40 py-5"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3">
        <time
          dateTime={date}
          className="inline-flex items-center gap-2 font-mono text-sm font-semibold tabular-nums"
        >
          <CalendarDays size={15} />
          {date}
        </time>
        {dates.length > 1 && (
          <div className="min-w-0 overflow-hidden rounded-full sm:flex-1">
            <div className="intel-dates flex gap-1.5 overflow-x-auto" aria-label="选择早报日期">
              {dates.map((day) => (
                <button
                  key={day}
                  type="button"
                  aria-label={day}
                  aria-pressed={day === date}
                  className={pillButton(day === date) + ' shrink-0 font-mono tabular-nums'}
                  onClick={() => onDate(day)}
                >
                  {day.slice(5)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {briefing && (
        <div className="mt-5 grid items-start gap-4 lg:grid-cols-[2fr_3fr] lg:gap-10">
          <div>
            <span className="inline-flex rounded-full border border-line bg-surface/60 px-2 py-1 text-xs text-ink-muted">
              {briefing.mode === 'llm' ? '智能提炼' : '今日精选'}
            </span>
            <h2 className="mt-2 text-balance text-lg font-semibold leading-relaxed tracking-tight sm:text-xl">
              {briefing.headline}
            </h2>
          </div>
          <ul className="space-y-2 lg:border-l lg:border-line lg:pl-7">
            {briefing.highlights.slice(0, 5).map((highlight) => {
              const label = categoryLabel(highlight.category);
              const prefix = label + ' · ';
              const text = highlight.text.startsWith(prefix)
                ? highlight.text.slice(prefix.length)
                : highlight.text;
              return (
                <li key={highlight.itemId}>
                  <a
                    href={articleUrl(highlight.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => onRead(highlight.itemId)}
                    onAuxClick={(event) => {
                      if (event.button === 1) onRead(highlight.itemId);
                    }}
                    className="group flex items-baseline gap-2 text-sm leading-6 text-ink-muted hover:text-ink sm:gap-3"
                  >
                    <span className="w-21 shrink-0 whitespace-nowrap border-l-2 border-line-strong pl-2 text-xs text-ink-dim group-hover:border-accent">
                      {label}
                    </span>
                    <span className="flex-1">
                      {text}
                      <ArrowUpRight
                        aria-hidden="true"
                        size={13}
                        className="ml-1 inline text-ink-dim group-hover:text-ink"
                      />
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
