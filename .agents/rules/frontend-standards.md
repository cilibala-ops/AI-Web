# Frontend Standards: UI Alignment, 8-Theme Tokens, Chinese UX & Code Quality

## 1. Simplified Chinese UX Red Line (全界面简体中文)

- This site serves Chinese-speaking users. **All user-facing copy**—navigation, headings, section eyebrows, buttons, filters, placeholders, badges, empty/loading states, chart legends/axes/tooltips, admin panels, and error messages—MUST use natural, concise **Simplified Chinese**.
- **Eliminate decorative English**: Do NOT use standalone English badges or labels like `LIVE`, `OVERVIEW`, `DASHBOARD`, `LOADING`, `NO DATA`, `SYNC`, `RESET`, `BETA`, `STATUS`, `RETRY`, or `SYSTEM ONLINE`. Use clear Chinese equivalents (`实时`、`概览`、`加载中`、`暂无数据`、`立即同步`、`重置`、`实验中`、`重试`).
- **Permitted English**: Keep English only for ticker/fund symbols (`NVDA`, `AAPL`), universally recognized finance/tech abbreviations (`QDII`, `ETF`, `SEC 13F`, `PE`/`PB`, `K线`, `HTTPS`), or proper nouns where translation hurts clarity—and pair domain metrics with concise Chinese explanations when helpful.

## 2. Visual & Design System Alignment (风格与现有方案严格对齐)

- **Reference existing pages before designing**: Before creating any new page, drawer, modal, or panel, inspect comparable pages (`HomePage.tsx`, `FundsPage.tsx`, `RadarPage.tsx`, `StocksPage.tsx`, `LabPage.tsx`) and match their visual grammar.
- **Observatory editorial layout**:
  - Standard page frame: `mx-auto max-w-[1280px] border-x border-line-subtle` with crisp hairline dividers (`border-b border-line-subtle`), numbered Chinese eyebrows (`01 / ...`), restrained spacing, and clean typography.
  - **No generic AI SaaS aesthetics**: Avoid neon purple/rainbow gradients, bloated drop shadows, mismatched rounded pill salads, or emoji used as primary UI icons.
- **Reuse shared UI primitives**:
  - Pill buttons & tabs: reuse `pillButton` (`components/layout/pillButton.ts`) and `SegmentedNav` (`components/layout/SegmentedNav.tsx`).
  - Loading & reveal states: reuse `PageSkeleton`, `Skeleton`, `Reveal` (`components/layout/MotionPrimitives.tsx`).
  - Icons: exclusively use `lucide-react` with consistent stroke weight and sizing.
  - Numeric alignment: all prices, percentages, counts, dates, and timestamps MUST use `font-mono tabular-nums`.

## 3. Multi-Theme Compatibility (8 套皮肤全兼容)

- The site ships **8 themes** (`obsidian`, `paper`, `blueprint`, `terminal`, `pine`, `porcelain`, `wormhole`, `wormhole-void`), including **2 light themes** (`paper`, `porcelain`) and **2 liquid-glass wormhole themes** (`wormhole`, `wormhole-void`, each with `immersive` and `reading` modes).
- **Semantic tokens only**: NEVER hardcode Tailwind palette colors (`bg-slate-900`, `text-white`, `bg-black`, `text-gray-400`, etc.) or raw hex colors in JSX/CSS. Always use semantic tokens defined in `index.css`:
  - Surfaces & borders: `bg-bg`, `bg-surface`, `bg-surface-2`, `bg-surface-hover`, `bg-overlay`, `border-line`, `border-line-subtle`, `border-line-strong`
  - Text & accents: `text-ink`, `text-ink-2`, `text-ink-body`, `text-ink-muted`, `text-ink-dim`, `text-ink-faint`, `bg-accent`, `text-accent-ink`, `bg-accent-soft`
  - Semantic statuses: `text-status-open`, `text-status-limited`, `text-status-suspended`, `text-gain`, `text-loss`, `text-danger`, `text-ok`
- **Canvas & SVG charts**: Read computed CSS variables (`getComputedStyle(document.documentElement)`) or branch cleanly on `theme.mode === 'light'` so charts remain crisp in both light and dark themes.
- **Wormhole glass care**: Do not cover the wormhole backdrop with opaque black wrappers; ensure rounded scrollable panels/tables clip cleanly (`overflow-hidden` outer wrapper) so scrollbars and headers never bleed past rounded corners.

## 4. Modular Organization & Performance

- **Stop growing giant files**: Do NOT append new domain styles to `frontend/src/index.css` or new domain types/endpoints to `frontend/src/lib/api.ts`.
  - Put new domain styles in `frontend/src/components/<domain>/<domain>.css` and import locally.
  - Put new domain API helpers & types in `frontend/src/lib/<domain>Api.ts` (reusing shared fetch/SWR helpers).
- **Lazy loading & prefetch**: Every new route page must use `lazyWithRetry` in `App.tsx` and register an intent prefetcher in `lib/routePrefetch.ts`.
- **Responsive by default**: Every new view must work cleanly on both desktop and mobile viewports (no horizontal page overflow; wrap wide tables in horizontal scroll containers).

## 5. TypeScript & Biome Quality Gate

- All frontend code must pass `npx tsc --noEmit` and Biome checks (`npm run check`, included in `make test`).
- Avoid `any` unless strictly required at untyped boundaries; always clean up `setInterval`, `requestAnimationFrame`, `EventSource`, and DOM event listeners in `useEffect` cleanup callbacks.
