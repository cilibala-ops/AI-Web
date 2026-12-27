import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import ts from 'typescript';
import { slugifyHeading } from '../src/lib/api.ts';

const require = createRequire(import.meta.url);
const srcRoot = path.resolve(import.meta.dirname, '../src');

function loadMarkdownRenderer() {
  const filePath = path.join(srcRoot, 'components/notes/MarkdownRenderer.tsx');
  const source = readFileSync(filePath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, {
    exports: mod.exports,
    module: mod,
    require(id) {
      if (id === 'react-markdown') return { __esModule: true, default: ReactMarkdown };
      if (id === 'remark-gfm') return { __esModule: true, default: remarkGfm };
      if (id === '../../lib/api') return { slugifyHeading };
      return require(id);
    },
  });
  return mod.exports.MarkdownRenderer;
}

const MarkdownRenderer = loadMarkdownRenderer();

test('MarkdownRenderer wraps GFM tables in scrollable markdown-table-wrap and preserves heading IDs', () => {
  const md = [
    '## 全景总览',
    '',
    '| 所属模块 | 升级算法项 | 旧版痛点与失真原因 | 新算法核心机制 | 理论来源 |',
    '| :--- | :--- | :--- | :--- | :--- |',
    '| **个股 X 光机** | TTM 估值带 | 跨币种错除 | 实时汇率折算 | Banz & Breen (1986) |',
    '',
    '### 细节拆解',
    '',
    '### 细节拆解',
    '',
    '```text',
    'PE(t) = MktCap(t) / (E_TTM_known(t) * fxScale)',
    '```',
  ].join('\n');

  const html = renderToStaticMarkup(React.createElement(MarkdownRenderer, { content: md }));

  assert.match(html, /<div class="markdown-table-wrap"><table><thead>/);
  assert.match(html, /<\/tbody><\/table><\/div>/);
  assert.match(html, /<h2 id="[^"]+">全景总览<\/h2>/);
  assert.match(html, /<h3 id="([^"]+)">细节拆解<\/h3>.*<h3 id="\1-1">细节拆解<\/h3>/s);
  assert.match(html, /<pre><code class="language-text">/);
});

test('Markdown CSS enforces mobile-safe table scrolling and long-token wrapping', () => {
  const css = readFileSync(path.join(srcRoot, 'index.css'), 'utf8');
  assert.match(
    css,
    /\.markdown-body\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;[^}]*overflow-wrap:\s*break-word;/s
  );
  assert.match(css, /\.markdown-table-wrap\s*\{[^}]*max-width:\s*100%;[^}]*overflow-x:\s*auto;/s);
  assert.match(css, /\.markdown-body code:not\(pre code\)\s*\{[^}]*overflow-wrap:\s*anywhere;/s);
  assert.match(css, /\.markdown-body img\s*\{[^}]*max-width:\s*100%;/s);
});

test('Detail, radar, and home grid containers prevent implicit auto-column mobile blowout', () => {
  const noteDetail = readFileSync(path.join(srcRoot, 'pages/NoteDetailPage.tsx'), 'utf8');
  assert.match(noteDetail, /className="grid grid-cols-1 lg:grid-cols-12"/);
  assert.match(noteDetail, /<article className="min-w-0 /);
  assert.match(noteDetail, /<div className="min-w-0 max-w-\[70ch\]">/);

  const projectDetail = readFileSync(path.join(srcRoot, 'pages/ProjectDetailPage.tsx'), 'utf8');
  assert.match(projectDetail, /<article className="min-w-0 /);
  assert.match(projectDetail, /<div className="min-w-0 max-w-\[74ch\]">/);

  const dualMomentum = readFileSync(
    path.join(srcRoot, 'components/radar/DualMomentumSection.tsx'),
    'utf8'
  );
  assert.match(dualMomentum, /className="grid grid-cols-1 gap-5 lg:grid-cols-12"/);
  assert.equal(
    (dualMomentum.match(/className="min-w-0 space-y-4 lg:col-span-6"/g) ?? []).length,
    2
  );

  const homePage = readFileSync(path.join(srcRoot, 'pages/HomePage.tsx'), 'utf8');
  assert.match(
    homePage,
    /className="grid grid-cols-1 divide-y divide-line-subtle sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4"/
  );
  assert.match(
    homePage,
    /className="min-w-0 divide-y divide-line-subtle bg-surface sm:col-span-2"/
  );
});

test('Site-wide mobile adaptation guards prevent orbit overlap, cramped KPIs, and clipped tabs', () => {
  const css = readFileSync(path.join(srcRoot, 'index.css'), 'utf8');
  assert.match(
    css,
    /\.wormhole-orbit \.log-node\s*\{\s*max-width:\s*min\(220px,\s*calc\(50% - 6px\)\);/
  );

  const fedCycle = readFileSync(path.join(srcRoot, 'components/radar/FedCycleSection.tsx'), 'utf8');
  assert.match(fedCycle, /className="grid grid-cols-2 gap-2\.5 sm:grid-cols-3"/);
  assert.match(
    fedCycle,
    /col-span-2 min-w-0 rounded-xl border border-line-subtle bg-bg\/50 p-3 sm:col-span-1/
  );
  assert.match(fedCycle, /table className="w-full border-collapse whitespace-nowrap font-mono/);

  const dualMomentum = readFileSync(
    path.join(srcRoot, 'components/radar/DualMomentumSection.tsx'),
    'utf8'
  );
  assert.match(dualMomentum, /table className="w-full border-collapse whitespace-nowrap font-mono/);

  const stocksPage = readFileSync(path.join(srcRoot, 'pages/StocksPage.tsx'), 'utf8');
  assert.match(stocksPage, /mobileLabel:\s*'13F 持仓'/);
  assert.match(stocksPage, /mobileLabel:\s*'产业链·财报'/);

  const fundsPage = readFileSync(path.join(srcRoot, 'pages/FundsPage.tsx'), 'utf8');
  assert.match(fundsPage, /grid-cols-2 gap-x-3 gap-y-2 rounded-lg[\s\S]*sm:grid-cols-4 lg:hidden/);
  assert.match(fundsPage, /tr className="border-b border-line-subtle whitespace-nowrap/);
});
