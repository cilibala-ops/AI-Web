import { ArrowUpRight, RotateCcw, Tags, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import milkyWaySky from '../../assets/milky-way-sky.jpg';
import wormholeSky from '../../assets/wormhole-sky.jpg';
import type { KnowledgeGraph as GraphData, NoteMeta } from '../../lib/api';
import { isWormholeTheme, useTheme } from '../../lib/theme';
import {
  type ClusterRegion,
  computeClusteredGraph,
  type GraphLayoutResult,
  type LayoutNode,
} from './graphLayout';

interface DustStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  depth: number;
  twinkleSpeed: number;
  twinklePhase: number;
  breather: boolean;
  rgb: string;
}

interface EdgePulse {
  edgeIdx: number;
  t: number;
  speed: number;
  dir: 1 | -1;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  len: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
  rgb: string;
}

interface LiveNode extends LayoutNode {
  vx: number;
  vy: number;
  restX: number;
  restY: number;
  freqX: number;
  freqY: number;
  orbitAngle: number;
  orbitSpeed: number;
}

interface Props {
  graph: GraphData;
  notes?: NoteMeta[];
  activeCategory?: string;
  activeTag?: string;
  onSelectNote: (slug: string) => void;
  onSelectTag?: (tag: string) => void;
  onSelectCategory?: (category: string) => void;
}

const STAR_SPECTRUM = [
  '207, 228, 255',
  '248, 250, 255',
  '255, 232, 188',
  '168, 202, 255',
  '232, 240, 255',
];

function createDustField(): DustStar[] {
  return Array.from({ length: 88 }, (_, i) => {
    const layer = i < 58 ? 0 : i < 82 ? 1 : 2;
    const hash1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    const hash2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
    return {
      x: hash1 - Math.floor(hash1),
      y: hash2 - Math.floor(hash2),
      vx: ((layer === 0 ? 0.0005 : layer === 1 ? 0.0012 : 0.0018) * (i % 2 === 0 ? 1 : -0.65)) / 60,
      vy: ((layer === 0 ? 0.0003 : 0.0008) * (i % 3 === 0 ? -1 : 1)) / 60,
      r:
        layer === 0
          ? 0.5 + (i % 3) * 0.14
          : layer === 1
            ? 0.85 + (i % 3) * 0.18
            : 1.25 + (i % 2) * 0.25,
      alpha:
        layer === 0
          ? 0.2 + (i % 5) * 0.06
          : layer === 1
            ? 0.38 + (i % 4) * 0.08
            : 0.65 + (i % 3) * 0.08,
      depth: layer === 0 ? 0.2 : layer === 1 ? 0.52 : 0.88,
      twinkleSpeed: 0.72 + (i % 8) * 0.24,
      twinklePhase: i * 1.91,
      breather: layer === 2,
      rgb: STAR_SPECTRUM[i % STAR_SPECTRUM.length],
    };
  });
}

const MIN_SCALE = 0.65;
const MAX_SCALE = 2.2;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function KnowledgeGraph({
  graph,
  notes = [],
  activeCategory = '全部',
  activeTag = '',
  onSelectNote,
  onSelectTag,
  onSelectCategory,
}: Props) {
  const { theme, themeId, wormholeMode, wormholeBrightness } = useTheme();
  const isLight = theme.mode === 'light';
  const wormhole = isWormholeTheme(themeId);
  const voidWormhole = themeId === 'wormhole-void';
  const reading = wormhole && wormholeMode === 'reading';
  const brightness = wormholeBrightness / 100;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bgLayerRef = useRef<HTMLDivElement>(null);

  const [showSharedTags, setShowSharedTags] = useState(false);
  const [hoveredText, setHoveredText] = useState('');
  const [lockedNodeId, setLockedNodeId] = useState<string | null>(null);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [summaryStats, setSummaryStats] = useState<{
    clusters: ClusterRegion[];
    sharedTagCount: number;
    isolatedTagCount: number;
    adjacencyCounts: Map<string, number>;
  }>({
    clusters: [],
    sharedTagCount: 0,
    isolatedTagCount: 0,
    adjacencyCounts: new Map(),
  });

  const onSelectNoteRef = useRef(onSelectNote);
  const onSelectTagRef = useRef(onSelectTag);
  onSelectNoteRef.current = onSelectNote;
  onSelectTagRef.current = onSelectTag;

  const noteMetaBySlug = useMemo(() => {
    const map = new Map<string, NoteMeta>();
    for (const n of notes) map.set(n.slug, n);
    return map;
  }, [notes]);

  const filterRef = useRef({
    activeCategory,
    activeTag,
    isLight,
    noteMetaBySlug,
    lockedNodeId,
  });
  filterRef.current = {
    activeCategory,
    activeTag,
    isLight,
    noteMetaBySlug,
    lockedNodeId,
  };

  const graphSignature = useMemo(() => {
    const nSig = graph.nodes.map((n) => `${n.id}:${n.label}:${n.category ?? ''}`).join('|');
    const eSig = graph.edges.map((e) => `${e.source}->${e.target}:${e.kind}`).join('|');
    return `${nSig}##${eSig}`;
  }, [graph]);

  const graphRef = useRef(graph);
  graphRef.current = graph;

  const cameraRef = useRef({ x: 0, y: 0, scale: 1 });
  const liveNodesRef = useRef<LiveNode[]>([]);
  const layoutRef = useRef<GraphLayoutResult | null>(null);

  const applyZoom = useCallback((factor: number) => {
    const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cameraRef.current.scale * factor));
    cameraRef.current.scale = next;
    setZoomPercent(Math.round(next * 100));
  }, []);

  const resetView = useCallback(() => {
    cameraRef.current = { x: 0, y: 0, scale: 1 };
    setZoomPercent(100);
    setLockedNodeId(null);
    for (const n of liveNodesRef.current) {
      n.x = n.restX;
      n.y = n.restY;
      n.vx = 0;
      n.vy = 0;
    }
  }, []);

  useEffect(() => {
    if (!lockedNodeId) return;
    const exists = graph.nodes.some((n) => n.id === lockedNodeId);
    if (!exists) setLockedNodeId(null);
  }, [graph, lockedNodeId]);

  useEffect(() => {
    const currentGraph = graphRef.current;
    const canvas = canvasRef.current;
    if (!canvas || currentGraph.nodes.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = canvas.clientWidth || 960;
    let height = canvas.clientHeight || 480;

    let pulses: EdgePulse[] = [];
    let edgeRestLens: number[] = [];
    const dust = createDustField();
    let meteor: Meteor | null = null;
    let nextMeteorAt = 3.8;

    const buildAndMeasure = () => {
      width = canvas.clientWidth || 960;
      height = canvas.clientHeight || 480;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const computed = computeClusteredGraph(graphRef.current, {
        width,
        height,
        showSharedTags,
      });
      layoutRef.current = computed;
      liveNodesRef.current = computed.nodes.map((n, idx) => ({
        ...n,
        vx: 0,
        vy: 0,
        restX: n.x,
        restY: n.y,
        freqX: 0.48 + (idx % 4) * 0.08,
        freqY: 0.41 + (idx % 3) * 0.09,
        orbitAngle: idx * 1.15,
        orbitSpeed: (idx % 2 === 0 ? 1 : -1) * (0.24 + (idx % 3) * 0.07),
      }));

      edgeRestLens = computed.edges.map((e) => {
        const s = computed.nodes[e.sourceIdx];
        const t = computed.nodes[e.targetIdx];
        return Math.hypot(t.x - s.x, t.y - s.y) || 1;
      });

      pulses = computed.edges.map((e, idx) => ({
        edgeIdx: idx,
        t: (idx * 0.37) % 1,
        speed: e.kind === 'related' ? 0.2 + (idx % 3) * 0.045 : 0.14 + (idx % 3) * 0.035,
        dir: idx % 2 === 0 ? 1 : -1,
      }));

      const adjacencyCounts = new Map<string, number>();
      for (const [id, set] of computed.adjacency.entries()) {
        adjacencyCounts.set(id, set.size);
      }
      setSummaryStats({
        clusters: computed.clusters,
        sharedTagCount: computed.sharedTagCount,
        isolatedTagCount: computed.isolatedTagCount,
        adjacencyCounts,
      });
    };

    buildAndMeasure();

    const mountStart = performance.now();
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let hovered: LiveNode | null = null;
    let draggingNode: LiveNode | null = null;
    let isPanning = false;
    let pointerDownPos = { x: 0, y: 0 };
    let pointerPos: { x: number; y: number } | null = null;
    let lastPointerPos: { x: number; y: number } | null = null;
    let panStart = { x: 0, y: 0, camX: 0, camY: 0 };
    let dragMoved = false;
    let kineticEnergy = 0;
    const mouseNorm = { x: 0.5, y: 0.5 };
    const smoothPar = { x: 0, y: 0 };
    const ripples: Ripple[] = [];

    const screenToWorld = (sx: number, sy: number) => {
      const cam = cameraRef.current;
      return {
        x: (sx - width / 2 - cam.x) / cam.scale + width / 2,
        y: (sy - height / 2 - cam.y) / cam.scale + height / 2,
      };
    };

    const getCanvasPos = (e: PointerEvent | WheelEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const getRenderPos = (n: LiveNode, elapsedSec: number) => {
      const bloomT = reducedMotion ? 1 : Math.min(1, elapsedSec / 0.72);
      const easeOut = 1 - (1 - bloomT) ** 3;
      const bloomScale = 0.84 + 0.16 * easeOut;

      let rx = width / 2 + (n.x - width / 2) * bloomScale;
      let ry = height / 2 + (n.y - height / 2) * bloomScale;

      if (!reducedMotion && n !== draggingNode) {
        const amp = n.type === 'note' ? 3.2 : 3.8;
        rx += Math.sin(elapsedSec * n.freqX + n.phaseX) * amp;
        ry += Math.cos(elapsedSec * n.freqY + n.phaseY) * amp;
      }

      return { x: rx, y: ry };
    };

    // Real multi-hop Hooke spring network + soft short-range repulsion + gentle cluster tether:
    // Zero force at rest (preserves clean cluster layout), fluid chain reaction when dragging any star.
    const tickElasticPhysics = () => {
      const nodes = liveNodesRef.current;
      const layout = layoutRef.current;
      if (!layout) return;

      // 1. Elastic edge springs (propagates naturally across 1-hop, 2-hop, 3-hop connected stars)
      for (let i = 0; i < layout.edges.length; i++) {
        const e = layout.edges[i];
        const s = nodes[e.sourceIdx];
        const t = nodes[e.targetIdx];
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.hypot(dx, dy) || 1;
        const restLen = edgeRestLens[i] || 110;
        const stretch = dist - restLen;
        const stiffness = e.kind === 'related' ? 0.072 : 0.055;
        const force = stretch * stiffness;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        if (s !== draggingNode) {
          s.vx += fx;
          s.vy += fy;
        }
        if (t !== draggingNode) {
          t.vx -= fx;
          t.vy -= fy;
        }
      }

      // 2. Soft short-range repulsion so dragged or displaced stars gently nudge nearby stars aside
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.5;
          const restDist = Math.hypot(b.restX - a.restX, b.restY - a.restY);
          const clearance = Math.min(restDist, a.type === 'note' && b.type === 'note' ? 96 : 68);
          if (dist < clearance) {
            const push = (clearance - dist) * 0.095;
            const fx = (dx / dist) * push;
            const fy = (dy / dist) * push;
            if (a !== draggingNode) {
              a.vx -= fx;
              a.vy -= fy;
            }
            if (b !== draggingNode) {
              b.vx += fx;
              b.vy += fy;
            }
          }
        }
      }

      // 3. Soft cluster tether + silky damping so the whole constellation breathes back into order
      let energy = 0;
      for (const n of nodes) {
        if (n === draggingNode) continue;
        const tether = draggingNode ? 0.012 : 0.022;
        n.vx += (n.restX - n.x) * tether;
        n.vy += (n.restY - n.y) * tether;
        n.vx *= 0.85;
        n.vy *= 0.85;

        const speed = Math.hypot(n.vx, n.vy);
        if (speed > 12) {
          n.vx = (n.vx / speed) * 12;
          n.vy = (n.vy / speed) * 12;
        }
        n.x = Math.max(44, Math.min(width - 44, n.x + n.vx));
        n.y = Math.max(40, Math.min(height - 36, n.y + n.vy));
        energy +=
          n.vx * n.vx + n.vy * n.vy + (n.restX - n.x) ** 2 * 0.01 + (n.restY - n.y) ** 2 * 0.01;
      }
      kineticEnergy = energy;
    };

    const hitTest = (sx: number, sy: number, elapsedSec: number): LiveNode | null => {
      const nodes = liveNodesRef.current;
      const pt = screenToWorld(sx, sy);
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        if (n.type !== 'note') continue;
        const pos = getRenderPos(n, elapsedSec);
        const hitR = (n.radius + 14) / Math.max(cameraRef.current.scale * 0.85, 0.75);
        if (Math.hypot(pt.x - pos.x, pt.y - pos.y) <= hitR) return n;
      }
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        if (n.type !== 'tag') continue;
        const pos = getRenderPos(n, elapsedSec);
        const hitR = (n.radius + 12) / Math.max(cameraRef.current.scale * 0.85, 0.75);
        if (Math.hypot(pt.x - pos.x, pt.y - pos.y) <= hitR) return n;
      }
      return null;
    };

    const spawnRipple = (x: number, y: number, rgb: string, maxR = 58) => {
      ripples.push({ x, y, r: 7, maxR, alpha: 0.56, rgb });
    };

    const onPointerDown = (e: PointerEvent) => {
      const p = getCanvasPos(e);
      pointerDownPos = p;
      pointerPos = p;
      dragMoved = false;
      const elapsedSec = (performance.now() - mountStart) / 1000;
      const hit = hitTest(p.x, p.y, elapsedSec);
      if (hit) {
        draggingNode = hit;
        kineticEnergy = 5;
        const pos = getRenderPos(hit, elapsedSec);
        const rgb = filterRef.current.isLight ? hit.palette.lightRgb : hit.palette.darkRgb;
        spawnRipple(pos.x, pos.y, rgb, 68);
        canvas.setPointerCapture(e.pointerId);
      } else {
        const wp = screenToWorld(p.x, p.y);
        spawnRipple(wp.x, wp.y, filterRef.current.isLight ? '15, 23, 42' : '218, 232, 255', 46);
        isPanning = true;
        panStart = {
          x: p.x,
          y: p.y,
          camX: cameraRef.current.x,
          camY: cameraRef.current.y,
        };
        canvas.setPointerCapture(e.pointerId);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const p = getCanvasPos(e);
      const elapsedSec = (performance.now() - mountStart) / 1000;

      // Responsive wake breeze when gliding cursor across the starfield
      if (!draggingNode && !isPanning && lastPointerPos && !reducedMotion) {
        const swipeVx = (p.x - lastPointerPos.x) * 0.045;
        const swipeVy = (p.y - lastPointerPos.y) * 0.045;
        if (Math.hypot(swipeVx, swipeVy) > 0.14) {
          const wp = screenToWorld(p.x, p.y);
          for (const n of liveNodesRef.current) {
            const d = Math.hypot(n.x - wp.x, n.y - wp.y);
            if (d < 145) {
              const influence = (1 - d / 145) * 0.55;
              n.vx += swipeVx * influence;
              n.vy += swipeVy * influence;
              kineticEnergy = Math.max(kineticEnergy, 2.5);
            }
          }
        }
      }

      lastPointerPos = p;
      pointerPos = p;
      mouseNorm.x = p.x / Math.max(width, 1);
      mouseNorm.y = 1 - p.y / Math.max(height, 1);

      if (Math.hypot(p.x - pointerDownPos.x, p.y - pointerDownPos.y) > 4) {
        dragMoved = true;
      }

      if (draggingNode) {
        const pt = screenToWorld(p.x, p.y);
        draggingNode.x = Math.max(44, Math.min(width - 44, pt.x));
        draggingNode.y = Math.max(40, Math.min(height - 36, pt.y));
        draggingNode.vx = 0;
        draggingNode.vy = 0;
        kineticEnergy = 5;
        canvas.style.cursor = 'grabbing';
        return;
      }

      if (isPanning) {
        cameraRef.current.x = panStart.camX + (p.x - panStart.x);
        cameraRef.current.y = panStart.camY + (p.y - panStart.y);
        canvas.style.cursor = 'grabbing';
        return;
      }

      const hit = hitTest(p.x, p.y, elapsedSec);
      if (hit !== hovered) {
        hovered = hit;
        if (hit) {
          const pos = getRenderPos(hit, elapsedSec);
          const rgb = filterRef.current.isLight ? hit.palette.lightRgb : hit.palette.darkRgb;
          spawnRipple(pos.x, pos.y, rgb, hit.type === 'note' ? 56 : 36);
          setHoveredText(
            hit.type === 'note'
              ? `${hit.category} · ${hit.label}`
              : `共享标签 ${hit.label}（关联 ${hit.degree} 篇文章）`
          );
        } else {
          setHoveredText('');
        }
      }
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    };

    const onPointerUp = (e: PointerEvent) => {
      if (draggingNode || isPanning) {
        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }

      if (draggingNode && dragMoved) {
        // Keep physics alive so the dragged star and connected constellation elastically settle back
        kineticEnergy = Math.max(kineticEnergy, 6);
      }

      if (!dragMoved) {
        const p = getCanvasPos(e);
        const elapsedSec = (performance.now() - mountStart) / 1000;
        const hit = hitTest(p.x, p.y, elapsedSec);
        if (hit?.type === 'note') {
          setLockedNodeId((cur) => (cur === hit.id ? null : hit.id));
        } else if (hit?.type === 'tag' && onSelectTagRef.current) {
          onSelectTagRef.current(hit.label.replace(/^#/, ''));
        } else if (!hit) {
          setLockedNodeId(null);
        }
      }

      draggingNode = null;
      isPanning = false;
    };

    const onDoubleClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const elapsedSec = (performance.now() - mountStart) / 1000;
      const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top, elapsedSec);
      if (hit?.type === 'note' && hit.slug) {
        onSelectNoteRef.current(hit.slug);
      }
    };

    const onPointerLeave = () => {
      hovered = null;
      draggingNode = null;
      isPanning = false;
      pointerPos = null;
      lastPointerPos = null;
      mouseNorm.x = 0.5;
      mouseNorm.y = 0.5;
      setHoveredText('');
    };

    // Ctrl/Meta + Wheel (including trackpad pinch-to-zoom) zooms without hijacking page scroll
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const cam = cameraRef.current;
      const prevScale = cam.scale;
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, prevScale * factor));
      if (nextScale === prevScale) return;

      const p = getCanvasPos(e);
      const dx = p.x - width / 2 - cam.x;
      const dy = p.y - height / 2 - cam.y;
      const ratio = nextScale / prevScale;
      cam.x = p.x - width / 2 - dx * ratio;
      cam.y = p.y - height / 2 - dy * ratio;
      cam.scale = nextScale;
      setZoomPercent(Math.round(nextScale * 100));
    };

    const onResize = () => {
      buildAndMeasure();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('dblclick', onDoubleClick);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let inViewport = true;
    let disposed = false;
    let lastFrameTime = performance.now();

    const drawFrame = (now: number) => {
      rafId = 0;
      if (disposed) return;

      const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
      lastFrameTime = now;
      const elapsedSec = (now - mountStart) / 1000;

      const layout = layoutRef.current;
      const nodes = liveNodesRef.current;
      if (!layout || nodes.length === 0) return;

      const {
        activeCategory: curCategory,
        activeTag: curTag,
        isLight: lightMode,
        noteMetaBySlug: metaMap,
        lockedNodeId: curLockedId,
      } = filterRef.current;

      // Living GPU parallax on cosmic astrophotography layer
      if (bgLayerRef.current && !reducedMotion && !lightMode) {
        const targetX = (0.5 - mouseNorm.x) * 20 + Math.sin(elapsedSec * 0.14) * 5;
        const targetY = (mouseNorm.y - 0.5) * 14 + Math.cos(elapsedSec * 0.11) * 4;
        smoothPar.x += (targetX - smoothPar.x) * 0.055;
        smoothPar.y += (targetY - smoothPar.y) * 0.055;
        bgLayerRef.current.style.transform = `translate3d(${smoothPar.x.toFixed(2)}px, ${smoothPar.y.toFixed(2)}px, 0) scale(1.07)`;
      }

      if (draggingNode || kineticEnergy > 0.015) {
        tickElasticPhysics();
      }

      ctx.clearRect(0, 0, width, height);

      // 1. Living ambient cosmos / architectural observatory layer
      if (lightMode) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.06)';
        for (let gx = 24; gx < width; gx += 30) {
          for (let gy = 24; gy < height; gy += 30) {
            ctx.fillRect(gx, gy, 1, 1);
          }
        }
        // Subtle rotating astrolabe reference ellipses
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.045)';
        ctx.lineWidth = 1;
        for (const ratio of [0.28, 0.46]) {
          ctx.beginPath();
          ctx.ellipse(
            width / 2,
            height / 2,
            width * ratio * 0.8,
            height * ratio * 0.86,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
        }
      } else {
        // Faint observatory coordinate rings
        ctx.strokeStyle = 'rgba(215, 232, 255, 0.045)';
        ctx.lineWidth = 1;
        for (const ratio of [0.24, 0.42]) {
          ctx.beginPath();
          ctx.ellipse(
            width / 2,
            height / 2,
            width * ratio * 0.8,
            height * ratio * 0.86,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
        }

        // Multi-depth gently drifting & breathing foreground stardust
        const pxOffset = pointerPos ? (pointerPos.x / width - 0.5) * 26 : 0;
        const pyOffset = pointerPos ? (pointerPos.y / height - 0.5) * 18 : 0;
        for (let i = 0; i < dust.length; i++) {
          const m = dust[i];
          if (!reducedMotion) {
            m.x = (m.x + m.vx * 4.2 + 1) % 1;
            m.y = (m.y + m.vy * 3.8 + 1) % 1;
          }
          const swayX = reducedMotion
            ? 0
            : Math.sin(elapsedSec * 0.32 + m.twinklePhase) * 1.8 * m.depth;
          const swayY = reducedMotion
            ? 0
            : Math.cos(elapsedSec * 0.26 + m.twinklePhase * 1.2) * 1.5 * m.depth;
          const mx = m.x * width - pxOffset * m.depth + swayX;
          const my = m.y * height - pyOffset * m.depth + swayY;

          const breathWave = reducedMotion
            ? 0
            : (0.5 + 0.5 * Math.sin(elapsedSec * (0.26 + (i % 7) * 0.05) + m.twinklePhase * 1.8)) **
              6;
          const twinkle = reducedMotion
            ? 0.8
            : 0.34 +
              0.36 * (0.5 + 0.5 * Math.sin(elapsedSec * m.twinkleSpeed * 0.7 + m.twinklePhase)) +
              breathWave * 0.55;
          const a = Math.min(0.95, m.alpha * twinkle);
          const radius = m.r * (1 + breathWave * 0.35);

          if (m.breather && breathWave > 0.16) {
            const haloR = radius * (3.8 + breathWave * 2.8);
            const halo = ctx.createRadialGradient(mx, my, 0.2, mx, my, haloR);
            halo.addColorStop(0, `rgba(${m.rgb}, ${a * 0.36 * breathWave})`);
            halo.addColorStop(1, `rgba(${m.rgb}, 0)`);
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(mx, my, haloR, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.fillStyle = `rgba(${m.rgb}, ${a * 0.88})`;
          ctx.beginPath();
          ctx.arc(mx, my, radius, 0, Math.PI * 2);
          ctx.fill();
        }

        // Occasional delicate shooting star
        if (!reducedMotion) {
          if (!meteor && elapsedSec >= nextMeteorAt) {
            meteor = {
              x: width * (0.22 + Math.random() * 0.62),
              y: height * (0.06 + Math.random() * 0.24),
              vx: -320 - Math.random() * 120,
              vy: 130 + Math.random() * 65,
              life: 0,
              maxLife: 0.72,
              len: 76 + Math.random() * 44,
            };
            nextMeteorAt = elapsedSec + 7.5 + Math.random() * 5.5;
          }
          if (meteor) {
            meteor.life += dt;
            meteor.x += meteor.vx * dt;
            meteor.y += meteor.vy * dt;
            const p = meteor.life / meteor.maxLife;
            if (p >= 1) {
              meteor = null;
            } else {
              const fade = Math.sin(p * Math.PI);
              const speed = Math.hypot(meteor.vx, meteor.vy) || 1;
              const tx = meteor.x - (meteor.vx / speed) * meteor.len;
              const ty = meteor.y - (meteor.vy / speed) * meteor.len;
              const mg = ctx.createLinearGradient(meteor.x, meteor.y, tx, ty);
              mg.addColorStop(0, `rgba(255, 255, 255, ${0.88 * fade})`);
              mg.addColorStop(0.35, `rgba(186, 222, 255, ${0.48 * fade})`);
              mg.addColorStop(1, 'rgba(120, 170, 255, 0)');
              ctx.strokeStyle = mg;
              ctx.lineWidth = 1.25;
              ctx.beginPath();
              ctx.moveTo(meteor.x, meteor.y);
              ctx.lineTo(tx, ty);
              ctx.stroke();
            }
          }
        }
      }

      // Compute rendered world positions
      const renderedX = new Float64Array(nodes.length);
      const renderedY = new Float64Array(nodes.length);
      for (let i = 0; i < nodes.length; i++) {
        const pos = getRenderPos(nodes[i], elapsedSec);
        renderedX[i] = pos.x;
        renderedY[i] = pos.y;
      }

      const focusId = hovered?.id ?? curLockedId;
      const focusNeighbors = focusId ? layout.adjacency.get(focusId) : null;
      const hasExternalFilter = curCategory !== '全部' || curTag !== '';

      const matchesFilter = (n: LiveNode): boolean => {
        if (!hasExternalFilter) return true;
        if (n.type === 'tag') {
          return curTag !== '' && n.label.replace(/^#/, '') === curTag;
        }
        if (curCategory !== '全部' && n.category !== curCategory) return false;
        if (curTag !== '') {
          const meta = n.slug ? metaMap.get(n.slug) : undefined;
          if (!meta || !meta.tags.includes(curTag)) return false;
        }
        return true;
      };

      const isNodeFocused = (n: LiveNode): boolean => {
        if (focusId) {
          return n.id === focusId || Boolean(focusNeighbors?.has(n.id));
        }
        return matchesFilter(n);
      };

      // Camera transform
      const cam = cameraRef.current;
      ctx.save();
      ctx.translate(width / 2 + cam.x, height / 2 + cam.y);
      ctx.scale(cam.scale, cam.scale);
      ctx.translate(-width / 2, -height / 2);

      // 2. Living semantic category constellation halos & slowly rotating sector rings
      for (let cIdx = 0; cIdx < layout.clusters.length; cIdx++) {
        const cl = layout.clusters[cIdx];
        const rgb = lightMode ? cl.palette.lightRgb : cl.palette.darkRgb;
        const clusterActive = curCategory === '全部' || curCategory === cl.category;
        const clusterDim = focusId ? 0.55 : clusterActive ? 1 : 0.25;
        const breath = reducedMotion ? 1 : 1 + Math.sin(elapsedSec * 0.55 + cIdx * 1.4) * 0.025;
        const ringR = cl.radius * 0.88 * breath;

        const grad = ctx.createRadialGradient(cl.x, cl.y, 8, cl.x, cl.y, cl.radius * breath);
        grad.addColorStop(0, `rgba(${rgb}, ${(lightMode ? 0.085 : 0.13) * clusterDim})`);
        grad.addColorStop(0.7, `rgba(${rgb}, ${(lightMode ? 0.028 : 0.04) * clusterDim})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cl.x, cl.y, cl.radius * breath, 0, Math.PI * 2);
        ctx.fill();

        // Slowly rotating celestial sector boundary + 4 subtle compass ticks
        const rot = reducedMotion ? 0 : elapsedSec * (cIdx % 2 === 0 ? 0.028 : -0.024);
        ctx.save();
        ctx.translate(cl.x, cl.y);
        ctx.rotate(rot);
        ctx.strokeStyle = `rgba(${rgb}, ${(lightMode ? 0.22 : 0.2) * clusterDim})`;
        ctx.lineWidth = 0.85;
        ctx.setLineDash([3, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = `rgba(${rgb}, ${(lightMode ? 0.34 : 0.32) * clusterDim})`;
        ctx.lineWidth = 0.9;
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (ringR - 3), Math.sin(a) * (ringR - 3));
          ctx.lineTo(Math.cos(a) * (ringR + 3), Math.sin(a) * (ringR + 3));
          ctx.stroke();
        }
        ctx.restore();

        // Sector header eyebrow
        ctx.font = '600 11px ui-monospace, "SF Mono", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = `rgba(${rgb}, ${(lightMode ? 0.9 : 0.82) * clusterDim})`;
        ctx.fillText(
          `${cl.palette.code} · ${cl.category} (${cl.count})`,
          cl.x,
          cl.y - cl.radius * 0.88 - 9
        );
      }

      // 3. Delicate magnetic cursor filaments to nearby stars
      if (pointerPos && !draggingNode && !isPanning) {
        const wp = screenToWorld(pointerPos.x, pointerPos.y);
        for (let i = 0; i < nodes.length; i++) {
          const d = Math.hypot(renderedX[i] - wp.x, renderedY[i] - wp.y);
          if (d < 145) {
            const strength = (1 - d / 145) * (lightMode ? 0.2 : 0.24);
            const rgb = lightMode ? nodes[i].palette.lightRgb : nodes[i].palette.darkRgb;
            ctx.beginPath();
            ctx.moveTo(wp.x, wp.y);
            ctx.lineTo(renderedX[i], renderedY[i]);
            ctx.strokeStyle = `rgba(${rgb}, ${strength.toFixed(3)})`;
            ctx.lineWidth = 0.75;
            ctx.stroke();
          }
        }
      }

      // 4. Organic breathing curved constellation filaments + living traveling starlight pulses
      const edgeControls = new Array<{
        x0: number;
        y0: number;
        cxp: number;
        cyp: number;
        x1: number;
        y1: number;
        active: boolean;
        rgb: string;
        kind: 'tag' | 'related';
      }>(layout.edges.length);

      for (let i = 0; i < layout.edges.length; i++) {
        const e = layout.edges[i];
        const sNode = nodes[e.sourceIdx];
        const tNode = nodes[e.targetIdx];
        const x0 = renderedX[e.sourceIdx];
        const y0 = renderedY[e.sourceIdx];
        const x1 = renderedX[e.targetIdx];
        const y1 = renderedY[e.targetIdx];

        const active = focusId
          ? e.sourceId === focusId || e.targetId === focusId
          : !hasExternalFilter || (matchesFilter(sNode) && matchesFilter(tNode));

        const mx = (x0 + x1) / 2;
        const my = (y0 + y1) / 2;
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len = Math.hypot(dx, dy) || 1;
        const breathe = reducedMotion ? 1 : 1 + Math.sin(elapsedSec * 0.65 + i * 0.9) * 0.14;
        const cxp = mx + (-dy / len) * e.curveAmp * e.curveSign * breathe;
        const cyp = my + (dx / len) * e.curveAmp * e.curveSign * breathe;
        const rgb = lightMode ? sNode.palette.lightRgb : sNode.palette.darkRgb;

        edgeControls[i] = { x0, y0, cxp, cyp, x1, y1, active, rgb, kind: e.kind };

        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cxp, cyp, x1, y1);

        if (e.kind === 'tag') {
          ctx.setLineDash([2, 3]);
          ctx.strokeStyle = lightMode
            ? active
              ? 'rgba(71, 85, 105, 0.34)'
              : 'rgba(15, 23, 42, 0.04)'
            : active
              ? 'rgba(180, 198, 224, 0.30)'
              : 'rgba(255, 255, 255, 0.035)';
          ctx.lineWidth = focusId && active ? 1.05 : 0.78;
        } else {
          ctx.setLineDash(e.sameCluster ? [] : [4, 4]);
          ctx.strokeStyle = active
            ? focusId
              ? `rgba(${rgb}, ${lightMode ? 0.82 : 0.88})`
              : `rgba(${rgb}, ${
                  lightMode ? (e.sameCluster ? 0.38 : 0.22) : e.sameCluster ? 0.46 : 0.26
                })`
            : lightMode
              ? 'rgba(15, 23, 42, 0.045)'
              : 'rgba(255, 255, 255, 0.045)';
          ctx.lineWidth = focusId && active ? 1.55 : e.sameCluster ? 1.15 : 0.9;
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Living traveling starlight packets gliding gently along clean constellation lines
      if (!reducedMotion) {
        for (const p of pulses) {
          const ec = edgeControls[p.edgeIdx];
          if (!ec) continue;
          const speedBoost = focusId && ec.active ? 2.0 : 1;
          p.t += p.speed * speedBoost * dt * p.dir;
          if (p.t > 1) p.t -= 1;
          if (p.t < 0) p.t += 1;

          if (!ec.active && (focusId || hasExternalFilter)) continue;
          // At idle, keep pulses focused on clean article-to-article links so tag mode stays calm
          if (!focusId && ec.kind === 'tag') continue;

          const mt = 1 - p.t;
          const px = mt * mt * ec.x0 + 2 * mt * p.t * ec.cxp + p.t * p.t * ec.x1;
          const py = mt * mt * ec.y0 + 2 * mt * p.t * ec.cyp + p.t * p.t * ec.y1;
          const edgeFade = Math.sin(p.t * Math.PI);
          const alpha = (focusId ? 0.92 : lightMode ? 0.55 : 0.58) * edgeFade;

          const glowR = focusId ? 6.5 : 5;
          const glow = ctx.createRadialGradient(px, py, 0.4, px, py, glowR);
          glow.addColorStop(0, `rgba(${ec.rgb}, ${alpha})`);
          glow.addColorStop(1, `rgba(${ec.rgb}, 0)`);
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(px, py, glowR, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = lightMode
            ? `rgba(${ec.rgb}, ${Math.min(1, alpha * 1.3)})`
            : `rgba(255, 255, 255, ${Math.min(1, alpha * 1.4)})`;
          ctx.beginPath();
          ctx.arc(px, py, focusId ? 1.85 : 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 5. Expanding sonar ripple waves
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += (rp.maxR - rp.r) * Math.min(1, dt * 4.2) + dt * 15;
        rp.alpha -= dt * 0.85;
        if (rp.alpha <= 0.01) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rp.rgb}, ${rp.alpha.toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // 6. Living celestial star nodes (tags first, note hubs on top)
      for (const pass of ['tag', 'note'] as const) {
        for (const n of nodes) {
          if (n.type !== pass) continue;
          const px = renderedX[n.idx];
          const py = renderedY[n.idx];
          const focused = isNodeFocused(n);
          const isCurrent = n.id === focusId;
          const alpha = focused ? 1 : 0.16;

          if (n.type === 'tag') {
            const sz = isCurrent ? n.radius * 1.4 : n.radius;
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = lightMode
              ? `rgba(100, 116, 139, ${0.8 * alpha})`
              : `rgba(168, 184, 208, ${0.8 * alpha})`;
            ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
            ctx.restore();

            ctx.font = '10.5px ui-monospace, "SF Mono", Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = lightMode
              ? `rgba(71, 85, 105, ${0.86 * alpha})`
              : `rgba(168, 184, 208, ${0.86 * alpha})`;
            ctx.fillText(n.shortLabel, px, py + sz + 13);
            continue;
          }

          const rgb = lightMode ? n.palette.lightRgb : n.palette.darkRgb;
          const color = lightMode ? n.palette.light : n.palette.dark;
          const heartbeat = reducedMotion ? 0 : Math.sin(elapsedSec * 1.55 + n.phaseX) * 1.5;

          // Breathing atmospheric starlight corona
          const auraR = n.radius * 3.4 + heartbeat;
          const aura = ctx.createRadialGradient(px, py, 1, px, py, auraR);
          aura.addColorStop(
            0,
            `rgba(${rgb}, ${(isCurrent ? 0.5 : lightMode ? 0.2 : 0.3) * alpha})`
          );
          aura.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(px, py, auraR, 0, Math.PI * 2);
          ctx.fill();

          // Slowly rotating dashed orbital ring around every living note star
          if (!reducedMotion) {
            n.orbitAngle += n.orbitSpeed * dt;
          }
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(n.orbitAngle);
          ctx.beginPath();
          ctx.setLineDash([3, 4]);
          ctx.arc(0, 0, n.radius + 5.5 + (isCurrent ? 2.8 : heartbeat * 0.35), 0, Math.PI * 2);
          ctx.strokeStyle = isCurrent
            ? color
            : `rgba(${rgb}, ${(lightMode ? 0.42 : 0.38) * alpha})`;
          ctx.lineWidth = isCurrent ? 1.25 : 0.9;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();

          // Luminous star core + subtle inner iris
          ctx.beginPath();
          ctx.arc(px, py, n.radius, 0, Math.PI * 2);
          ctx.fillStyle = lightMode
            ? `rgba(255, 255, 255, ${0.98 * alpha})`
            : isCurrent
              ? '#FFFFFF'
              : `rgba(246, 248, 252, ${0.96 * alpha})`;
          ctx.fill();
          ctx.lineWidth = 1.8;
          ctx.strokeStyle = `rgba(${rgb}, ${alpha})`;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(px, py, n.radius * 0.34, 0, Math.PI * 2);
          ctx.fillStyle = lightMode
            ? `rgba(${rgb}, ${0.85 * alpha})`
            : `rgba(8, 12, 24, ${0.52 * alpha})`;
          ctx.fill();

          // Crisp frosted label pill
          ctx.font = `${isCurrent ? '600' : '500'} 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
          ctx.textAlign = 'center';
          const tw = ctx.measureText(n.shortLabel).width;
          const pillY = py + n.radius + 9;
          if (focused) {
            ctx.fillStyle = lightMode ? 'rgba(248, 250, 252, 0.88)' : 'rgba(6, 10, 22, 0.68)';
            drawRoundedRect(ctx, px - tw / 2 - 6, pillY, tw + 12, 18, 3);
            ctx.fill();
            ctx.strokeStyle = isCurrent
              ? `rgba(${rgb}, 0.65)`
              : lightMode
                ? 'rgba(15, 23, 42, 0.08)'
                : 'rgba(255, 255, 255, 0.08)';
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
          ctx.fillStyle = lightMode
            ? `rgba(15, 23, 42, ${0.94 * alpha})`
            : `rgba(243, 246, 252, ${0.95 * alpha})`;
          ctx.fillText(n.shortLabel, px, pillY + 13);
        }
      }

      ctx.restore();

      if (!disposed && inViewport && !document.hidden) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const syncLoop = () => {
      if (disposed) return;
      if (inViewport && !document.hidden) {
        if (!rafId) {
          lastFrameTime = performance.now();
          rafId = requestAnimationFrame(drawFrame);
        }
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            if (disposed || entries.length === 0) return;
            inViewport = entries[entries.length - 1].isIntersecting;
            syncLoop();
          })
        : null;
    io?.observe(canvas);
    document.addEventListener('visibilitychange', syncLoop);
    syncLoop();

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      io?.disconnect();
      document.removeEventListener('visibilitychange', syncLoop);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('dblclick', onDoubleClick);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
    };
  }, [graphSignature, showSharedTags]);

  const lockedNode = useMemo(() => {
    if (!lockedNodeId) return null;
    const raw = graph.nodes.find((n) => n.id === lockedNodeId && n.type === 'note');
    if (!raw) return null;
    const category = raw.category?.trim() || '未分类';
    const cluster = summaryStats.clusters.find((c) => c.category === category);
    const palette = cluster?.palette ?? {
      code: '01',
      dark: '#7CC4FA',
      darkRgb: '124, 196, 250',
      light: '#0369A1',
      lightRgb: '3, 105, 161',
    };
    return {
      id: raw.id,
      label: raw.label,
      slug: raw.slug,
      category,
      palette,
    };
  }, [graph.nodes, lockedNodeId, summaryStats.clusters]);

  const lockedMeta = lockedNode?.slug ? noteMetaBySlug.get(lockedNode.slug) : undefined;
  const lockedLinkCount = lockedNode ? (summaryStats.adjacencyCounts.get(lockedNode.id) ?? 0) : 0;

  return (
    <div className="overflow-hidden border border-line bg-surface">
      {/* Observatory Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle bg-surface px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
          {summaryStats.clusters.map((cl) => {
            const color = isLight ? cl.palette.light : cl.palette.dark;
            const selected = activeCategory === cl.category;
            return (
              <button
                key={cl.category}
                type="button"
                onClick={() => onSelectCategory?.(selected ? '全部' : cl.category)}
                className={`inline-flex items-center gap-1.5 transition-opacity ${
                  activeCategory !== '全部' && !selected
                    ? 'opacity-45 hover:opacity-80'
                    : 'text-ink-body hover:text-ink'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                <span>{cl.category}</span>
                <span className="font-mono tabular-nums text-ink-faint">{cl.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {summaryStats.sharedTagCount > 0 && (
            <button
              type="button"
              onClick={() => setShowSharedTags((v) => !v)}
              aria-pressed={showSharedTags}
              title={
                summaryStats.isolatedTagCount > 0
                  ? `已自动隐藏 ${summaryStats.isolatedTagCount} 个仅关联单篇文章的孤立标签`
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 border px-2.5 py-1 transition-colors ${
                showSharedTags
                  ? 'border-accent bg-accent font-medium text-accent-ink'
                  : 'border-line text-ink-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              <Tags className="h-3.5 w-3.5" />
              <span>
                {showSharedTags ? '隐藏共享标签' : `展开共享标签 (${summaryStats.sharedTagCount})`}
              </span>
            </button>
          )}

          <div className="inline-flex items-center border border-line">
            <button
              type="button"
              onClick={() => applyZoom(0.85)}
              aria-label="缩小星图"
              className="px-1.5 py-1 text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[42px] border-x border-line-subtle px-1.5 py-1 text-center font-mono text-[11px] tabular-nums text-ink-dim">
              {zoomPercent}%
            </span>
            <button
              type="button"
              onClick={() => applyZoom(1.18)}
              aria-label="放大星图"
              className="px-1.5 py-1 text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={resetView}
            aria-label="复位视角"
            title="复位视角"
            className="inline-flex items-center gap-1 border border-line px-2 py-1 text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">复位</span>
          </button>
        </div>
      </div>

      {/* Interactive Constellation Stage */}
      <div className="relative h-[440px] w-full overflow-hidden bg-bg sm:h-[520px]">
        {/* Living deep-space astrophotography backdrop for dark themes (Porcelain uses clean drafting paper) */}
        {!isLight && !voidWormhole && (
          <div
            ref={bgLayerRef}
            aria-hidden="true"
            style={
              wormhole
                ? {
                    backgroundImage: `url(${wormholeSky})`,
                    opacity: reading ? 0.36 + brightness * 0.2 : 0.42 + brightness * 0.34,
                    transform: 'translate3d(0, 0, 0) scale(1.07)',
                  }
                : {
                    backgroundImage: `url(${milkyWaySky})`,
                    opacity: 0.54,
                    transform: 'translate3d(0, 0, 0) scale(1.07)',
                  }
            }
            className="pointer-events-none absolute inset-0 bg-cover bg-center will-change-transform"
          />
        )}

        {/* Balanced observatory radial vignette preserving nebula vibrancy while ensuring label legibility */}
        {!isLight && (
          <div
            aria-hidden="true"
            style={{
              background: voidWormhole
                ? 'radial-gradient(ellipse at center, rgba(16, 28, 56, 0.14) 0%, rgba(0, 0, 0, 0.62) 100%)'
                : 'radial-gradient(ellipse at center, rgba(4, 8, 18, 0.16) 24%, rgba(3, 6, 14, 0.68) 100%)',
            }}
            className="pointer-events-none absolute inset-0"
          />
        )}

        <canvas
          ref={canvasRef}
          role="img"
          aria-label="知识图谱主题星团画布"
          className="relative z-10 block h-full w-full touch-none"
        />

        {/* Bottom-left live status hint */}
        <div className="pointer-events-none absolute bottom-3 left-3.5 z-20 max-w-[65%] truncate font-mono text-xs text-ink-muted">
          {hoveredText ||
            (lockedNode
              ? `已锁定 · ${lockedNode.label}`
              : '滑动唤醒星场 · 拖拽节点或平移画布 · 点击查看摘要 · 双击直达文章')}
        </div>

        {/* Bottom-right floating preview card on node click */}
        {lockedNode && (
          <div className="absolute bottom-3 right-3 z-20 w-[290px] max-w-[calc(100%-24px)] border border-line bg-surface/92 p-3.5 text-xs shadow-lg backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 font-mono text-[11px]"
                style={{
                  color: isLight ? lockedNode.palette.light : lockedNode.palette.dark,
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: isLight ? lockedNode.palette.light : lockedNode.palette.dark,
                  }}
                />
                {lockedNode.category}
                {lockedMeta?.date ? ` · ${lockedMeta.date}` : ''}
              </span>
              <button
                type="button"
                onClick={() => setLockedNodeId(null)}
                aria-label="关闭预览卡片"
                className="p-0.5 text-ink-dim transition-colors hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <h3 className="mt-1.5 text-sm font-medium leading-snug text-ink">{lockedNode.label}</h3>

            {lockedMeta?.summary && (
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-ink-muted">
                {lockedMeta.summary}
              </p>
            )}

            {lockedMeta && lockedMeta.tags.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1">
                {lockedMeta.tags.slice(0, 5).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onSelectTag?.(tag)}
                    className={`border px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                      activeTag === tag
                        ? 'border-accent bg-accent text-accent-ink'
                        : 'border-line-subtle bg-bg/60 text-ink-dim hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-3 flex items-center justify-between border-t border-line-subtle pt-2.5">
              <span className="font-mono text-[11px] tabular-nums text-ink-dim">
                {lockedLinkCount} 条关联脉络
                {lockedMeta?.readingTime ? ` · 约 ${lockedMeta.readingTime} 分钟` : ''}
              </span>
              {lockedNode.slug && (
                <button
                  type="button"
                  onClick={() => onSelectNote(lockedNode.slug!)}
                  className="inline-flex items-center gap-1 bg-accent px-2.5 py-1 text-xs font-medium text-accent-ink transition-opacity hover:opacity-90"
                >
                  <span>阅读全文</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
