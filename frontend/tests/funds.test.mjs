import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import * as api from '../src/lib/api.ts';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../src/pages/FundsPage.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.ReactJSX,
  },
});

function renderFund(fund) {
  const page = {};
  const data = {
    funds: [
      { code: '100003', name: '示例D', shareClass: 'D', indexType: 'sp500', feeRate: '', ...fund },
    ],
    summary: {
      totalFunds: 1,
      suspendedCount: 0,
      purchasableCount: fund.status === 'pending' ? 0 : 1,
    },
    events: [],
  };
  vm.runInNewContext(outputText, {
    exports: page,
    require(id) {
      // Start with the fixture's detail row expanded.
      if (id === 'react')
        return {
          ...React,
          useState: (initial) => React.useState(initial === null ? '100003' : initial),
        };
      if (id === '../lib/api') return { ...api, readSWRCache: () => data };
      if (id === '../lib/theme')
        return {
          useTheme: () => ({ themeId: 'porcelain' }),
          isWormholeTheme: (v) => v === 'wormhole' || v === 'wormhole-void',
        };
      if (id === '../components/layout/FloatingToc') return { FloatingToc: () => null };
      return id.startsWith('.') ? {} : require(id);
    },
  });
  return renderToStaticMarkup(React.createElement(page.FundsPage))
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ');
}

test('new direct amounts, agency amounts and legacy unknown amounts stay separate', () => {
  const event = {
    changeType: 'added',
    newStatus: 'limited',
    newLimit: 200,
    detectedAt: '2026-12-24',
  };
  const text = renderFund({
    status: 'limited',
    directDailyLimit: 200,
    effectiveDailyLimit: null,
    history: [
      { ...event, id: 1, limitChannel: 'direct' },
      { ...event, id: 2, limitChannel: 'agency' },
      { ...event, id: 3 },
    ],
  });
  assert.ok(text.includes('限大额申购 — 200 元/日 新增跟踪 初始直销额度'));
  assert.ok(text.includes('限大额申购 200 元/日 — 新增跟踪'));
  assert.ok(text.includes('限大额申购 — — 新增跟踪 初始额度：200 元/日（渠道未记录）'));
});

test('a pending row is not displayed as a suspended fund', () => {
  const text = renderFund({ status: 'pending', stale: true });
  assert.ok(text.includes('等待同步 — — 当前'));
  assert.ok(text.includes('暂停申购 0% 暂停'));
});
