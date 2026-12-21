import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ThemeId =
  | 'obsidian'
  | 'paper'
  | 'blueprint'
  | 'terminal'
  | 'pine'
  | 'porcelain';

export interface ThemeShaderPalette {
  bg: [number, number, number];
  shade: [number, number, number];
  line: [number, number, number];
  accent: [number, number, number];
  isLight: number;
}

export interface ThemeGraphPalette {
  isLight: boolean;
  canvasBg: string;
  skyOpacity: number;
  skyFilter: string;
  vignette: string;
  ringColor: string;
  starSpectrum: string[];
  meteorHead: string;
  meteorMid: string;
  meteorTail: string;
  cursorLineRgb: string;
  edgeRelatedFocus: string;
  edgeRelatedDim: string;
  edgeTagFocus: string;
  edgeTagDim: string;
  pulseRgb: string;
  rippleRgb: string;
  noteAuraHover: string;
  noteAuraRgb: string;
  noteOrbitHover: string;
  noteOrbitRgb: string;
  noteCoreHover: string;
  noteCoreRgb: string;
  noteCenterDotRgb: string;
  tagHover: string;
  tagFocus: string;
  tagIdleRgb: string;
  pillBg: string;
  pillBorderHover: string;
  pillBorderIdle: string;
  labelNoteRgb: string;
  labelTagRgb: string;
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
  graph: ThemeGraphPalette;
}

export const THEME_STORAGE_KEY = 'yellven_theme';
export const DEFAULT_THEME_ID: ThemeId = 'obsidian';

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
    graph: {
      isLight: false,
      canvasBg: '#040814',
      skyOpacity: 1,
      skyFilter: 'none',
      vignette:
        'radial-gradient(ellipse at center, rgba(4, 9, 20, 0.18) 25%, rgba(4, 7, 14, 0.68) 100%)',
      ringColor: 'rgba(215, 232, 255, 0.055)',
      starSpectrum: [
        '207, 228, 255',
        '248, 250, 255',
        '255, 232, 188',
        '168, 202, 255',
        '235, 242, 255',
      ],
      meteorHead: '255, 255, 255',
      meteorMid: '186, 222, 255',
      meteorTail: '120, 170, 255',
      cursorLineRgb: '243, 243, 239',
      edgeRelatedFocus: 'rgba(243, 243, 239, 0.45)',
      edgeRelatedDim: 'rgba(255, 255, 255, 0.05)',
      edgeTagFocus: 'rgba(243, 243, 239, 0.22)',
      edgeTagDim: 'rgba(255, 255, 255, 0.04)',
      pulseRgb: '255, 255, 255',
      rippleRgb: '243, 243, 239',
      noteAuraHover: 'rgba(218, 236, 255, 0.45)',
      noteAuraRgb: '186, 214, 255',
      noteOrbitHover: 'rgba(255, 255, 255, 0.72)',
      noteOrbitRgb: '243, 243, 239',
      noteCoreHover: '#FFFFFF',
      noteCoreRgb: '243, 243, 239',
      noteCenterDotRgb: '12, 12, 12',
      tagHover: '#FFFFFF',
      tagFocus: 'rgba(243, 243, 239, 0.85)',
      tagIdleRgb: '138, 138, 133',
      pillBg: 'rgba(8, 8, 8, 0.82)',
      pillBorderHover: 'rgba(243, 243, 239, 0.45)',
      pillBorderIdle: 'rgba(255, 255, 255, 0.08)',
      labelNoteRgb: '243, 243, 239',
      labelTagRgb: '154, 154, 148',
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
    graph: {
      isLight: true,
      canvasBg: '#F1EDE4',
      skyOpacity: 0.08,
      skyFilter: 'invert(1) sepia(0.35) contrast(0.9)',
      vignette:
        'radial-gradient(ellipse at center, rgba(246, 244, 239, 0.2) 30%, rgba(226, 220, 208, 0.72) 100%)',
      ringColor: 'rgba(24, 23, 21, 0.085)',
      starSpectrum: [
        '130, 122, 110',
        '194, 65, 36',
        '86, 80, 72',
        '156, 148, 136',
        '112, 104, 94',
      ],
      meteorHead: '194, 65, 36',
      meteorMid: '160, 82, 58',
      meteorTail: '194, 65, 36',
      cursorLineRgb: '194, 65, 36',
      edgeRelatedFocus: 'rgba(194, 65, 36, 0.5)',
      edgeRelatedDim: 'rgba(24, 23, 21, 0.07)',
      edgeTagFocus: 'rgba(24, 23, 21, 0.22)',
      edgeTagDim: 'rgba(24, 23, 21, 0.05)',
      pulseRgb: '194, 65, 36',
      rippleRgb: '194, 65, 36',
      noteAuraHover: 'rgba(194, 65, 36, 0.24)',
      noteAuraRgb: '194, 65, 36',
      noteOrbitHover: 'rgba(194, 65, 36, 0.72)',
      noteOrbitRgb: '24, 23, 21',
      noteCoreHover: '#C24124',
      noteCoreRgb: '24, 23, 21',
      noteCenterDotRgb: '246, 244, 239',
      tagHover: '#C24124',
      tagFocus: 'rgba(24, 23, 21, 0.85)',
      tagIdleRgb: '115, 108, 98',
      pillBg: 'rgba(246, 244, 239, 0.92)',
      pillBorderHover: 'rgba(194, 65, 36, 0.55)',
      pillBorderIdle: 'rgba(24, 23, 21, 0.14)',
      labelNoteRgb: '24, 23, 21',
      labelTagRgb: '92, 87, 79',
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
    graph: {
      isLight: false,
      canvasBg: '#050E1A',
      skyOpacity: 0.9,
      skyFilter: 'hue-rotate(-8deg) saturate(1.25) brightness(0.92)',
      vignette:
        'radial-gradient(ellipse at center, rgba(7, 20, 38, 0.22) 25%, rgba(5, 14, 26, 0.78) 100%)',
      ringColor: 'rgba(56, 189, 248, 0.11)',
      starSpectrum: [
        '125, 211, 252',
        '224, 242, 254',
        '56, 189, 248',
        '186, 230, 253',
        '147, 197, 253',
      ],
      meteorHead: '224, 242, 254',
      meteorMid: '56, 189, 248',
      meteorTail: '14, 165, 233',
      cursorLineRgb: '56, 189, 248',
      edgeRelatedFocus: 'rgba(56, 189, 248, 0.55)',
      edgeRelatedDim: 'rgba(125, 211, 252, 0.06)',
      edgeTagFocus: 'rgba(186, 230, 253, 0.26)',
      edgeTagDim: 'rgba(125, 211, 252, 0.04)',
      pulseRgb: '125, 211, 252',
      rippleRgb: '56, 189, 248',
      noteAuraHover: 'rgba(56, 189, 248, 0.45)',
      noteAuraRgb: '56, 189, 248',
      noteOrbitHover: 'rgba(125, 211, 252, 0.85)',
      noteOrbitRgb: '125, 211, 252',
      noteCoreHover: '#E0F2FE',
      noteCoreRgb: '224, 242, 254',
      noteCenterDotRgb: '7, 17, 30',
      tagHover: '#38BDF8',
      tagFocus: 'rgba(186, 230, 253, 0.9)',
      tagIdleRgb: '115, 155, 195',
      pillBg: 'rgba(7, 17, 30, 0.86)',
      pillBorderHover: 'rgba(56, 189, 248, 0.6)',
      pillBorderIdle: 'rgba(56, 189, 248, 0.16)',
      labelNoteRgb: '232, 243, 255',
      labelTagRgb: '125, 168, 208',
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
    graph: {
      isLight: false,
      canvasBg: '#0A0805',
      skyOpacity: 0.72,
      skyFilter: 'sepia(0.85) hue-rotate(-14deg) saturate(1.45) brightness(0.75)',
      vignette:
        'radial-gradient(ellipse at center, rgba(16, 12, 6, 0.25) 20%, rgba(10, 8, 5, 0.82) 100%)',
      ringColor: 'rgba(245, 158, 11, 0.1)',
      starSpectrum: [
        '253, 230, 138',
        '251, 191, 36',
        '254, 243, 199',
        '245, 158, 11',
        '236, 212, 166',
      ],
      meteorHead: '254, 243, 199',
      meteorMid: '245, 158, 11',
      meteorTail: '180, 83, 9',
      cursorLineRgb: '245, 158, 11',
      edgeRelatedFocus: 'rgba(245, 158, 11, 0.55)',
      edgeRelatedDim: 'rgba(245, 158, 11, 0.06)',
      edgeTagFocus: 'rgba(247, 234, 210, 0.24)',
      edgeTagDim: 'rgba(245, 158, 11, 0.04)',
      pulseRgb: '251, 191, 36',
      rippleRgb: '245, 158, 11',
      noteAuraHover: 'rgba(245, 158, 11, 0.44)',
      noteAuraRgb: '245, 158, 11',
      noteOrbitHover: 'rgba(251, 191, 36, 0.85)',
      noteOrbitRgb: '245, 158, 11',
      noteCoreHover: '#FEF3C7',
      noteCoreRgb: '247, 234, 210',
      noteCenterDotRgb: '12, 10, 7',
      tagHover: '#FBBF24',
      tagFocus: 'rgba(253, 230, 138, 0.9)',
      tagIdleRgb: '158, 137, 104',
      pillBg: 'rgba(12, 10, 7, 0.88)',
      pillBorderHover: 'rgba(245, 158, 11, 0.6)',
      pillBorderIdle: 'rgba(245, 158, 11, 0.16)',
      labelNoteRgb: '247, 234, 210',
      labelTagRgb: '176, 154, 118',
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
    graph: {
      isLight: false,
      canvasBg: '#060E0B',
      skyOpacity: 0.78,
      skyFilter: 'hue-rotate(-58deg) saturate(1.15) brightness(0.84)',
      vignette:
        'radial-gradient(ellipse at center, rgba(8, 22, 17, 0.24) 22%, rgba(6, 14, 11, 0.8) 100%)',
      ringColor: 'rgba(110, 231, 183, 0.09)',
      starSpectrum: [
        '167, 243, 208',
        '236, 253, 245',
        '110, 231, 183',
        '209, 250, 229',
        '180, 236, 212',
      ],
      meteorHead: '236, 253, 245',
      meteorMid: '110, 231, 183',
      meteorTail: '16, 185, 129',
      cursorLineRgb: '110, 231, 183',
      edgeRelatedFocus: 'rgba(110, 231, 183, 0.5)',
      edgeRelatedDim: 'rgba(110, 231, 183, 0.05)',
      edgeTagFocus: 'rgba(209, 250, 229, 0.24)',
      edgeTagDim: 'rgba(110, 231, 183, 0.04)',
      pulseRgb: '167, 243, 208',
      rippleRgb: '110, 231, 183',
      noteAuraHover: 'rgba(110, 231, 183, 0.42)',
      noteAuraRgb: '110, 231, 183',
      noteOrbitHover: 'rgba(167, 243, 208, 0.8)',
      noteOrbitRgb: '110, 231, 183',
      noteCoreHover: '#ECFDF5',
      noteCoreRgb: '237, 244, 238',
      noteCenterDotRgb: '8, 17, 14',
      tagHover: '#6EE7B7',
      tagFocus: 'rgba(209, 250, 229, 0.9)',
      tagIdleRgb: '130, 160, 146',
      pillBg: 'rgba(8, 17, 14, 0.86)',
      pillBorderHover: 'rgba(110, 231, 183, 0.55)',
      pillBorderIdle: 'rgba(110, 231, 183, 0.14)',
      labelNoteRgb: '237, 244, 238',
      labelTagRgb: '142, 176, 160',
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
    graph: {
      isLight: true,
      canvasBg: '#F1F5F9',
      skyOpacity: 0.06,
      skyFilter: 'invert(1) hue-rotate(180deg) saturate(1.2) contrast(0.9)',
      vignette:
        'radial-gradient(ellipse at center, rgba(248, 250, 252, 0.2) 30%, rgba(226, 232, 240, 0.72) 100%)',
      ringColor: 'rgba(37, 99, 235, 0.09)',
      starSpectrum: [
        '100, 116, 139',
        '37, 99, 235',
        '71, 85, 105',
        '59, 130, 246',
        '148, 163, 184',
      ],
      meteorHead: '37, 99, 235',
      meteorMid: '96, 165, 250',
      meteorTail: '147, 197, 253',
      cursorLineRgb: '37, 99, 235',
      edgeRelatedFocus: 'rgba(37, 99, 235, 0.48)',
      edgeRelatedDim: 'rgba(15, 23, 42, 0.06)',
      edgeTagFocus: 'rgba(15, 23, 42, 0.2)',
      edgeTagDim: 'rgba(15, 23, 42, 0.04)',
      pulseRgb: '37, 99, 235',
      rippleRgb: '37, 99, 235',
      noteAuraHover: 'rgba(37, 99, 235, 0.24)',
      noteAuraRgb: '37, 99, 235',
      noteOrbitHover: 'rgba(37, 99, 235, 0.75)',
      noteOrbitRgb: '51, 65, 85',
      noteCoreHover: '#2563EB',
      noteCoreRgb: '15, 23, 42',
      noteCenterDotRgb: '248, 250, 252',
      tagHover: '#2563EB',
      tagFocus: 'rgba(15, 23, 42, 0.86)',
      tagIdleRgb: '100, 116, 139',
      pillBg: 'rgba(255, 255, 255, 0.92)',
      pillBorderHover: 'rgba(37, 99, 235, 0.5)',
      pillBorderIdle: 'rgba(15, 23, 42, 0.12)',
      labelNoteRgb: '15, 23, 42',
      labelTagRgb: '71, 85, 105',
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
  return typeof val === 'string' && val in THEME_MAP;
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
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themeId, setThemeId] = useState<ThemeId>(readInitialTheme);
  const theme = useMemo(() => getThemeDefinition(themeId), [themeId]);

  useEffect(() => {
    applyThemeToDocument(theme, false);
  }, []); // initial sync without transition flash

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
    () => ({ themeId, theme, themes: THEMES, setTheme, cycleTheme }),
    [themeId, theme, setTheme, cycleTheme]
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
