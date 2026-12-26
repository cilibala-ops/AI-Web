import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import ts from 'typescript';
import {
  CREATE_GROUP,
  INVEST_GROUP,
  isGroupItemActive,
  isNavEntryActive,
  isNavPathActive,
  isSubChipActive,
  LAB_GROUP,
  MOBILE_NAV_SECTIONS,
  NAV_ENTRIES,
  stripQuery,
} from '../src/components/layout/navConfig.ts';

const require = createRequire(import.meta.url);
const srcDir = path.resolve(import.meta.dirname, '../src');

function createLoader(themeId = 'wormhole') {
  const cache = new Map();
  const mocks = {
    theme: {
      useTheme: () => ({
        themeId,
        theme: {
          id: themeId,
          name: '时空虫洞',
          enName: 'WORMHOLE',
          tagline: '深空星云',
          mode: 'dark',
          swatches: ['#030611', '#1a1c23', '#7be8ff', '#ffffff'],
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

test('desktop NAV_ENTRIES uses 5-slot structure with Home and Changelog directly exposed', () => {
  assert.equal(NAV_ENTRIES.length, 5);
  assert.deepEqual(
    NAV_ENTRIES.map((entry) =>
      entry.type === 'link' ? `${entry.type}:${entry.to}` : `${entry.type}:${entry.group.id}`
    ),
    ['link:/', 'group:invest', 'group:create', 'group:lab', 'link:/changelog']
  );
  assert.equal(NAV_ENTRIES[0].type === 'link' && NAV_ENTRIES[0].label, '首页');
  assert.equal(NAV_ENTRIES[4].type === 'link' && NAV_ENTRIES[4].label, '改动日志');
});

test('desktop and mobile navigation cover all 9 primary public channels without forbidden English badges', () => {
  const expectedChannels = [
    '/',
    '/funds',
    '/radar',
    '/etf',
    '/stocks',
    '/notes',
    '/projects',
    '/lab',
    '/changelog',
  ];

  const desktopPaths = new Set();
  const allLabels = [];

  for (const entry of NAV_ENTRIES) {
    if (entry.type === 'link') {
      desktopPaths.add(stripQuery(entry.to));
      allLabels.push(entry.label);
    } else {
      allLabels.push(entry.group.label, entry.group.eyebrow);
      if (entry.group.hubLabel) allLabels.push(entry.group.hubLabel);
      if (entry.group.hubTo) desktopPaths.add(stripQuery(entry.group.hubTo));
      for (const item of entry.group.items) {
        desktopPaths.add(stripQuery(item.to));
        allLabels.push(item.label, item.shortDesc, item.desc);
        for (const chip of item.chips ?? []) {
          allLabels.push(chip.label);
        }
      }
    }
  }

  for (const channel of expectedChannels) {
    assert.ok(desktopPaths.has(channel), `Desktop nav missing route ${channel}`);
  }

  const mobilePaths = new Set(['/']);
  for (const section of MOBILE_NAV_SECTIONS) {
    allLabels.push(section.eyebrow);
    for (const item of section.items) {
      mobilePaths.add(stripQuery(item.to));
      allLabels.push(item.label, item.shortDesc);
    }
  }
  for (const channel of expectedChannels) {
    assert.ok(mobilePaths.has(channel), `Mobile nav missing route ${channel}`);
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
  for (const section of MOBILE_NAV_SECTIONS) {
    for (const item of section.items) {
      targets.add(item.to);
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

test('Navbar and Footer SSR render 5 top-level slots, active group marker, and safe Footer changelog entry', () => {
  const load = createLoader('wormhole');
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
      `Missing top-level label ${topLabel}`
    );
  }
  assert.ok(fundsHtml.includes('6 人同频'), 'Navbar must render online presence pill');
  assert.ok(
    /button[^>]*data-nav-active="true"[^>]*><span>投研<\/span>/.test(fundsHtml),
    'Invest group button must carry data-nav-active="true" when visiting /funds'
  );
  assert.ok(
    /<footer[\s\S]*href="\/changelog"[\s\S]*改动日志<\/a>/.test(fundsHtml),
    'Footer must expose secondary Changelog link inside Router context'
  );

  // Footer outside Router context must render cleanly without throwing
  const standaloneFooter = renderToStaticMarkup(
    React.createElement(Footer, { site: { brand: '靠谱档案' } })
  );
  assert.ok(standaloneFooter.includes('靠谱档案'));
});
