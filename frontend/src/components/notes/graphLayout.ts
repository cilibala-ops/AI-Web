import type { GraphEdge, KnowledgeGraph } from '../../lib/api';

export interface CategoryPalette {
  code: string;
  dark: string;
  darkRgb: string;
  light: string;
  lightRgb: string;
}

export const CATEGORY_PALETTES: readonly CategoryPalette[] = [
  {
    code: '01',
    dark: '#7CC4FA',
    darkRgb: '124, 196, 250',
    light: '#0369A1',
    lightRgb: '3, 105, 161',
  },
  {
    code: '02',
    dark: '#F2C17A',
    darkRgb: '242, 193, 122',
    light: '#B45309',
    lightRgb: '180, 83, 9',
  },
  {
    code: '03',
    dark: '#6EE7B7',
    darkRgb: '110, 231, 183',
    light: '#047857',
    lightRgb: '4, 120, 87',
  },
  {
    code: '04',
    dark: '#C4B5FD',
    darkRgb: '196, 181, 253',
    light: '#6D28D9',
    lightRgb: '109, 40, 217',
  },
  {
    code: '05',
    dark: '#FDA4AF',
    darkRgb: '253, 164, 175',
    light: '#BE123C',
    lightRgb: '190, 18, 60',
  },
  {
    code: '06',
    dark: '#67E8F9',
    darkRgb: '103, 232, 249',
    light: '#0E7490',
    lightRgb: '14, 116, 144',
  },
];

export interface LayoutNode {
  idx: number;
  id: string;
  type: 'note' | 'tag';
  label: string;
  shortLabel: string;
  slug?: string;
  category: string;
  palette: CategoryPalette;
  weight: number;
  degree: number;
  radius: number;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  boxW: number;
  boxH: number;
  phaseX: number;
  phaseY: number;
}

export interface LayoutEdge {
  sourceIdx: number;
  targetIdx: number;
  sourceId: string;
  targetId: string;
  kind: GraphEdge['kind'];
  sameCluster: boolean;
  curveAmp: number;
  curveSign: 1 | -1;
}

export interface ClusterRegion {
  category: string;
  palette: CategoryPalette;
  x: number;
  y: number;
  z: number;
  radius: number;
  count: number;
}

export interface GraphLayoutResult {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  clusters: ClusterRegion[];
  adjacency: Map<string, Set<string>>;
  sharedTagCount: number;
  isolatedTagCount: number;
  noteCount: number;
}

export interface ComputeLayoutOptions {
  width: number;
  height: number;
  showSharedTags: boolean;
}

/**
 * Produce a clean short label for canvas display.
 * Prefers the crisp prefix before a Chinese/ASCII colon when it has natural length.
 */
export function shortenNoteLabel(title: string, maxChars = 14): string {
  const trimmed = title.trim();
  const chars = Array.from(trimmed);
  if (chars.length <= maxChars) return trimmed;

  const colonIdx = trimmed.search(/[：:]/);
  if (colonIdx >= 6 && colonIdx <= maxChars + 2) {
    return trimmed.slice(0, colonIdx).trim();
  }
  const cut = chars.slice(0, maxChars - 1).join('');
  const rest = trimmed.slice(cut.length);
  // Keep dotted names and versioned terms (Three.js, iOS 27) together.
  let prefix = cut;
  if (/^\s*\d/.test(rest) && /[a-zA-Z]\s*\d*$/.test(cut)) {
    prefix = cut.replace(/[a-zA-Z0-9_.+#-]+(?:\s+\d*)?$/, '');
  } else if (/^[a-zA-Z0-9_+#]|^[.-][a-zA-Z0-9]/.test(rest)) {
    prefix = cut.replace(/[a-zA-Z0-9_.+#-]+$/, '');
  }
  const clean = prefix.replace(/[\s\p{P}]+$/u, '');
  return `${clean || cut.trimEnd()}…`;
}

export interface ProjectedPoint {
  sx: number;
  sy: number;
  z: number;
  persp: number;
}

const FOCAL_LENGTH = 780;

export function perspectiveScale(z: number) {
  return FOCAL_LENGTH / Math.max(FOCAL_LENGTH + z, 180);
}

/** Share one camera transform across the entire frame, including orbital ticks. */
export function createGraphProjector(
  width: number,
  height: number,
  yaw: number,
  pitch: number,
  scale: number
) {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosX = Math.cos(pitch);
  const sinX = Math.sin(pitch);
  return (ox: number, oy: number, oz: number): ProjectedPoint => {
    const x1 = ox * cosY + oz * sinY;
    const z1 = -ox * sinY + oz * cosY;
    const y2 = oy * cosX - z1 * sinX;
    const z = oy * sinX + z1 * cosX;
    const persp = perspectiveScale(z);
    return {
      sx: width / 2 + x1 * persp * scale,
      sy: height / 2 + y2 * persp * scale,
      z,
      persp,
    };
  };
}

export interface ScreenLabel {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  /** Half-size of the projected symbol. A heading has no symbol. */
  radius: number;
  focused?: boolean;
  dimmed?: boolean;
}

interface LabelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Camera z increases away from the viewer. Work only in CSS pixels after projection. */
export function resolveScreenLabels<T extends ScreenLabel>(
  labels: readonly T[],
  width: number,
  height: number,
  obstacles: readonly LabelRect[] = []
) {
  const placed: Array<LabelRect & { label: T; offset: boolean }> = [];
  const occupied = [...obstacles];
  const margin = 5;
  const gap = 3;
  const visible = labels.filter((l) => l.x >= 0 && l.x <= width && l.y >= 0 && l.y <= height);
  for (const { x, y, radius } of visible) {
    if (radius > 0) {
      occupied.push({ left: x - radius, top: y - radius, width: radius * 2, height: radius * 2 });
    }
  }

  visible.sort(
    (a, b) =>
      Number(!!b.focused) - Number(!!a.focused) ||
      Number(!!a.dimmed) - Number(!!b.dimmed) ||
      a.z - b.z
  );
  for (const label of visible) {
    const { x, y, width: w, height: h, radius } = label;
    if (w > width - 2 * margin) continue;
    const centered = x - w / 2;
    const below = y + radius + 5;
    const above = y - radius - 5 - h;
    const shift = Math.min(w * 0.4, 54);
    const slots =
      radius === 0
        ? [
            [0, y - h / 2],
            [0, y - h * 1.7],
            [0, y + h * 0.7],
            [-shift, y - h / 2],
            [shift, y - h / 2],
          ]
        : [
            [0, below],
            [0, above],
            [-shift / 2, below],
            [shift / 2, below],
            [-shift, below],
            [shift, below],
            [-shift, above],
            [shift, above],
            [0, below + h / 2],
            [0, above - h / 2],
            [0, below + h + gap],
            [0, above - h - gap],
            [w / 2 + radius + 6, y - h / 2],
            [-w / 2 - radius - 6, y - h / 2],
          ];
    for (const [dx, top] of slots) {
      if (top < margin || top + h > height - margin) continue;
      const left = Math.max(margin, Math.min(width - margin - w, centered + dx));
      if (
        occupied.some(
          (r) =>
            left < r.left + r.width + gap &&
            left + w + gap > r.left &&
            top < r.top + r.height + gap &&
            top + h + gap > r.top
        )
      )
        continue;
      const rect = { left, top, width: w, height: h };
      const offset = radius > 0 && (Math.abs(left - centered) > 1 || top !== below);
      occupied.push(rect);
      placed.push({ ...rect, label, offset });
      break;
    }
    // Omit crowded lower-priority text for this frame. The star stays interactive.
  }
  return placed;
}

function estimateTextWidth(text: string, isNote: boolean): number {
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 127 ? (isNote ? 11.8 : 9.8) : isNote ? 6.8 : 6.2;
  }
  return width;
}

function resolveClusterAnchors(
  count: number,
  width: number,
  height: number
): Array<{ x: number; y: number }> {
  if (count <= 1) {
    return [{ x: width * 0.5, y: height * 0.52 }];
  }
  if (count === 2) {
    return [
      { x: width * 0.31, y: height * 0.52 },
      { x: width * 0.69, y: height * 0.52 },
    ];
  }
  if (count === 3) {
    return [
      { x: width * 0.28, y: height * 0.46 },
      { x: width * 0.58, y: height * 0.68 },
      { x: width * 0.77, y: height * 0.36 },
    ];
  }
  if (count === 4) {
    return [
      { x: width * 0.26, y: height * 0.49 },
      { x: width * 0.61, y: height * 0.67 },
      { x: width * 0.82, y: height * 0.36 },
      { x: width * 0.54, y: height * 0.24 },
    ];
  }

  const anchors: Array<{ x: number; y: number }> = [];
  const rx = width * 0.32;
  const ry = height * 0.3;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 - Math.PI * 0.72;
    anchors.push({
      x: width * 0.5 + Math.cos(angle) * rx,
      y: height * 0.52 + Math.sin(angle) * ry,
    });
  }
  return anchors;
}

export function computeClusteredGraph(
  graph: KnowledgeGraph,
  options: ComputeLayoutOptions
): GraphLayoutResult {
  const width = Math.max(options.width, 240);
  const height = Math.max(options.height, 260);
  const compact = width < 560;

  const noteNodesRaw = graph.nodes.filter((n) => n.type === 'note');
  const tagNodesRaw = graph.nodes.filter((n) => n.type === 'tag');

  // Count how many distinct notes link to each tag
  const tagNoteCounts = new Map<string, number>();
  const noteRelatedCounts = new Map<string, number>();
  for (const e of graph.edges) {
    if (e.kind === 'tag') {
      const tagId = e.target.startsWith('tag:') ? e.target : e.source;
      tagNoteCounts.set(tagId, (tagNoteCounts.get(tagId) ?? 0) + 1);
    } else if (e.kind === 'related') {
      noteRelatedCounts.set(e.source, (noteRelatedCounts.get(e.source) ?? 0) + 1);
      noteRelatedCounts.set(e.target, (noteRelatedCounts.get(e.target) ?? 0) + 1);
    }
  }

  const sharedTagsRaw = tagNodesRaw.filter((t) => (tagNoteCounts.get(t.id) ?? 0) >= 2);
  const sharedTagCount = sharedTagsRaw.length;
  const isolatedTagCount = Math.max(0, tagNodesRaw.length - sharedTagCount);

  // Group notes by category, sorted by category size descending for balanced quadrant assignment
  const notesByCategory = new Map<string, typeof noteNodesRaw>();
  for (const n of noteNodesRaw) {
    const cat = n.category?.trim() || '未分类';
    const list = notesByCategory.get(cat);
    if (list) list.push(n);
    else notesByCategory.set(cat, [n]);
  }

  const sortedCategories = Array.from(notesByCategory.entries()).sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length;
    return a[0].localeCompare(b[0], 'zh-CN');
  });

  const anchors = resolveClusterAnchors(sortedCategories.length, width, height);
  const categoryPaletteMap = new Map<string, CategoryPalette>();
  const nodes: LayoutNode[] = [];

  sortedCategories.forEach(([category, members], catIdx) => {
    const basePalette = CATEGORY_PALETTES[catIdx % CATEGORY_PALETTES.length];
    const palette: CategoryPalette = {
      ...basePalette,
      code: String(catIdx + 1).padStart(2, '0'),
    };
    categoryPaletteMap.set(category, palette);

    const anchor = anchors[catIdx] ?? { x: width * 0.5, y: height * 0.52 };
    const clusterDepths = [38, -42, 24, -56, 48, -28];
    const baseZ = clusterDepths[catIdx % clusterDepths.length];
    const ringScaleX = Math.min(width * 0.175, height * 0.43);
    const ringScaleY = Math.min(height * 0.28, width * 0.29);

    members.forEach((n, mIdx) => {
      let x = anchor.x;
      let y = anchor.y;
      let localZ = 0;
      if (members.length === 2) {
        x += (mIdx === 0 ? -1 : 1) * ringScaleX * 0.34;
        y += (mIdx === 0 ? -1 : 1) * ringScaleY * 0.32;
        localZ = mIdx === 0 ? 34 : -34;
      } else if (members.length === 3) {
        const ang = -Math.PI / 2 + mIdx * ((Math.PI * 2) / 3) + 0.13;
        x += Math.cos(ang) * ringScaleX * 0.74;
        y += Math.sin(ang) * ringScaleY * 0.68;
        localZ = Math.sin(ang * 1.3 + catIdx) * 44;
      } else if (members.length > 3) {
        const ang = (mIdx / members.length) * Math.PI * 2 - 0.32;
        const factor = mIdx % 2 === 0 ? 1 : 0.9;
        x = anchor.x + Math.cos(ang) * ringScaleX * factor;
        y = anchor.y + Math.sin(ang) * ringScaleY * factor;
        localZ = Math.sin(ang * 1.7 + mIdx * 0.8) * 58;
      }

      const shortLabel = shortenNoteLabel(n.label, compact ? 10 : 14);
      const degree = noteRelatedCounts.get(n.id) ?? 0;
      const boxW = Math.min(estimateTextWidth(shortLabel, true) + 14, compact ? 124 : 172);
      const z = baseZ + localZ;

      nodes.push({
        idx: nodes.length,
        id: n.id,
        type: 'note',
        label: n.label,
        shortLabel,
        slug: n.slug,
        category,
        palette,
        weight: n.weight,
        degree,
        radius: 6 + Math.min(degree, 5) * 0.85,
        x,
        y,
        z,
        // Tether relaxation to individual orbital positions so it preserves the spread.
        homeX: x,
        homeY: y,
        homeZ: baseZ,
        boxW,
        boxH: 34,
        phaseX: nodes.length * 1.47 + 0.3,
        phaseY: nodes.length * 2.13 + 0.9,
      });
    });
  });

  const nodeById = new Map<string, LayoutNode>();
  for (const n of nodes) nodeById.set(n.id, n);

  if (options.showSharedTags) {
    const tagPalette: CategoryPalette = {
      code: 'TG',
      dark: '#94A3B8',
      darkRgb: '148, 163, 184',
      light: '#64748B',
      lightRgb: '100, 116, 139',
    };

    sharedTagsRaw.forEach((t, tIdx) => {
      const linkedNotes: LayoutNode[] = [];
      for (const e of graph.edges) {
        if (e.kind !== 'tag') continue;
        if (e.target === t.id) {
          const noteNode = nodeById.get(e.source);
          if (noteNode) linkedNotes.push(noteNode);
        } else if (e.source === t.id) {
          const noteNode = nodeById.get(e.target);
          if (noteNode) linkedNotes.push(noteNode);
        }
      }

      const avgX =
        linkedNotes.length > 0
          ? linkedNotes.reduce((sum, item) => sum + item.x, 0) / linkedNotes.length
          : width * 0.5;
      const avgY =
        linkedNotes.length > 0
          ? linkedNotes.reduce((sum, item) => sum + item.y, 0) / linkedNotes.length
          : height * 0.52;
      const avgZ =
        linkedNotes.length > 0
          ? linkedNotes.reduce((sum, item) => sum + item.z, 0) / linkedNotes.length
          : 0;

      const angle = tIdx * 2.17 + 0.4;
      const shortLabel = t.label.length > 14 ? `${t.label.slice(0, 13)}…` : t.label;
      const boxW = Math.min(estimateTextWidth(shortLabel, false) + 12, 118);
      const tagZ = avgZ + Math.cos(tIdx * 1.9) * 32;

      const tagNode: LayoutNode = {
        idx: nodes.length,
        id: t.id,
        type: 'tag',
        label: t.label,
        shortLabel,
        category: '',
        palette: tagPalette,
        weight: t.weight,
        degree: tagNoteCounts.get(t.id) ?? 0,
        radius: 3.4 + Math.min(tagNoteCounts.get(t.id) ?? 2, 5) * 0.25,
        x: avgX + Math.cos(angle) * 32,
        y: avgY + Math.sin(angle) * 26,
        z: tagZ,
        homeX: avgX,
        homeY: avgY,
        homeZ: avgZ,
        boxW,
        boxH: 22,
        phaseX: tIdx * 1.31 + 1.2,
        phaseY: tIdx * 1.87 + 0.5,
      };
      nodes.push(tagNode);
      nodeById.set(tagNode.id, tagNode);
    });
  }

  // Build visible edges
  const edges: LayoutEdge[] = [];
  const adjacency = new Map<string, Set<string>>();
  for (let i = 0; i < graph.edges.length; i++) {
    const e = graph.edges[i];
    if (e.kind === 'tag' && !options.showSharedTags) continue;
    const s = nodeById.get(e.source);
    const t = nodeById.get(e.target);
    if (!s || !t) continue;
    if (!adjacency.has(s.id)) adjacency.set(s.id, new Set());
    if (!adjacency.has(t.id)) adjacency.set(t.id, new Set());
    adjacency.get(s.id)?.add(t.id);
    adjacency.get(t.id)?.add(s.id);

    const sameCluster = s.type === 'note' && t.type === 'note' && s.category === t.category;
    edges.push({
      sourceIdx: s.idx,
      targetIdx: t.idx,
      sourceId: s.id,
      targetId: t.id,
      kind: e.kind,
      sameCluster,
      curveAmp: e.kind === 'tag' ? 8 : sameCluster ? 11 : 20,
      curveSign: i % 2 === 0 ? 1 : -1,
    });
  }

  // Deterministic relaxation with rectangular label bounding-box collision avoidance
  const vx = new Float64Array(nodes.length);
  const vy = new Float64Array(nodes.length);
  const marginX = compact ? Math.min(64, width * 0.13) : 92;
  const marginTop = 62;
  const marginBottom = 76;

  for (let step = 0; step < 160; step++) {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy + 25;
        const dist = Math.sqrt(distSq);

        const baseRepulse =
          a.type === 'note' && b.type === 'note'
            ? a.category === b.category
              ? 8200
              : 10600
            : a.type === 'note' || b.type === 'note'
              ? 2800
              : 1900;
        const force = Math.min(baseRepulse / distSq, 7);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        vx[i] -= fx;
        vy[i] -= fy;
        vx[j] += fx;
        vy[j] += fy;

        // Rectangular label bounding-box separation
        const minX = (a.boxW + b.boxW) * 0.49;
        const minY = (a.boxH + b.boxH) * 0.56;
        const overlapX = minX - Math.abs(dx);
        const overlapY = minY - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          if (overlapX < overlapY) {
            const push = overlapX * 0.17 * (dx >= 0 ? 1 : -1);
            vx[i] -= push;
            vx[j] += push;
          } else {
            const push = overlapY * 0.24 * (dy >= 0 ? 1 : -1);
            vy[i] -= push;
            vy[j] += push;
          }
        }
      }
    }

    // Gentle attraction along intra-cluster related edges & tag bridges
    for (const e of edges) {
      const s = nodes[e.sourceIdx];
      const t = nodes[e.targetIdx];
      const dx = t.x - s.x;
      const dy = t.y - s.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (e.kind === 'tag') {
        const spring = (dist - 82) * 0.014;
        const fx = (dx / dist) * spring;
        const fy = (dy / dist) * spring;
        vx[e.sourceIdx] += fx * 0.35;
        vy[e.sourceIdx] += fy * 0.35;
        vx[e.targetIdx] -= fx;
        vy[e.targetIdx] -= fy;
      } else if (e.sameCluster) {
        const spring = (dist - Math.min(width * 0.18, 192)) * 0.006;
        const fx = (dx / dist) * spring;
        const fy = (dy / dist) * spring;
        vx[e.sourceIdx] += fx;
        vy[e.sourceIdx] += fy;
        vx[e.targetIdx] -= fx;
        vy[e.targetIdx] -= fy;
      }
    }

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const homePull = n.type === 'note' ? 0.042 : 0.028;
      vx[i] += (n.homeX - n.x) * homePull;
      vy[i] += (n.homeY - n.y) * homePull;
      vx[i] *= 0.76;
      vy[i] *= 0.76;

      const speed = Math.hypot(vx[i], vy[i]);
      if (speed > 9) {
        vx[i] = (vx[i] / speed) * 9;
        vy[i] = (vy[i] / speed) * 9;
      }

      n.x = Math.max(marginX, Math.min(width - marginX, n.x + vx[i]));
      n.y = Math.max(marginTop, Math.min(height - marginBottom, n.y + vy[i]));
    }
  }

  // Compute tight semantic cluster envelopes from settled note positions
  const clusters: ClusterRegion[] = sortedCategories.map(([category]) => {
    const palette = categoryPaletteMap.get(category) ?? CATEGORY_PALETTES[0];
    const members = nodes.filter((n) => n.type === 'note' && n.category === category);
    const cx = members.reduce((sum, m) => sum + m.x, 0) / Math.max(members.length, 1);
    const cy = members.reduce((sum, m) => sum + m.y, 0) / Math.max(members.length, 1);
    const cz = members.reduce((sum, m) => sum + m.z, 0) / Math.max(members.length, 1);
    let maxDist = 48;
    for (const m of members) {
      maxDist = Math.max(maxDist, Math.hypot(m.x - cx, m.y - cy) + 40);
    }
    return {
      category,
      palette,
      x: cx,
      y: cy,
      z: cz,
      radius: Math.min(maxDist, Math.min(width * 0.25, height * 0.44)),
      count: members.length,
    };
  });

  return {
    nodes,
    edges,
    clusters,
    adjacency,
    sharedTagCount,
    isolatedTagCount,
    noteCount: noteNodesRaw.length,
  };
}
