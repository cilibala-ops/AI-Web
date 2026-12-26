import type {
  ETFChartRange,
  ETFScopeFilter,
  ETFShareChartPoint,
  ETFSortKey,
  PublicETFItem,
} from '../../lib/etfTypes';

export const CHART_RANGE_DAYS: Record<ETFChartRange, number> = {
  '3m': 60,
  '6m': 125,
  '1y': 250,
};

export const CHART_RANGE_LABELS: Record<ETFChartRange, string> = {
  '3m': '近 3 月',
  '6m': '近 6 月',
  '1y': '近 1 年',
};

export interface RebasedSharePoint extends ETFShareChartPoint {
  rebasedIndex: number;
  indexDayDelta: number;
}

/**
 * Slices daily share points to the chosen trading-day range and rebases the
 * chain-linked position-adding index to 100 at the first trading day of the window.
 */
export function sliceAndRebaseShareSeries(
  points: readonly ETFShareChartPoint[],
  range: ETFChartRange
): RebasedSharePoint[] {
  if (!points.length) return [];
  const limit = CHART_RANGE_DAYS[range] ?? 60;
  const sliced = points.length > limit ? points.slice(points.length - limit) : [...points];
  const out: RebasedSharePoint[] = [];
  let idx = 100;
  for (let i = 0; i < sliced.length; i++) {
    const pt = sliced[i];
    if (i === 0) {
      out.push({
        ...pt,
        rebasedIndex: 100,
        indexDayDelta: 0,
      });
      continue;
    }
    const prevIdx = idx;
    const rate = Number.isFinite(pt.dailyRate) ? pt.dailyRate : 0;
    idx = prevIdx * (1 + rate);
    out.push({
      ...pt,
      rebasedIndex: Math.round(idx * 100) / 100,
      indexDayDelta: Math.round((idx - prevIdx) * 100) / 100,
    });
  }
  return out;
}

/**
 * Filters and sorts ETF items while preserving core-before-watch grouping when in default order.
 */
export function filterAndSortETFs(
  items: readonly PublicETFItem[],
  options: {
    scope: ETFScopeFilter;
    query: string;
    sortKey: ETFSortKey;
  }
): { core: PublicETFItem[]; watch: PublicETFItem[] } {
  const q = options.query.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (options.scope === 'core' && item.group !== 'core') return false;
    if (options.scope === 'watch' && item.group !== 'watch') return false;
    if (!q) return true;
    return (
      item.code.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      item.indexName.toLowerCase().includes(q)
    );
  });

  const compare = (a: PublicETFItem, b: PublicETFItem): number => {
    switch (options.sortKey) {
      case 'turnover':
        return b.turnoverYi - a.turnoverYi || b.scaleYi - a.scaleYi;
      case 'ratio':
        return b.ratio - a.ratio || b.turnoverYi - a.turnoverYi;
      case 'netBuy':
        return b.activeNetBuyYi - a.activeNetBuyYi || b.turnoverYi - a.turnoverYi;
      case 'scale':
        return b.scaleYi - a.scaleYi || b.turnoverYi - a.turnoverYi;
      default: {
        const ha = a.huijinSharesYi ?? -1;
        const hb = b.huijinSharesYi ?? -1;
        if (ha !== hb) return hb - ha;
        return b.scaleYi - a.scaleYi;
      }
    }
  };

  const core = filtered.filter((it) => it.group === 'core').sort(compare);
  const watch = filtered.filter((it) => it.group === 'watch').sort(compare);
  return { core, watch };
}

export function ratioBarPercent(ratio: number, cap = 2.5): number {
  if (!Number.isFinite(ratio) || ratio <= 0 || cap <= 0) return 0;
  return Math.max(0, Math.min(100, (ratio / cap) * 100));
}

export function formatSignedYi(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v > 0.0005 ? '+' : '';
  return `${sign}${v.toFixed(digits)} 亿`;
}

export function formatSignedPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v > 0.0005 ? '+' : '';
  return `${sign}${v.toFixed(digits)}%`;
}

export function formatShortDate(dateStr?: string): string {
  if (!dateStr || dateStr.length < 10) return '';
  return dateStr.slice(5, 10);
}

export function formatChartMonth(dateStr: string): string {
  if (!dateStr || dateStr.length < 7) return dateStr;
  return `${dateStr.slice(2, 4)}/${dateStr.slice(5, 7)}`;
}

export function formatChartAxisDate(dateStr: string, spanDays: number): string {
  if (!dateStr || dateStr.length < 10) return dateStr;
  if (spanDays > 160) {
    return `${dateStr.slice(2, 4)}/${dateStr.slice(5, 7)}`;
  }
  return dateStr.slice(5, 10);
}

export function formatDateSpan(firstDate: string, lastDate: string): string {
  if (!firstDate || !lastDate) return '';
  if (firstDate.slice(0, 4) === lastDate.slice(0, 4) && lastDate.length >= 10) {
    return `${firstDate} ~ ${lastDate.slice(5, 10)}`;
  }
  return `${firstDate} ~ ${lastDate}`;
}

export function formatAxisNumber(v: number): string {
  if (!Number.isFinite(v)) return '0';
  if (Math.abs(v - Math.round(v)) < 1e-6) return String(Math.round(v));
  return v.toFixed(1);
}

export function formatSyncTimestamp(iso?: string): string {
  if (!iso) return '等待同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
