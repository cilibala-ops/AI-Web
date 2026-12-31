import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, StaticRouter } from 'react-router-dom';
import ts from 'typescript';
import {
  CREATE_GROUP,
  INVEST_GROUP,
  isGroupItemActive,
  isNavEntryActive,
  isNavPathActive,
  isSubChipActive,
  LAB_GROUP,
  NAV_ENTRIES,
  stripQuery,
} from '../src/components/layout/navConfig.ts';

const require = createRequire(import.meta.url);
const srcDir = path.resolve(import.meta.dirname, '../src');

function createLoader(themeId = 'wormhole') {
  const cache = new Map();
  const isLight = themeId === 'porcelain';
  const themeName =
    themeId === 'wormhole'
      ? '时空虫洞'
      : themeId === 'wormhole-void'
        ? '虚空虫洞'
        : themeId === 'porcelain'
          ? '青瓷晨雾'
          : '曜石黑';
  const mocks = {
    theme: {
      useWormholeMotion: () => ({ reduced: true, playing: false }),
      useTheme: () => ({
        themeId,
        theme: {
          id: themeId,
          name: themeName,
          enName: themeId.toUpperCase(),
          tagline: '观测站主题',
          mode: isLight ? 'light' : 'dark',
          swatches: isLight
            ? ['#f6f7f4', '#ffffff', '#0f5c6e', '#14191f']
            : ['#030611', '#1a1c23', '#7be8ff', '#ffffff'],
        },
        themes: [],
        setTheme: () => {},
        wormholeMode: 'immersive',
        wormholeBrightness: 70,
        wormholeGlassTransparency: 78,
        setWormholeMode: () => {},
        setWormholeBrightness: () => {},
        setWormholeGlassTransparency: () => {},
      }),
      isWormholeTheme: (id) => id === 'wormhole' || id === 'wormhole-void',
    },
    presence: {
      usePresence: () => ({ connected: true, onlineCount: 6 }),
    },
  };

  function load(basePath) {
    if (cache.has(basePath)) return cache.get(basePath);
    const file = ['', '.ts', '.tsx'].map((ext) => basePath + ext).find(existsSync);
    assert.ok(file, `Cannot resolve module: ${basePath}`);
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    const exports = {};
    cache.set(basePath, exports);
    new Function('exports', 'require', outputText)(exports, (id) => {
      if (id.endsWith('.css')) return {};
      if (mocks[path.basename(id)]) return mocks[path.basename(id)];
      return id.startsWith('.') ? load(path.resolve(path.dirname(file), id)) : require(id);
    });
    return exports;
  }

  return (relFile) => load(path.resolve(srcDir, relFile));
}

const FORBIDDEN_EN_DECORATIONS =
  /\b(LIVE|OVERVIEW|DASHBOARD|LOADING|NO DATA|SYNC|RESET|BETA|STATUS|RETRY|NEW|HOT)\b/i;

test('NAV_ENTRIES uses unified 5-slot structure across mobile and desktop with concise mobile changelog label', () => {
  assert.equal(NAV_ENTRIES.length, 5);
  assert.deepEqual(
    NAV_ENTRIES.map((entry) =>
      entry.type === 'link' ? `${entry.type}:${entry.to}` : `${entry.type}:${entry.group.id}`
    ),
    ['link:/', 'group:invest', 'group:create', 'group:lab', 'link:/changelog']
  );
  assert.equal(NAV_ENTRIES[0].type === 'link' && NAV_ENTRIES[0].label, '首页');
  assert.equal(NAV_ENTRIES[4].type === 'link' && NAV_ENTRIES[4].label, '改动日志');
  assert.equal(NAV_ENTRIES[4].type === 'link' && NAV_ENTRIES[4].mobileLabel, '日志');
});

test('unified top-bar navigation covers all 10 primary public channels without forbidden English badges', () => {
  const expectedChannels = [
    '/',
    '/funds',
    '/radar',
    '/etf',
    '/stocks',
    '/intel',
    '/notes',
    '/projects',
    '/lab',
    '/changelog',
  ];

  const exposedPaths = new Set();
  const allLabels = [];

  for (const entry of NAV_ENTRIES) {
    if (entry.type === 'link') {
      exposedPaths.add(stripQuery(entry.to));
      allLabels.push(entry.label);
      if (entry.mobileLabel) allLabels.push(entry.mobileLabel);
    } else {
      allLabels.push(entry.group.label, entry.group.eyebrow);
      if (entry.group.hubLabel) allLabels.push(entry.group.hubLabel);
      if (entry.group.hubTo) exposedPaths.add(stripQuery(entry.group.hubTo));
      for (const item of entry.group.items) {
        exposedPaths.add(stripQuery(item.to));
        allLabels.push(item.label, item.shortDesc, item.desc);
        for (const chip of item.chips ?? []) {
          allLabels.push(chip.label);
        }
      }
    }
  }

  for (const channel of expectedChannels) {
    assert.ok(exposedPaths.has(channel), `Top-bar nav missing route ${channel}`);
  }

  for (const text of allLabels) {
    assert.ok(text.trim().length > 0, 'Navigation text must not be empty');
    assert.equal(
      FORBIDDEN_EN_DECORATIONS.test(text),
      false,
      `Forbidden English decorative word found in nav copy: "${text}"`
    );
    assert.equal(
      /^\s*0?\d+\s*[/·]/.test(text),
      false,
      `Forbidden decorative sequence prefix found in nav copy: "${text}"`
    );
  }
});

test('isNavPathActive and isNavEntryActive highlight exact top-level slot across nested routes', () => {
  assert.equal(isNavPathActive('/', '/'), true);
  assert.equal(isNavPathActive('/funds', '/'), false);
  assert.equal(isNavPathActive('/notes/constellation-3d', '/notes'), true);
  assert.equal(isNavPathActive('/notes-extra', '/notes'), false);

  const activeIds = (pathname) =>
    NAV_ENTRIES.filter((entry) => isNavEntryActive(pathname, entry)).map((e) => e.id);

  assert.deepEqual(activeIds('/'), ['home']);
  assert.deepEqual(activeIds('/funds'), ['invest']);
  assert.deepEqual(activeIds('/radar'), ['invest']);
  assert.deepEqual(activeIds('/etf'), ['invest']);
  assert.deepEqual(activeIds('/stocks'), ['invest']);
  assert.deepEqual(activeIds('/intel'), ['create']);
  assert.deepEqual(activeIds('/notes'), ['create']);
  assert.deepEqual(activeIds('/notes/my-article'), ['create']);
  assert.deepEqual(activeIds('/projects'), ['create']);
  assert.deepEqual(activeIds('/projects/observatory'), ['create']);
  assert.deepEqual(activeIds('/lab'), ['lab']);
  assert.deepEqual(activeIds('/changelog'), ['changelog']);
});

test('isGroupItemActive and isSubChipActive respect query tabs and default fallbacks', () => {
  const [globeItem, ndxItem, glassItem, klineItem] = LAB_GROUP.items;
  assert.equal(isGroupItemActive('/lab', '', globeItem, LAB_GROUP), true);
  assert.equal(isGroupItemActive('/lab', '', klineItem, LAB_GROUP), false);
  assert.equal(isGroupItemActive('/lab', '?tab=unknown', globeItem, LAB_GROUP), true);
  assert.equal(isGroupItemActive('/lab', '?tab=ndx', ndxItem, LAB_GROUP), true);
  assert.equal(isGroupItemActive('/lab', '?tab=glass', glassItem, LAB_GROUP), true);
  assert.equal(isGroupItemActive('/lab', '?tab=kline', klineItem, LAB_GROUP), true);
  assert.equal(isGroupItemActive('/funds', '?tab=kline', klineItem, LAB_GROUP), false);

  const stocksItem = INVEST_GROUP.items.find((i) => i.to === '/stocks');
  assert.ok(stocksItem?.chips);
  const [chip13f, chipChain, chipXray] = stocksItem.chips;
  assert.equal(isSubChipActive('/stocks', '', chip13f, stocksItem), true);
  assert.equal(isSubChipActive('/stocks', '', chipXray, stocksItem), false);
  assert.equal(isSubChipActive('/stocks', '?tab=chain', chipChain, stocksItem), true);
  assert.equal(isSubChipActive('/stocks', '?tab=xray&symbol=sh600519', chipXray, stocksItem), true);
  assert.equal(isSubChipActive('/radar', '?tab=xray', chipXray, stocksItem), false);

  const [notesItem, projectsItem] = CREATE_GROUP.items;
  assert.equal(isGroupItemActive('/notes/hello', '', notesItem, CREATE_GROUP), true);
  assert.equal(isGroupItemActive('/notes/hello', '', projectsItem, CREATE_GROUP), false);
});

test('navRouteIntent provides stable prefetch handlers for every nav destination and sub-chip', () => {
  const load = createLoader();
  const { navRouteIntent } = load('lib/routePrefetch');

  const targets = new Set(['/', '/changelog']);
  for (const entry of NAV_ENTRIES) {
    if (entry.type === 'link') {
      targets.add(entry.to);
    } else {
      if (entry.group.hubTo) targets.add(entry.group.hubTo);
      for (const item of entry.group.items) {
        targets.add(item.to);
        for (const chip of item.chips ?? []) {
          targets.add(chip.to);
        }
      }
    }
  }

  for (const to of targets) {
    const intentA = navRouteIntent(to);
    const intentB = navRouteIntent(to);
    assert.ok(intentA, `navRouteIntent("${to}") returned undefined`);
    assert.equal(typeof intentA.onPointerEnter, 'function');
    assert.equal(typeof intentA.onFocus, 'function');
    assert.equal(intentA, intentB, `navRouteIntent("${to}") should return a stable reference`);
  }
});

test('Navbar exposes primary nav directly on mobile while collapsing brand title and theme text across all themes', () => {
  for (const themeId of ['wormhole', 'porcelain']) {
    const load = createLoader(themeId);
    const { Navbar } = load('components/layout/Navbar');
    const { Footer } = load('components/layout/Footer');

    const fundsHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/funds'] },
        React.createElement(Navbar, { site: { brand: '靠谱档案', location: '上海' } }),
        React.createElement(Footer, { site: { brand: '靠谱档案' } })
      )
    );

    for (const topLabel of ['首页', '投研', '创作', '实验室', '改动日志']) {
      assert.ok(
        fundsHtml.includes(`<span>${topLabel}</span>`),
        `[${themeId}] Missing top-level label ${topLabel}`
      );
    }
    assert.ok(
      fundsHtml.includes('<span class="sm:hidden">日志</span>'),
      `[${themeId}] Mobile top bar must expose concise 日志 label`
    );

    // Primary nav must never be hidden on mobile (`hidden lg:flex`), and hamburger trigger is gone
    const navTagMatch = fundsHtml.match(/<nav[^>]*aria-label="主导航"[^>]*>/);
    assert.ok(navTagMatch, `[${themeId}] Missing primary <nav aria-label="主导航">`);
    assert.equal(
      /(?:^|[\s"])hidden(?:[\s"]|$)/.test(navTagMatch[0]),
      false,
      `[${themeId}] Primary <nav> must be directly visible on mobile`
    );
    assert.equal(
      fundsHtml.includes('打开菜单'),
      false,
      `[${themeId}] Mobile navbar must not tuck primary navigation behind a hamburger trigger`
    );

    // Brand link keeps emblem SVG and visually collapses brand title on mobile (< sm)
    assert.match(
      fundsHtml,
      /<a[^>]*aria-label="靠谱档案"[^>]*class="site-brand[\s\S]*?<svg[\s\S]*?<span class="sr-only sm:not-sr-only">靠谱档案<\/span>/,
      `[${themeId}] Brand link must render emblem SVG and collapse title text on mobile`
    );

    // Theme switcher button hides theme text label below lg (icon-only on mobile/tablet)
    assert.match(
      fundsHtml,
      /<button[^>]*aria-label="切换站点皮肤"[\s\S]*?<span class="hidden[^"]*lg:inline">(时空虫洞|青瓷晨雾)<\/span>/,
      `[${themeId}] Theme switcher must collapse theme text label on mobile`
    );

    assert.ok(
      fundsHtml.includes('6 人同频'),
      `[${themeId}] Navbar must render online presence pill`
    );
    assert.ok(
      /button[^>]*data-nav-active="true"[^>]*><span>投研<\/span>/.test(fundsHtml),
      `[${themeId}] Invest group button must carry data-nav-active="true" when visiting /funds`
    );
    assert.ok(
      /<footer[\s\S]*href="\/changelog"[\s\S]*改动日志<\/a>/.test(fundsHtml),
      `[${themeId}] Footer must expose secondary Changelog link inside Router context`
    );
  }

  // Footer outside Router context must render cleanly without throwing
  const load = createLoader('wormhole');
  const { Footer } = load('components/layout/Footer');
  const standaloneFooter = renderToStaticMarkup(
    React.createElement(Footer, { site: { brand: '靠谱档案' } })
  );
  assert.ok(standaloneFooter.includes('靠谱档案'));
});

test('home intel strip requires a populated, enabled preview and falls back to the top title', () => {
  const { HomePage } = createLoader()('pages/HomePage');
  const render = (intelPreview) =>
    renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/' },
        React.createElement(HomePage, { bootstrap: { intelPreview } })
      )
    );
  const preview = {
    enabled: true,
    totalCount: 19,
    date: '2026-12-31',
    headline: '开源动态',
    topItemTitle: '最新项目',
  };
  for (const hidden of [
    undefined,
    null,
    { ...preview, enabled: false },
    { ...preview, totalCount: 0 },
  ]) {
    assert.doesNotMatch(render(hidden), /今日情报速递/);
  }
  const html = render(preview);
  assert.match(
    html,
    /href="\/intel"[^>]*>[\s\S]*今日情报速递[\s\S]*2026-12-31 · 19 条[\s\S]*开源动态[\s\S]*进入每日情报/
  );
  assert.doesNotMatch(html, /最新项目/);
  assert.match(render({ ...preview, headline: '' }), /最新项目/);
});
