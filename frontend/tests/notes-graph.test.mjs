import assert from 'node:assert/strict';
import test from 'node:test';
import { computeClusteredGraph, shortenNoteLabel } from '../src/components/notes/graphLayout.ts';

function sampleGraph() {
  return {
    nodes: [
      {
        id: 'note:a',
        label: '零界面改动下的全链路性能优化：如何让 3D 时空虫洞改动日志实现秒开',
        type: 'note',
        category: '前端与图形',
        slug: 'a',
        weight: 5,
      },
      {
        id: 'note:b',
        label: '在 Web 端复刻 iOS 27 液态玻璃（Liquid Glass）：光学折射架构与实战踩坑复盘',
        type: 'note',
        category: '前端与图形',
        slug: 'b',
        weight: 5,
      },
      {
        id: 'note:c',
        label: '在 2核2G 服务器上打造 40MB 常驻内存的前后端分离架构',
        type: 'note',
        category: '工程架构',
        slug: 'c',
        weight: 4,
      },
      {
        id: 'note:d',
        label: 'QDII 场外基金限购机制与纳指/标普配置实战笔记',
        type: 'note',
        category: '量化与投资',
        slug: 'd',
        weight: 4,
      },
      { id: 'tag:React', label: '#React', type: 'tag', weight: 3 },
      { id: 'tag:孤立标签1', label: '#孤立标签1', type: 'tag', weight: 2 },
      { id: 'tag:孤立标签2', label: '#孤立标签2', type: 'tag', weight: 2 },
    ],
    edges: [
      { source: 'note:a', target: 'note:b', kind: 'related' },
      { source: 'note:a', target: 'note:c', kind: 'related' },
      { source: 'note:c', target: 'note:d', kind: 'related' },
      { source: 'note:a', target: 'tag:React', kind: 'tag' },
      { source: 'note:b', target: 'tag:React', kind: 'tag' },
      { source: 'note:a', target: 'tag:孤立标签1', kind: 'tag' },
      { source: 'note:d', target: 'tag:孤立标签2', kind: 'tag' },
    ],
  };
}

test('shortenNoteLabel prefers concise Chinese colon prefix when natural length', () => {
  assert.equal(
    shortenNoteLabel('从碎片收藏到知识星图：构建可长期复利的个人数字花园', 14),
    '从碎片收藏到知识星图'
  );
  assert.equal(
    shortenNoteLabel('多智能体编程实战：如何用 Gemini 统筹驾驭 Codex', 14),
    '多智能体编程实战'
  );
  assert.equal(shortenNoteLabel('短标题', 14), '短标题');
  const truncated = shortenNoteLabel('这是一个没有冒号而且非常非常非常长的标题文本', 10);
  assert.equal(truncated.length, 10);
  assert.ok(truncated.endsWith('…'));
});

test('computeClusteredGraph defaults to note-only mode and counts shared vs isolated tags', () => {
  const layout = computeClusteredGraph(sampleGraph(), {
    width: 960,
    height: 520,
    showSharedTags: false,
  });

  assert.equal(layout.noteCount, 4);
  assert.equal(layout.sharedTagCount, 1);
  assert.equal(layout.isolatedTagCount, 2);
  assert.equal(
    layout.nodes.every((n) => n.type === 'note'),
    true
  );
  assert.equal(
    layout.edges.every((e) => e.kind === 'related'),
    true
  );
  assert.equal(layout.clusters.length, 3);
  assert.equal(layout.clusters[0].category, '前端与图形');
  assert.equal(layout.clusters[0].count, 2);
});

test('computeClusteredGraph includes only shared tags (degree >= 2) when showSharedTags is true', () => {
  const layout = computeClusteredGraph(sampleGraph(), {
    width: 960,
    height: 520,
    showSharedTags: true,
  });

  const tagNodes = layout.nodes.filter((n) => n.type === 'tag');
  assert.equal(tagNodes.length, 1);
  assert.equal(tagNodes[0].id, 'tag:React');
  assert.equal(layout.edges.filter((e) => e.kind === 'tag').length, 2);
});

test('computeClusteredGraph keeps all nodes within canvas margins and separates note labels', () => {
  const layout = computeClusteredGraph(sampleGraph(), {
    width: 960,
    height: 520,
    showSharedTags: true,
  });

  for (const n of layout.nodes) {
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z));
    assert.ok(n.x >= 60 && n.x <= 900, `node ${n.id} x out of bounds: ${n.x}`);
    assert.ok(n.y >= 40 && n.y <= 480, `node ${n.id} y out of bounds: ${n.y}`);
    assert.ok(n.z >= -160 && n.z <= 160, `node ${n.id} z out of bounds: ${n.z}`);
  }
  const uniqueDepths = new Set(layout.clusters.map((c) => Math.round(c.z)));
  assert.ok(uniqueDepths.size >= 2, 'clusters should occupy staggered 3D depth tiers');

  // Note hubs should have non-overlapping bounding boxes
  const notes = layout.nodes.filter((n) => n.type === 'note');
  for (let i = 0; i < notes.length; i++) {
    for (let j = i + 1; j < notes.length; j++) {
      const a = notes[i];
      const b = notes[j];
      const dx = Math.abs(a.x - b.x);
      const dy = Math.abs(a.y - b.y);
      assert.ok(
        dx > 40 || dy > 26,
        `notes ${a.id} and ${b.id} are too close: dx=${dx.toFixed(1)}, dy=${dy.toFixed(1)}`
      );
    }
  }
});
