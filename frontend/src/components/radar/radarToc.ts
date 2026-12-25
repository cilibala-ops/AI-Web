import type { RadarModuleConfig, RadarModuleKey } from '../../lib/api';

export interface ModuleTopSample {
  key: RadarModuleKey;
  top: number;
}

export interface ScrollSpyState {
  activeKey: RadarModuleKey | '';
  activeIndex: number;
  progressPct: number;
  showBackTop: boolean;
}

/**
 * Resolves the active radar module key from viewport-relative section top offsets.
 * Pure helper so scroll-spy behavior is deterministic and unit-testable.
 */
export function resolveActiveRadarModule(
  samples: readonly ModuleTopSample[],
  options: {
    triggerOffset?: number;
    atBottom?: boolean;
  } = {}
): RadarModuleKey | '' {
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
 * Computes normalized vertical scroll progress (0–100) for the compact TOC indicator.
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
 * Picks the first enabled radar module matching preferred keys (for KPI card quick-jump).
 */
export function pickEnabledModuleKey(
  modules: readonly Pick<RadarModuleConfig, 'key'>[],
  preferred: readonly RadarModuleKey[]
): RadarModuleKey | null {
  if (modules.length === 0) return null;
  const available = new Set(modules.map((m) => m.key));
  for (const key of preferred) {
    if (available.has(key)) return key;
  }
  return null;
}
