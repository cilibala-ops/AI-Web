import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const adminPageSource = readFileSync(
  new URL('../src/pages/AdminPage.tsx', import.meta.url),
  'utf8'
);
const adminSidebarSource = readFileSync(
  new URL('../src/components/admin/AdminSidebar.tsx', import.meta.url),
  'utf8'
);

function renderSidebar(counts) {
  const { outputText } = ts.transpileModule(adminSidebarSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const mod = {};
  const iconStub = () => null;
  vm.runInNewContext(outputText, {
    exports: mod,
    require(id) {
      if (id === 'react') return React;
      if (id === 'react-router-dom') {
        return {
          Link: ({ children, to, ...rest }) =>
            React.createElement('a', { href: to, ...rest }, children),
        };
      }
      if (id === 'lucide-react') {
        return new Proxy({}, { get: () => iconStub });
      }
      if (id === '../../lib/changelogRoute') {
        return { prefetchAdminChangelog: () => {} };
      }
      return require(id);
    },
  });
  return renderToStaticMarkup(
    React.createElement(mod.AdminSidebar, {
      brand: '靠谱档案',
      activeTab: 'funds',
      counts,
      collapsed: false,
      mobileOpen: false,
      onSelectTab: () => {},
      onToggleCollapse: () => {},
      onCloseMobile: () => {},
    })
  );
}

test('AdminPage derives active tab directly from searchParams without dual-state bounce', () => {
  assert.doesNotMatch(
    adminPageSource,
    /const \[tab,\s*setTab\]\s*=\s*useState/,
    'AdminPage must not duplicate searchParams tab in local useState (causes React Router v7 transition bounce)'
  );
  assert.match(
    adminPageSource,
    /const tab:\s*AdminTab\s*=\s*isAdminTab\(tabParam\)\s*\?\s*tabParam\s*:\s*'notes';/
  );
});

test('AdminPage tracks in-flight loads separately so tab switches never poison loadedTabsRef', () => {
  assert.match(adminPageSource, /inflightTabsRef/);
  assert.match(
    adminPageSource,
    /const markLoaded = \(\) => \{[\s\S]*?loadedTabsRef\.current\.add\(target\)/
  );
  assert.doesNotMatch(
    adminPageSource,
    /loadedTabsRef\.current\.add\('funds'\);\s*api\s*\.adminGetFunds/,
    'loadedTabsRef must only be marked after the response commits, never before the request resolves'
  );
});

test('AdminSidebar omits unloaded count badges instead of showing misleading zeroes', () => {
  const unloadedHtml = renderSidebar({ notes: undefined, projects: undefined, funds: undefined });
  assert.doesNotMatch(unloadedHtml, />\s*0\s*<\/span>/);

  const loadedHtml = renderSidebar({ notes: 5, projects: 2, funds: 49 });
  assert.match(loadedHtml, />\s*5\s*<\/span>/);
  assert.match(loadedHtml, />\s*2\s*<\/span>/);
  assert.match(loadedHtml, />\s*49\s*<\/span>/);
});
