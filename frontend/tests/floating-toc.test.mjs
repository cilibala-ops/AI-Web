import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const srcRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../src');

function loadTsModule(absPath, cache = new Map()) {
  if (cache.has(absPath)) return cache.get(absPath);
  const source = readFileSync(absPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const mod = { exports: {} };
  cache.set(absPath, mod.exports);
  vm.runInNewContext(outputText, {
    exports: mod.exports,
    module: mod,
    require(id) {
      if (id.endsWith('.css')) return {};
      if (id.startsWith('.')) {
        const base = path.resolve(path.dirname(absPath), id);
        for (const ext of ['.tsx', '.ts', '/index.tsx', '/index.ts']) {
          const candidate = base + ext;
          try {
            readFileSync(candidate);
            return loadTsModule(candidate, cache);
          } catch {
            // continue
          }
        }
      }
      return require(id);
    },
  });
  cache.set(absPath, mod.exports);
  return mod.exports;
}

const { buildRailTicks, computeScrollProgress, resolveActiveTocKey } = loadTsModule(
  path.join(srcRoot, 'components/layout/floatingTocMath.ts')
);
const { FloatingToc } = loadTsModule(path.join(srcRoot, 'components/layout/FloatingToc.tsx'));

test('resolveActiveTocKey tracks viewport position and bottom edge cleanly', () => {
  assert.equal(resolveActiveTocKey([]), '');
  assert.equal(
    resolveActiveTocKey(
      [
        { key: 'a', top: 240 },
        { key: 'b', top: 820 },
      ],
      { triggerOffset: 160 }
    ),
    'a'
  );
  assert.equal(
    resolveActiveTocKey(
      [
        { key: 'a', top: -300 },
        { key: 'b', top: 150 },
        { key: 'c', top: 680 },
      ],
      { triggerOffset: 160 }
    ),
    'b'
  );
  assert.equal(
    resolveActiveTocKey(
      [
        { key: 'a', top: -500 },
        { key: 'b', top: 200 },
        { key: 'c', top: 600 },
      ],
      { triggerOffset: 160, atBottom: true }
    ),
    'c'
  );
});

test('computeScrollProgress clamps bounds safely', () => {
  assert.equal(computeScrollProgress(0, 900, 900), 0);
  assert.equal(computeScrollProgress(500, 900, 2900), 25);
  assert.equal(computeScrollProgress(4000, 900, 2900), 100);
});

const plain = (value) => JSON.parse(JSON.stringify(value));

test('buildRailTicks preserves 1:1 ticks for concise lists and collapses long hierarchical TOCs', () => {
  assert.deepEqual(plain(buildRailTicks([], '')), []);

  const concise = [
    { key: 'etf-verdict', label: '今日信号研判' },
    { key: 'etf-charts', label: '份额变动与加仓指数' },
    { key: 'etf-pool', label: '宽基 ETF 跟踪池' },
    { key: 'etf-notes', label: '口径与合规说明' },
  ];
  assert.deepEqual(plain(buildRailTicks(concise, 'etf-pool')), [
    { key: 'etf-verdict', active: false },
    { key: 'etf-charts', active: false },
    { key: 'etf-pool', active: true },
    { key: 'etf-notes', active: false },
  ]);

  // Long hierarchical note TOC (>10 items with h2 + h3) collapses rail ticks to h2 chapters
  const hierarchical = [
    { key: 'ch1', label: '一、总览', level: 2 },
    { key: 'ch1-1', label: '1.1 基金', level: 3 },
    { key: 'ch1-2', label: '1.2 雷达', level: 3 },
    { key: 'ch2', label: '二、细节', level: 2 },
    { key: 'ch2-1', label: '2.1 策略', level: 3 },
    { key: 'ch2-2', label: '2.2 缓存', level: 3 },
    { key: 'ch2-3', label: '2.3 限频', level: 3 },
    { key: 'ch3', label: '三、复盘', level: 2 },
    { key: 'ch3-1', label: '3.1 总结', level: 3 },
    { key: 'ch3-2', label: '3.2 展望', level: 3 },
    { key: 'ch3-3', label: '3.3 附录', level: 3 },
  ];
  assert.deepEqual(plain(buildRailTicks(hierarchical, 'ch2-2')), [
    { key: 'ch1', active: false },
    { key: 'ch2', active: true },
    { key: 'ch3', active: false },
  ]);

  // Flat list exceeding maxTicks downsamples cleanly with exactly one active tick
  const huge = Array.from({ length: 24 }, (_, i) => ({
    key: `s${i + 1}`,
    label: `区块 ${i + 1}`,
    level: 2,
  }));
  const sampled = buildRailTicks(huge, 's24', 8);
  assert.equal(sampled.length, 8);
  assert.equal(sampled.filter((t) => t.active).length, 1);
  assert.equal(sampled[7].active, true);
});

test('FloatingToc SSR renders minimal tick rail, respects hideAboveLg, and skips empty lists', () => {
  const emptyHtml = renderToStaticMarkup(React.createElement(FloatingToc, { items: [] }));
  assert.equal(emptyHtml, '');

  const html = renderToStaticMarkup(
    React.createElement(FloatingToc, {
      items: [
        { key: 's1', label: '概览' },
        { key: 's2', label: '明细' },
        { key: 's3', label: '说明' },
      ],
      ariaLabel: '测试目录',
      hideAboveLg: true,
    })
  );
  assert.match(html, /floating-toc-root floating-toc-root--below-lg/);
  assert.match(html, /aria-label="测试目录（当前 1\/3）"/);
  assert.equal((html.match(/class="floating-toc-tick"/g) ?? []).length, 3);
});
