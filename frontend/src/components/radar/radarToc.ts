import type { RadarModuleConfig, RadarModuleKey } from '../../lib/api';
import { computeScrollProgress, resolveActiveTocKey } from '../layout/floatingTocMath';

export { computeScrollProgress };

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
  return resolveActiveTocKey(samples, options) as RadarModuleKey | '';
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
