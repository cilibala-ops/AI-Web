export interface TocItem {
  /** Unique item identifier (also defaults to target DOM element id) */
  key: string;
  /** Simplified Chinese display label */
  label: string;
  /** Target DOM element id; defaults to key */
  targetId?: string;
  /** Optional heading depth (2 for primary section, 3 for nested sub-heading) */
  level?: 2 | 3;
  /** Optional health/status indicator dot */
  statusTone?: 'warn' | 'error';
  /** Accessible tooltip for status indicator */
  statusTitle?: string;
}

export interface SectionTopSample {
  key: string;
  top: number;
}

export interface RailTick {
  key: string;
  active: boolean;
}

/**
 * Resolves the active section key from viewport-relative section top offsets.
 * Pure helper so scroll-spy behavior is deterministic and unit-testable.
 */
export function resolveActiveTocKey(
  samples: readonly SectionTopSample[],
  options: {
    triggerOffset?: number;
    atBottom?: boolean;
  } = {}
): string {
  if (samples.length === 0) return '';
  const triggerOffset = options.triggerOffset ?? 140;
  if (options.atBottom) {
    return samples[samples.length - 1].key;
  }

  let active = samples[0].key;
  for (const sample of samples) {
    if (sample.top <= triggerOffset) {
      active = sample.key;
    } else {
      break;
    }
  }
  return active;
}

/**
 * Computes normalized vertical scroll progress (0–100).
 */
export function computeScrollProgress(
  scrollY: number,
  viewportHeight: number,
  documentHeight: number
): number {
  const maxScroll = documentHeight - viewportHeight;
  if (!Number.isFinite(maxScroll) || maxScroll <= 0) return 0;
  const raw = (Math.max(0, scrollY) / maxScroll) * 100;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/**
 * Builds the compact right-edge tick list for the capsule rail.
 * - Keeps 1:1 ticks for concise section lists (<= maxTicks).
 * - For long hierarchical TOCs (e.g. technical notes with many h2+h3 headings),
 *   collapses rail ticks to primary (level !== 3) chapters and highlights the
 *   parent chapter when any nested sub-heading is active.
 * - Downsamples cleanly to maxTicks if primary items still exceed maxTicks.
 */
export function buildRailTicks(
  items: readonly TocItem[],
  activeKey: string,
  maxTicks = 10
): RailTick[] {
  if (items.length === 0) return [];
  const cap = Math.max(2, Math.floor(maxTicks));
  const activeIdx = Math.max(
    0,
    items.findIndex((item) => item.key === activeKey)
  );

  // Use primary chapters when mixed with nested sub-headings and total exceeds cap.
  const hasPrimary = items.some((item) => item.level !== 3);
  const hasNested = items.some((item) => item.level === 3);

  let source: { key: string; startIdx: number; endIdx: number }[];
  if (items.length > cap && hasPrimary && hasNested) {
    source = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].level !== 3) {
        if (source.length > 0) {
          source[source.length - 1].endIdx = i - 1;
        }
        source.push({ key: items[i].key, startIdx: i, endIdx: items.length - 1 });
      }
    }
    // If leading items were level 3 before the first level 2, cover index 0 on the first bucket.
    if (source.length > 0 && source[0].startIdx > 0) {
      source[0].startIdx = 0;
    }
  } else {
    source = items.map((item, i) => ({ key: item.key, startIdx: i, endIdx: i }));
  }

  if (source.length <= cap) {
    return source.map((entry) => ({
      key: entry.key,
      active: activeIdx >= entry.startIdx && activeIdx <= entry.endIdx,
    }));
  }

  // Downsample into `cap` contiguous buckets covering all entries.
  const activeEntryIdx = Math.max(
    0,
    source.findIndex((entry) => activeIdx >= entry.startIdx && activeIdx <= entry.endIdx)
  );
  const ticks: RailTick[] = [];
  for (let b = 0; b < cap; b++) {
    const start = Math.floor((b * source.length) / cap);
    const end = Math.max(start, Math.floor(((b + 1) * source.length) / cap) - 1);
    ticks.push({
      key: source[start].key,
      active: activeEntryIdx >= start && activeEntryIdx <= end,
    });
  }
  return ticks;
}
