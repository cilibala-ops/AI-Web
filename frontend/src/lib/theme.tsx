import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';

export type ThemeId =
  | 'obsidian'
  | 'paper'
  | 'blueprint'
  | 'terminal'
  | 'pine'
  | 'porcelain'
  | 'wormhole'
  | 'wormhole-void';

export function isWormholeTheme(id: unknown): id is 'wormhole' | 'wormhole-void' {
  return id === 'wormhole' || id === 'wormhole-void';
}

export type WormholeMode = 'immersive' | 'reading';
const WORMHOLE_PREFS_KEY = 'yellven_wormhole_prefs';

function clampBrightness(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(100, Math.max(10, value))
    : 100;
}

function clampGlassTransparency(value: unknown, fallback = 78) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(95, Math.max(10, value))
    : fallback;
}

interface WormholePreferences {
  mode: WormholeMode;
  brightness: number;
  glassTransparency: number;
  paused: boolean;
}

function readWormholePrefs(): WormholePreferences {
  try {
    const prefs = JSON.parse(localStorage.getItem(WORMHOLE_PREFS_KEY) || '{}');
    const mode: WormholeMode = prefs?.mode === 'reading' ? 'reading' : 'immersive';
    return {
      mode,
      brightness: clampBrightness(prefs?.brightness),
      glassTransparency: clampGlassTransparency(
        prefs?.glassTransparency,
        mode === 'reading' ? 20 : 78
      ),
      paused: prefs?.paused === true,
    };
  } catch {
    return { mode: 'immersive', brightness: 100, glassTransparency: 78, paused: false };
  }
}

export interface ThemeShaderPalette {
  bg: [number, number, number];
  shade: [number, number, number];
  line: [number, number, number];
  accent: [number, number, number];
  isLight: number;
}

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  enName: string;
  tagline: string;
  mode: 'dark' | 'light';
  metaColor: string;
  /** Preview swatches: [bg, surface, accent, ink] */
  swatches: [string, string, string, string];
  shader: ThemeShaderPalette;
}

export const THEME_STORAGE_KEY = 'yellven_theme';
export const DEFAULT_THEME_ID: ThemeId = 'wormhole';

export const THEMES: ThemeDefinition[] = [
  {
    id: 'obsidian',
    name: '曜石黑',
    enName: 'OBSIDIAN',
    tagline: '极简画廊 · 经典单色',
    mode: 'dark',
    metaColor: '#080808',
    swatches: ['#080808', '#141414', '#F3F3EF', '#8A8A85'],
    shader: {
      bg: [0.031, 0.031, 0.031],
      shade: [0.16, 0.16, 0.155],
      line: [0.95, 0.95, 0.935],
      accent: [1.0, 1.0, 0.98],
      isLight: 0,
    },
  },
  {
    id: 'paper',
    name: '宣纸白',
    enName: 'SWISS PAPER',
    tagline: '瑞士编排 · 朱砂暖纸',
    mode: 'light',
    metaColor: '#F6F4EF',
    swatches: ['#F6F4EF', '#EAE5DB', '#C24124', '#181715'],
    shader: {
      bg: [0.965, 0.957, 0.937],
      shade: [0.89, 0.87, 0.835],
      line: [0.16, 0.145, 0.13],
      accent: [0.76, 0.255, 0.14],
      isLight: 1,
    },
  },
  {
    id: 'blueprint',
    name: '深海蓝图',
    enName: 'BLUEPRINT',
    tagline: '精密制图 · 午夜青蓝',
    mode: 'dark',
    metaColor: '#07111E',
    swatches: ['#07111E', '#0E1F35', '#38BDF8', '#E8F3FF'],
    shader: {
      bg: [0.027, 0.067, 0.118],
      shade: [0.09, 0.21, 0.36],
      line: [0.46, 0.78, 0.98],
      accent: [0.22, 0.74, 0.97],
      isLight: 0,
    },
  },
  {
    id: 'terminal',
    name: '琥珀终端',
    enName: 'AMBER CRT',
    tagline: '复古量化 · 荧光琥珀',
    mode: 'dark',
    metaColor: '#0C0A07',
    swatches: ['#0C0A07', '#18130D', '#F59E0B', '#F7EAD2'],
    shader: {
      bg: [0.047, 0.039, 0.027],
      shade: [0.22, 0.15, 0.07],
      line: [0.96, 0.67, 0.16],
      accent: [1.0, 0.82, 0.36],
      isLight: 0,
    },
  },
  {
    id: 'pine',
    name: '静谧松林',
    enName: 'ALPINE PINE',
    tagline: '护眼墨绿 · 翡翠微光',
    mode: 'dark',
    metaColor: '#08110E',
    swatches: ['#08110E', '#10201A', '#6EE7B7', '#EDF4EE'],
    shader: {
      bg: [0.031, 0.067, 0.055],
      shade: [0.08, 0.22, 0.17],
      line: [0.54, 0.9, 0.74],
      accent: [0.43, 0.91, 0.72],
      isLight: 0,
    },
  },
  {
    id: 'porcelain',
    name: '青瓷晨雾',
    enName: 'PORCELAIN',
    tagline: '清透日间 · 建筑钴蓝',
    mode: 'light',
    metaColor: '#F8FAFC',
    swatches: ['#F8FAFC', '#FFFFFF', '#2563EB', '#0F172A'],
    shader: {
      bg: [0.973, 0.98, 0.988],
      shade: [0.89, 0.925, 0.965],
      line: [0.16, 0.25, 0.42],
      accent: [0.145, 0.388, 0.922],
      isLight: 1,
    },
  },
  {
    id: 'wormhole',
    name: '时空虫洞',
    enName: 'WORMHOLE',
    tagline: '星云隧道 · 冰蓝琥珀',
    mode: 'dark',
    metaColor: '#030611',
    swatches: ['#030611', '#0b1936', '#7be8ff', '#ffd27d'],
    shader: {
      bg: [0.012, 0.024, 0.067],
      shade: [0.043, 0.098, 0.212],
      line: [0.482, 0.91, 1],
      accent: [1, 0.824, 0.49],
      isLight: 0,
    },
  },
  {
    id: 'wormhole-void',
    name: '虚空虫洞',
    enName: 'VOID WORMHOLE',
    tagline: '纯黑流光 · 冰蓝琥珀',
    mode: 'dark',
    metaColor: '#000000',
    swatches: ['#000000', '#0c0f16', '#7be8ff', '#ffd27d'],
    shader: {
      bg: [0, 0, 0],
      shade: [0.03, 0.04, 0.08],
      line: [0.482, 0.91, 1],
      accent: [1, 0.824, 0.49],
      isLight: 0,
    },
  },
];

const THEME_MAP: Record<ThemeId, ThemeDefinition> = THEMES.reduce(
  (acc, t) => {
    acc[t.id] = t;
    return acc;
  },
  {} as Record<ThemeId, ThemeDefinition>
);

export function isValidThemeId(val: unknown): val is ThemeId {
  return typeof val === 'string' && Object.prototype.hasOwnProperty.call(THEME_MAP, val);
}

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  return THEME_MAP[id] || THEME_MAP[DEFAULT_THEME_ID];
}

function readInitialTheme(): ThemeId {
  if (typeof window === 'undefined') return DEFAULT_THEME_ID;
  const fromDom = document.documentElement.dataset.theme;
  if (isValidThemeId(fromDom)) return fromDom;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeId(saved)) return saved;
  } catch {
    // ignore storage failures
  }
  return DEFAULT_THEME_ID;
}

function applyThemeToDocument(def: ThemeDefinition, animate: boolean) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add('theme-switching');
    window.setTimeout(() => {
      root.classList.remove('theme-switching');
    }, 320);
  }

  root.dataset.theme = def.id;
  root.classList.toggle('dark', def.mode === 'dark');
  root.classList.toggle('light', def.mode === 'light');

  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = def.metaColor;
}

interface ThemeContextValue {
  themeId: ThemeId;
  theme: ThemeDefinition;
  themes: ThemeDefinition[];
  setTheme: (id: ThemeId) => void;
  cycleTheme: () => void;
  wormholeMode: WormholeMode;
  wormholeBrightness: number;
  wormholeGlassTransparency: number;
  wormholePaused: boolean;
  setWormholeMode: (mode: WormholeMode) => void;
  setWormholeBrightness: (brightness: number) => void;
  setWormholeGlassTransparency: (transparency: number) => void;
  setWormholePaused: (paused: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themeId, setThemeId] = useState<ThemeId>(readInitialTheme);
  const theme = useMemo(() => getThemeDefinition(themeId), [themeId]);
  const [prefs, setPrefs] = useState(readWormholePrefs);
  const setWormholeMode = useCallback((mode: WormholeMode) => {
    // Mode buttons apply the mockup's presets. Reselecting keeps custom slider values.
    setPrefs((current) =>
      current.mode === mode
        ? current
        : {
            mode,
            brightness: mode === 'reading' ? 30 : 100,
            glassTransparency: mode === 'reading' ? 20 : 78,
            paused: false,
          }
    );
  }, []);
  const setWormholeBrightness = useCallback((value: number) => {
    setPrefs((current) => ({ ...current, brightness: clampBrightness(value) }));
  }, []);
  const setWormholeGlassTransparency = useCallback((value: number) => {
    setPrefs((current) => ({ ...current, glassTransparency: clampGlassTransparency(value) }));
  }, []);
  const setWormholePaused = useCallback((paused: boolean) => {
    setPrefs((current) => ({ ...current, paused }));
  }, []);

  useLayoutEffect(() => {
    if (!isWormholeTheme(themeId)) return;
    const root = document.documentElement;
    root.dataset.wormholeMode = prefs.mode;
    root.style.setProperty('--wormhole-atmosphere', String(prefs.brightness / 100));
    root.style.setProperty('--wormhole-glass-transparency', String(prefs.glassTransparency / 100));
    try {
      localStorage.setItem(WORMHOLE_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Storage may be disabled. Keep the controls usable for this session.
    }
    return () => {
      delete root.dataset.wormholeMode;
      root.style.removeProperty('--wormhole-atmosphere');
      root.style.removeProperty('--wormhole-glass-transparency');
    };
  }, [themeId, prefs]);

  useEffect(() => {
    applyThemeToDocument(theme, false);
  }, []);

  const setTheme = useCallback((id: ThemeId) => {
    if (!isValidThemeId(id)) return;
    const def = getThemeDefinition(id);
    setThemeId(id);
    applyThemeToDocument(def, true);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, id);
    } catch {
      // ignore storage failures
    }
  }, []);

  const cycleTheme = useCallback(() => {
    setThemeId((current) => {
      const idx = THEMES.findIndex((t) => t.id === current);
      const next = THEMES[(idx + 1) % THEMES.length];
      applyThemeToDocument(next, true);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next.id);
      } catch {
        // ignore
      }
      return next.id;
    });
  }, []);

  // Optional quick keyboard shortcut: Alt + T cycles skins
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 't') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        cycleTheme();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cycleTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId,
      theme,
      themes: THEMES,
      setTheme,
      cycleTheme,
      wormholeMode: prefs.mode,
      wormholeBrightness: prefs.brightness,
      wormholeGlassTransparency: prefs.glassTransparency,
      wormholePaused: prefs.paused,
      setWormholeMode,
      setWormholeBrightness,
      setWormholeGlassTransparency,
      setWormholePaused,
    }),
    [
      themeId,
      theme,
      setTheme,
      cycleTheme,
      prefs,
      setWormholeMode,
      setWormholeBrightness,
      setWormholeGlassTransparency,
      setWormholePaused,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}

/** OS motion preferences override playback without changing the saved choice. */
export function useWormholeMotion() {
  const { wormholeMode, wormholePaused } = useTheme();
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return { reduced, playing: !reduced && !wormholePaused && wormholeMode === 'immersive' };
}
