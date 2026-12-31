import type { IntelCategory, IntelItem, IntelPublicSource } from './intelTypes';

const READ_KEY = 'intel_read_ids_v1';
const SAVED_KEY = 'intel_saved_items_v1';
const READ_CAP = 300;
const SAVED_CAP = 100;

export const categories = ['tech', 'ai', 'finance'] as const;
export function categoryLabel(cat: IntelCategory) {
  return { tech: '科技与开源', ai: 'AI 与大模型', finance: '财经重磅' }[cat];
}

export function sourceStatus(source: IntelPublicSource) {
  if (!source.enabled) return { label: '已停用', color: 'bg-ink-dim' };
  if (source.status === 'ok') return { label: '正常', color: 'bg-status-open' };
  if (source.status === 'error') return { label: '异常', color: 'bg-danger' };
  return { label: '待同步', color: 'bg-status-limited' };
}

export type SavedIntelItem = Pick<
  IntelItem,
  'id' | 'dateKey' | 'category' | 'sourceName' | 'title' | 'titleZh' | 'url' | 'metricLabel'
> & { savedAt: string };

export type IntelRow = IntelItem | SavedIntelItem;

export function filterIntelItems<T extends IntelRow>(
  items: readonly T[],
  {
    category = 'all',
    query = '',
    hideRead = false,
    readIds = [],
  }: {
    category?: IntelCategory | 'all';
    query?: string;
    hideRead?: boolean;
    readIds?: ReadonlySet<string> | readonly string[];
  }
) {
  const read = new Set(readIds);
  const term = query.trim().toLowerCase();
  return items.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    if (hideRead && read.has(item.id)) return false;
    if (!term) return true;
    const extra = 'summary' in item ? [item.summary, ...(item.matchedKeywords ?? [])] : [];
    return [item.titleZh, item.title, item.sourceName, categoryLabel(item.category), ...extra].some(
      (field) => field?.toLowerCase().includes(term)
    );
  });
}

export function addReadIds(
  existing: readonly string[],
  incoming: readonly string[],
  cap = READ_CAP
) {
  if (cap <= 0) return [];
  const ids = new Set(existing);
  for (const id of incoming) {
    if (!id) continue;
    ids.delete(id);
    ids.add(id);
  }
  return [...ids].slice(-cap);
}

export function toggleSavedItem(
  savedList: readonly SavedIntelItem[],
  item: IntelRow,
  cap = SAVED_CAP,
  savedAt = new Date().toISOString()
) {
  if (cap <= 0) return [];
  const { id, dateKey, category, sourceName, title, titleZh, url, metricLabel } = item;
  if (savedList.some((saved) => saved.id === id))
    return savedList.filter((saved) => saved.id !== id).slice(0, cap);
  return [
    { id, dateKey, category, sourceName, title, titleZh, url, metricLabel, savedAt },
    ...savedList,
  ].slice(0, cap);
}

export function formatIntelTime(isoString: string, now = Date.now()) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  const minutes = Math.floor((now - date.getTime()) / 60000);
  if (minutes === 0) return '刚刚';
  if (minutes > 0 && minutes < 60) return minutes + ' 分钟前';
  const clock = date.toTimeString().slice(0, 5);
  if (date.toDateString() === new Date(now).toDateString()) return clock;
  return date.getMonth() + 1 + '月' + date.getDate() + '日 ' + clock;
}

export function articleUrl(url: string) {
  return /^https?:\/\//i.test(url) ? url : undefined;
}

function readList(key: string): unknown[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function persist(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadReadIds() {
  return addReadIds(
    [],
    readList(READ_KEY).filter((id): id is string => typeof id === 'string')
  );
}

export function loadSavedItems() {
  return readList(SAVED_KEY)
    .filter((entry): entry is SavedIntelItem => {
      if (!entry || typeof entry !== 'object') return false;
      const item = entry as SavedIntelItem;
      return (
        categories.includes(item.category) &&
        Boolean(item.id && articleUrl(item.url)) &&
        [
          item.id,
          item.dateKey,
          item.sourceName,
          item.title,
          item.titleZh,
          item.url,
          item.metricLabel,
          item.savedAt,
        ].every((field) => typeof field === 'string')
      );
    })
    .slice(0, SAVED_CAP);
}

export const storeReadIds = (ids: string[]) => persist(READ_KEY, ids.slice(-READ_CAP));
export const storeSavedItems = (items: SavedIntelItem[]) =>
  persist(SAVED_KEY, items.slice(0, SAVED_CAP));
