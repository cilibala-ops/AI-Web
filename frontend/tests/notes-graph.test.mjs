import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeClusteredGraph,
  createGraphProjector,
  resolveScreenLabels,
  shortenNoteLabel,
} from '../src/components/notes/graphLayout.ts';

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

test('short labels respect mixed-language names, versions and punctuation', () => {
  const title = '创意 Web 网站中的 Three.js 3D 交互与性能平衡实践';
  assert.equal(shortenNoteLabel(title), '创意 Web 网站中的…');
  assert.equal(shortenNoteLabel(title, 18), '创意 Web 网站中的…');
  assert.equal(shortenNoteLabel('在 Web 端复刻 iOS 27 液态玻璃'), '在 Web 端复刻…');
  assert.equal(shortenNoteLabel('在 Web 端复刻 iOS 27 液态玻璃', 16), '在 Web 端复刻…');
  assert.equal(shortenNoteLabel('从直线列表到 WebGL 时空虫洞'), '从直线列表到 WebGL…');
  assert.equal(shortenNoteLabel('从零开始， 「前端设计」入门', 8), '从零开始…');
});

function constellation() {
  const nodes = ['前端与图形', '工程架构', '量化与投资', '思维与方法'].flatMap((category, i) =>
    Array.from({ length: [6, 3, 2, 1][i] }, (_, j) => ({
      type: 'note',
      category,
      id: category + j,
      label: '长标题用于测试星图中笔记间的距离',
      weight: 4,
    }))
  );
  const edges = nodes.flatMap((n, i) =>
    nodes
      .slice(i + 1)
      .filter((m) => m.category === n.category)
      .map((m) => ({ source: n.id, target: m.id, kind: 'related' }))
  );
  return { nodes, edges };
}

test('three- and six-note clusters spread out even when all members are linked', () => {
  for (const width of [960, 1196]) {
    const { nodes, clusters } = computeClusteredGraph(constellation(), {
      width,
      height: 520,
      showSharedTags: false,
    });
    for (const cluster of clusters.slice(0, 2)) {
      const group = nodes.filter((n) => n.category === cluster.category);
      const xs = group.map((n) => n.x);
      assert.ok(Math.max(...xs) - Math.min(...xs) > width * (group.length === 6 ? 0.23 : 0.17));
      assert.ok(new Set(group.map((n) => Math.round(n.z))).size >= 3);
      for (const [i, n] of group.entries()) {
        assert.ok(n.x >= 92 && n.x <= width - 92 && n.y >= 62 && n.y <= 444);
        for (const m of group.slice(i + 1)) {
          assert.ok(Math.hypot(n.x - m.x, n.y - m.y) > 85);
        }
      }
    }
  }
});

function assertClear(rects, width, height) {
  for (const [i, a] of rects.entries()) {
    assert.ok(a.left >= 0 && a.top >= 0 && a.left + a.width <= width && a.top + a.height <= height);
    for (const b of rects.slice(i + 1)) {
      assert.ok(
        a.left + a.width <= b.left ||
          b.left + b.width <= a.left ||
          a.top + a.height <= b.top ||
          b.top + b.height <= a.top,
        'visible rectangles overlap'
      );
    }
  }
}

test('projected labels prioritize focus then near depth, try alternate slots and cull only when crowded', () => {
  const base = { x: 180, y: 110, radius: 12, width: 132, height: 20 };
  const far = { ...base, z: 80 };
  const near = { ...base, z: -30 };
  const focused = { ...base, z: 150, focused: true };
  const input = Object.freeze([far, near, focused]);
  const placed = resolveScreenLabels(input, 360, 220);
  assert.deepEqual(
    placed.map((r) => r.label),
    [focused, near, far]
  );
  assert.ok(placed[0].top > base.y && !placed[0].offset);
  assert.ok(placed[1].top < base.y && placed[1].offset);
  assert.ok(placed[2].offset);
  assertClear(placed, 360, 220);
  const crowded = Array.from({ length: 20 }, (_, z) => ({ ...base, z }));
  const visible = resolveScreenLabels(crowded, 360, 220);
  assert.ok(visible.length >= 3 && visible.length < crowded.length);
  assert.deepEqual(visible, resolveScreenLabels(crowded, 360, 220));
  assertClear(visible, 360, 220);
});

test('screen slots avoid the preview, star cores and canvas edges', () => {
  const card = { left: 160, top: 130, width: 160, height: 90 };
  const star = { x: 295, y: 100, z: 0, width: 140, height: 20, radius: 12 };
  const other = { ...star, x: 240, y: 65, z: 2 };
  const placed = resolveScreenLabels([star, other, { ...star, x: -3 }], 320, 220, [card]);
  assert.equal(placed.length, 2);
  assert.ok(placed.every((r) => r.offset));
  assertClear(
    [
      ...placed,
      card,
      ...[star, other].map((s) => ({ left: s.x - 12, top: s.y - 12, width: 24, height: 24 })),
    ],
    320,
    220
  );
});

test('visible labels remain disjoint through a full orbit, tilt and zoom on wide and compact canvases', () => {
  for (const [width, height] of [
    [1100, 520],
    [340, 440],
  ]) {
    const { nodes } = computeClusteredGraph(constellation(), {
      width,
      height,
      showSharedTags: false,
    });
    for (let frame = 0; frame < 120; frame++) {
      const yaw = (frame * Math.PI) / 60;
      const pitch = 0.16 + Math.sin(yaw * 2) * 0.68;
      const zoom = 1 + Math.sin(yaw) * 0.35;
      const project = createGraphProjector(width, height, yaw, pitch, zoom);
      const labels = nodes.map((n) => {
        const { sx, sy, z, persp } = project(n.x - width / 2, n.y - height / 2, n.z);
        return {
          x: sx,
          y: sy,
          z,
          width: n.boxW,
          height: 21,
          radius: (n.radius + 4.5) * 1.2 * Math.sqrt(zoom * persp),
        };
      });
      const placed = resolveScreenLabels(labels, width, height);
      if (frame === 0 && width === 1100) assert.equal(placed.length, nodes.length);
      assert.ok(placed.length > 0);
      assertClear(placed, width, height);
    }
  }
});
