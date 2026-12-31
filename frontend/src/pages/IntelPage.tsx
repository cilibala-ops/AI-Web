import { Newspaper } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IntelBriefingCard } from '../components/intel/IntelBriefingCard';
import { IntelFeedList } from '../components/intel/IntelFeedList';
import { type IntelTab, IntelToolbar } from '../components/intel/IntelToolbar';
import { PageSkeleton, Reveal, Skeleton } from '../components/layout/MotionPrimitives';
import { pillButton } from '../components/layout/pillButton';
import { intelApi, isIntelPayload } from '../lib/intelApi';
import {
  addReadIds,
  filterIntelItems,
  formatIntelTime,
  type IntelRow,
  loadReadIds,
  loadSavedItems,
  sourceStatus,
  storeReadIds,
  storeSavedItems,
  toggleSavedItem,
} from '../lib/intelState';
import '../components/intel/intel.css';

export function IntelPage() {
  const [data, setData] = useState(intelApi.readCached);
  const [loading, setLoading] = useState(true);
  const [failedDate, setFailedDate] = useState<string | null>(null);
  const [tab, setTab] = useState<IntelTab>('all');
  const [query, setQuery] = useState('');
  const [hideRead, setHideRead] = useState(false);
  const [reads, setReads] = useState(loadReadIds);
  const [saved, setSaved] = useState(loadSavedItems);
  const [storageError, setStorageError] = useState(false);
  const reqSeqRef = useRef(0);
  const mountedRef = useRef(false);

  // Keep the displayed date and its rows together until the next issue arrives.
  const load = useCallback(async (date = '', force = false) => {
    const seq = ++reqSeqRef.current;
    const current = () => mountedRef.current && seq === reqSeqRef.current;
    setFailedDate(null);
    setLoading(true);
    try {
      const next = await (date
        ? intelApi.getByDate(date, { force })
        : intelApi.getLatest({ force, silent: !force }));
      if (!current()) return;
      if (!isIntelPayload(next)) throw new Error();
      setData(next);
    } catch {
      if (current()) setFailedDate(date);
    } finally {
      if (current()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      ++reqSeqRef.current;
    };
  }, [load]);

  function updateReads(next: string[]) {
    setReads(next);
    if (!storeReadIds(next)) setStorageError(true);
  }
  function mark(id: string, read = true) {
    updateReads(read ? addReadIds(reads, [id]) : reads.filter((value) => value !== id));
  }
  function save(item: IntelRow) {
    const next = toggleSavedItem(saved, item);
    setSaved(next);
    if (!storeSavedItems(next)) setStorageError(true);
  }

  if (!data && loading && !saved.length) return <PageSkeleton />;
  const items = data?.items ?? [];
  const readIds = new Set(reads);
  const readCount = items.filter((item) => readIds.has(item.id)).length;
  const rows = filterIntelItems<IntelRow>(tab === 'saved' ? saved : items, {
    category: tab === 'saved' ? 'all' : tab,
    query,
    hideRead,
    readIds,
  });
  const latestDate = data?.availableDates[0] || data?.date;
  const emptyText =
    tab === 'saved' && !saved.length
      ? '点亮条目旁的星标，跨日期保留想读的原文。'
      : tab !== 'saved' && !items.length
        ? failedDate !== null
          ? '早报暂时不可用。'
          : '本期情报正在整理，首次同步后将在这里展示。'
        : hideRead
          ? '没有符合条件的未读情报。'
          : '没有找到相关情报，试试其他分类或关键词。';

  return (
    <div className="intel-page mx-auto max-w-[1280px] overflow-hidden border-x border-line-subtle text-ink">
      <header className="intel-inset flex flex-wrap items-end justify-between gap-5 border-b border-line-subtle py-7 sm:py-9">
        <div>
          <div className="flex items-center gap-2 text-xs tracking-[0.16em] text-ink-dim">
            <Newspaper size={15} />
            极简精编晨报
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">每日情报</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            科技开源、AI 前沿与财经重磅，{items.length > 20 ? '本期精选 ' : '每天精选 '}
            <span className="font-mono tabular-nums">{items.length > 20 ? items.length : 20}</span>
            {items.length > 20 ? ' 条。' : ' 条内，两分钟刷完。'}
          </p>
        </div>
        {data && (
          <div className="space-y-2 text-xs text-ink-muted sm:text-right">
            <div className="flex items-center gap-4 font-mono tabular-nums sm:justify-end">
              <span>
                本期 <strong className="text-lg text-ink">{items.length}</strong> 条
              </span>
              <span>
                已读 {readCount}/{items.length}
              </span>
              <progress
                aria-label="本期阅读进度"
                value={readCount}
                max={items.length || 1}
                className="h-1 w-16"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <span className="mr-2 font-mono tabular-nums">
                {data.lastSyncAt ? '最近同步 ' + formatIntelTime(data.lastSyncAt) : '等待同步'}
              </span>
              数据源
              {data.sources.map((src) => {
                const { label, color } = sourceStatus(src);
                const info = src.name + ' · ' + label;
                return (
                  <span key={src.id} title={info} className={'size-2 rounded-full ' + color}>
                    <span className="sr-only">{info}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </header>
      {failedDate !== null && (
        <div
          role="alert"
          className="intel-inset flex items-center justify-between gap-3 border-b border-line-subtle py-3 text-sm text-danger"
        >
          <span>
            {failedDate && <span className="font-mono tabular-nums">{failedDate} </span>}
            早报加载失败{data && '，已保留当前内容'}。
          </span>
          <button
            type="button"
            className={pillButton() + ' shrink-0'}
            onClick={() => void load(failedDate, true)}
          >
            重试
          </button>
        </div>
      )}
      {storageError && (
        <p role="alert" className="intel-inset py-2 text-xs text-status-limited">
          浏览器未能保存阅读记录，本次更改仅在当前页面有效。
        </p>
      )}
      {data && (
        <Reveal>
          <IntelBriefingCard
            data={data}
            onRead={mark}
            onDate={(date) => {
              if (tab === 'saved') setTab('all');
              void load(date === latestDate ? '' : date);
            }}
          />
        </Reveal>
      )}
      <IntelToolbar
        tab={tab}
        onTab={setTab}
        total={items.length}
        savedCount={saved.length}
        query={query}
        onQuery={setQuery}
        hideRead={hideRead}
        onHideRead={() => setHideRead(!hideRead)}
        hasUnread={rows.some((row) => !readIds.has(row.id))}
        onMarkAll={() =>
          updateReads(
            addReadIds(
              reads,
              rows.map((row) => row.id)
            )
          )
        }
      />
      {loading && <Skeleton className="h-1 w-full" />}
      {rows.length ? (
        <IntelFeedList
          items={rows}
          readIds={readIds}
          savedIds={new Set(saved.map((item) => item.id))}
          onRead={mark}
          onSave={save}
        />
      ) : (
        <p className="intel-inset border-b border-line-subtle py-14 text-center text-sm text-ink-muted">
          {loading ? '正在整理早报…' : emptyText}
        </p>
      )}
      <footer className="intel-inset space-y-1 py-5 text-xs leading-5 text-ink-dim">
        {data?.sources.some((src) => src.enabled) && (
          <p>
            来源 ·{' '}
            {data.sources
              .filter((src) => src.enabled)
              .map((src) => src.name)
              .join('、')}
          </p>
        )}
        <p>每日按分类限量精选，读完即可。已读记录和稍后阅读仅保存在当前浏览器。</p>
      </footer>
    </div>
  );
}
