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

interface AmbientStar {
  x: number;
  y: number;
  r: number;
  alpha: number;
  phase: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
  rgb: string;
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

const AMBIENT_STARS: AmbientStar[] = Array.from({ length: 28 }, (_, i) => {
  const hash1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  const hash2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
  return {
    x: hash1 - Math.floor(hash1),
    y: hash2 - Math.floor(hash2),
    r: 0.6 + (i % 3) * 0.35,
    alpha: 0.14 + (i % 4) * 0.08,
    phase: i * 1.43,
  };
});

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
  }, []);

  // Clear locked card if the node disappears when toggling tags or reloading graph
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

    let hovered: LayoutNode | null = null;
    let draggingNode: LayoutNode | null = null;
    let isPanning = false;
    let pointerDownPos = { x: 0, y: 0 };
    let panStart = { x: 0, y: 0, camX: 0, camY: 0 };
    let dragMoved = false;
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

    const getRenderPos = (n: LayoutNode, elapsedSec: number) => {
      const bloomT = reducedMotion ? 1 : Math.min(1, elapsedSec / 0.58);
      const easeOut = 1 - (1 - bloomT) ** 3;
      const bloomScale = 0.88 + 0.12 * easeOut;

      let rx = width / 2 + (n.x - width / 2) * bloomScale;
      let ry = height / 2 + (n.y - height / 2) * bloomScale;

      if (!reducedMotion && n !== draggingNode) {
        const amp = n.type === 'note' ? 1.8 : 2.2;
        rx += Math.sin(elapsedSec * 0.45 + n.phaseX) * amp;
        ry += Math.cos(elapsedSec * 0.38 + n.phaseY) * amp;
      }

      return { x: rx, y: ry };
    };

    const hitTest = (sx: number, sy: number, elapsedSec: number): LayoutNode | null => {
      const layout = layoutRef.current;
      if (!layout) return null;
      const pt = screenToWorld(sx, sy);
      // Notes have priority over tags
      for (let i = layout.nodes.length - 1; i >= 0; i--) {
        const n = layout.nodes[i];
        if (n.type !== 'note') continue;
        const pos = getRenderPos(n, elapsedSec);
        const hitR = (n.radius + 13) / Math.max(cameraRef.current.scale * 0.85, 0.75);
        if (Math.hypot(pt.x - pos.x, pt.y - pos.y) <= hitR) return n;
      }
      for (let i = layout.nodes.length - 1; i >= 0; i--) {
        const n = layout.nodes[i];
        if (n.type !== 'tag') continue;
        const pos = getRenderPos(n, elapsedSec);
        const hitR = (n.radius + 11) / Math.max(cameraRef.current.scale * 0.85, 0.75);
        if (Math.hypot(pt.x - pos.x, pt.y - pos.y) <= hitR) return n;
      }
      return null;
    };

    const spawnRipple = (x: number, y: number, rgb: string, maxR = 46) => {
      ripples.push({ x, y, r: 6, maxR, alpha: 0.48, rgb });
    };

    const onPointerDown = (e: PointerEvent) => {
      const p = getCanvasPos(e);
      pointerDownPos = p;
      dragMoved = false;
      const elapsedSec = (performance.now() - mountStart) / 1000;
      const hit = hitTest(p.x, p.y, elapsedSec);
      if (hit) {
        draggingNode = hit;
        const pos = getRenderPos(hit, elapsedSec);
        const rgb = filterRef.current.isLight ? hit.palette.lightRgb : hit.palette.darkRgb;
        spawnRipple(pos.x, pos.y, rgb, 52);
        canvas.setPointerCapture(e.pointerId);
      } else {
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
      mouseNorm.x = p.x / Math.max(width, 1);
      mouseNorm.y = 1 - p.y / Math.max(height, 1);

      if (Math.hypot(p.x - pointerDownPos.x, p.y - pointerDownPos.y) > 4) {
        dragMoved = true;
      }

      if (draggingNode) {
        const pt = screenToWorld(p.x, p.y);
        draggingNode.x = Math.max(44, Math.min(width - 44, pt.x));
        draggingNode.y = Math.max(40, Math.min(height - 36, pt.y));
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
      mouseNorm.x = 0.5;
      mouseNorm.y = 0.5;
      setHoveredText('');
    };

    // Ctrl/Meta + Wheel (including trackpad pinch-to-zoom) zooms without hijacking vertical page scroll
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
      if (!layout) return;

      const {
        activeCategory: curCategory,
        activeTag: curTag,
        isLight: lightMode,
        noteMetaBySlug: metaMap,
        lockedNodeId: curLockedId,
      } = filterRef.current;

      // Subtle parallax on dark cosmic backdrop only
      if (bgLayerRef.current && !reducedMotion && !lightMode) {
        const targetX = (0.5 - mouseNorm.x) * 14 + Math.sin(elapsedSec * 0.12) * 3;
        const targetY = (mouseNorm.y - 0.5) * 10 + Math.cos(elapsedSec * 0.09) * 2.5;
        smoothPar.x += (targetX - smoothPar.x) * 0.05;
        smoothPar.y += (targetY - smoothPar.y) * 0.05;
        bgLayerRef.current.style.transform = `translate3d(${smoothPar.x.toFixed(2)}px, ${smoothPar.y.toFixed(2)}px, 0) scale(1.05)`;
      }

      ctx.clearRect(0, 0, width, height);

      // 1. Quiet observatory ambient layer
      if (lightMode) {
        // Subtle architectural drafting dot grid
        ctx.fillStyle = 'rgba(15, 23, 42, 0.065)';
        for (let gx = 24; gx < width; gx += 30) {
          for (let gy = 24; gy < height; gy += 30) {
            ctx.fillRect(gx, gy, 1, 1);
          }
        }
      } else {
        // 28 quiet ambient stars (restrained, never competing with foreground nodes)
        for (const s of AMBIENT_STARS) {
          const twinkle = reducedMotion ? 0.8 : 0.62 + 0.38 * Math.sin(elapsedSec * 0.75 + s.phase);
          ctx.fillStyle = `rgba(210, 226, 255, ${(s.alpha * twinkle).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Compute rendered positions in world space
      const renderedX = new Float64Array(layout.nodes.length);
      const renderedY = new Float64Array(layout.nodes.length);
      for (let i = 0; i < layout.nodes.length; i++) {
        const pos = getRenderPos(layout.nodes[i], elapsedSec);
        renderedX[i] = pos.x;
        renderedY[i] = pos.y;
      }

      // Determine active highlight focus: hover > locked > external category/tag filter
      const focusId = hovered?.id ?? curLockedId;
      const focusNeighbors = focusId ? layout.adjacency.get(focusId) : null;
      const hasExternalFilter = curCategory !== '全部' || curTag !== '';

      const matchesFilter = (n: LayoutNode): boolean => {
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

      const isNodeFocused = (n: LayoutNode): boolean => {
        if (focusId) {
          return n.id === focusId || Boolean(focusNeighbors?.has(n.id));
        }
        return matchesFilter(n);
      };

      // Apply camera transform
      const cam = cameraRef.current;
      ctx.save();
      ctx.translate(width / 2 + cam.x, height / 2 + cam.y);
      ctx.scale(cam.scale, cam.scale);
      ctx.translate(-width / 2, -height / 2);

      // 2. Semantic category constellation halos & eyebrows
      for (const cl of layout.clusters) {
        const rgb = lightMode ? cl.palette.lightRgb : cl.palette.darkRgb;
        const clusterActive = curCategory === '全部' || curCategory === cl.category;
        const clusterDim = focusId ? 0.55 : clusterActive ? 1 : 0.25;

        const grad = ctx.createRadialGradient(cl.x, cl.y, 8, cl.x, cl.y, cl.radius);
        grad.addColorStop(0, `rgba(${rgb}, ${(lightMode ? 0.085 : 0.115) * clusterDim})`);
        grad.addColorStop(0.72, `rgba(${rgb}, ${(lightMode ? 0.028 : 0.035) * clusterDim})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cl.x, cl.y, cl.radius, 0, Math.PI * 2);
        ctx.fill();

        // Delicate dashed sector boundary
        ctx.strokeStyle = `rgba(${rgb}, ${(lightMode ? 0.2 : 0.17) * clusterDim})`;
        ctx.lineWidth = 0.85;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(cl.x, cl.y, cl.radius * 0.88, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Sector header eyebrow
        ctx.font = '600 11px ui-monospace, "SF Mono", "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = `rgba(${rgb}, ${(lightMode ? 0.88 : 0.78) * clusterDim})`;
        ctx.fillText(
          `${cl.palette.code} · ${cl.category} (${cl.count})`,
          cl.x,
          cl.y - cl.radius * 0.88 - 8
        );
      }

      // 3. Curved constellation edges (pulses run ONLY along focused edges)
      for (let i = 0; i < layout.edges.length; i++) {
        const e = layout.edges[i];
        const sNode = layout.nodes[e.sourceIdx];
        const tNode = layout.nodes[e.targetIdx];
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
        const cxp = mx + (-dy / len) * e.curveAmp * e.curveSign;
        const cyp = my + (dx / len) * e.curveAmp * e.curveSign;

        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cxp, cyp, x1, y1);

        if (e.kind === 'tag') {
          ctx.setLineDash([2, 3]);
          ctx.strokeStyle = lightMode
            ? active
              ? 'rgba(71, 85, 105, 0.32)'
              : 'rgba(15, 23, 42, 0.04)'
            : active
              ? 'rgba(148, 163, 184, 0.28)'
              : 'rgba(255, 255, 255, 0.03)';
          ctx.lineWidth = focusId && active ? 1 : 0.75;
        } else {
          ctx.setLineDash(e.sameCluster ? [] : [4, 4]);
          const rgb = lightMode ? sNode.palette.lightRgb : sNode.palette.darkRgb;
          ctx.strokeStyle = active
            ? focusId
              ? `rgba(${rgb}, ${lightMode ? 0.8 : 0.85})`
              : `rgba(${rgb}, ${
                  lightMode ? (e.sameCluster ? 0.36 : 0.2) : e.sameCluster ? 0.42 : 0.22
                })`
            : lightMode
              ? 'rgba(15, 23, 42, 0.045)'
              : 'rgba(255, 255, 255, 0.04)';
          ctx.lineWidth = focusId && active ? 1.55 : e.sameCluster ? 1.15 : 0.85;
        }
        ctx.stroke();

        if (!reducedMotion && focusId && active && e.kind === 'related') {
          const p = (elapsedSec * 0.45 + i * 0.23) % 1;
          const mt = 1 - p;
          const px = mt * mt * x0 + 2 * mt * p * cxp + p * p * x1;
          const py = mt * mt * y0 + 2 * mt * p * cyp + p * p * y1;
          ctx.fillStyle = lightMode ? '#0F172A' : '#FFFFFF';
          ctx.beginPath();
          ctx.arc(px, py, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.setLineDash([]);

      // 4. Subtle click ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += (rp.maxR - rp.r) * Math.min(1, dt * 4.5) + dt * 14;
        rp.alpha -= dt * 0.9;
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

      // 5. Render nodes (tags first, note hubs on top)
      for (const pass of ['tag', 'note'] as const) {
        for (const n of layout.nodes) {
          if (n.type !== pass) continue;
          const px = renderedX[n.idx];
          const py = renderedY[n.idx];
          const focused = isNodeFocused(n);
          const isCurrent = n.id === focusId;
          const alpha = focused ? 1 : 0.16;

          if (n.type === 'tag') {
            const sz = isCurrent ? n.radius * 1.35 : n.radius;
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = lightMode
              ? `rgba(100, 116, 139, ${0.78 * alpha})`
              : `rgba(148, 163, 184, ${0.76 * alpha})`;
            ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
            ctx.restore();

            ctx.font = '10.5px ui-monospace, "SF Mono", Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = lightMode
              ? `rgba(71, 85, 105, ${0.86 * alpha})`
              : `rgba(148, 163, 184, ${0.84 * alpha})`;
            ctx.fillText(n.shortLabel, px, py + sz + 13);
            continue;
          }

          const rgb = lightMode ? n.palette.lightRgb : n.palette.darkRgb;
          const color = lightMode ? n.palette.light : n.palette.dark;

          // Focus outer ring
          if (isCurrent) {
            ctx.beginPath();
            ctx.arc(px, py, n.radius + 5.5, 0, Math.PI * 2);
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.35;
            ctx.stroke();
          }

          // Soft atmospheric corona
          const auraR = n.radius * 2.8;
          const aura = ctx.createRadialGradient(px, py, 1, px, py, auraR);
          aura.addColorStop(
            0,
            `rgba(${rgb}, ${(isCurrent ? 0.42 : lightMode ? 0.16 : 0.24) * alpha})`
          );
          aura.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(px, py, auraR, 0, Math.PI * 2);
          ctx.fill();

          // Crisp core + category halo stroke
          ctx.beginPath();
          ctx.arc(px, py, n.radius, 0, Math.PI * 2);
          ctx.fillStyle = lightMode
            ? `rgba(255, 255, 255, ${0.98 * alpha})`
            : `rgba(248, 250, 252, ${0.96 * alpha})`;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = `rgba(${rgb}, ${alpha})`;
          ctx.stroke();

          // Label pill (frosted translucent, never heavy black box)
          ctx.font = `${isCurrent ? '600' : '500'} 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
          ctx.textAlign = 'center';
          const tw = ctx.measureText(n.shortLabel).width;
          const pillY = py + n.radius + 5;
          if (focused) {
            ctx.fillStyle = lightMode ? 'rgba(248, 250, 252, 0.88)' : 'rgba(6, 10, 20, 0.62)';
            drawRoundedRect(ctx, px - tw / 2 - 5, pillY, tw + 10, 18, 3);
            ctx.fill();
            if (isCurrent) {
              ctx.strokeStyle = `rgba(${rgb}, 0.6)`;
              ctx.lineWidth = 0.85;
              ctx.stroke();
            }
          }
          ctx.fillStyle = lightMode
            ? `rgba(15, 23, 42, ${0.92 * alpha})`
            : `rgba(241, 245, 249, ${0.94 * alpha})`;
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
        {/* Restrained deep-space backdrop for dark themes only (Porcelain uses clean drafting paper) */}
        {!isLight && !voidWormhole && (
          <div
            ref={bgLayerRef}
            aria-hidden="true"
            style={
              wormhole
                ? {
                    backgroundImage: `url(${wormholeSky})`,
                    opacity: reading ? 0.22 + brightness * 0.12 : 0.24 + brightness * 0.18,
                    filter: 'saturate(0.75) blur(1px)',
                    transform: 'translate3d(0, 0, 0) scale(1.05)',
                  }
                : {
                    backgroundImage: `url(${milkyWaySky})`,
                    opacity: 0.22,
                    filter: 'saturate(0.7) blur(1px)',
                    transform: 'translate3d(0, 0, 0) scale(1.05)',
                  }
            }
            className="pointer-events-none absolute inset-0 bg-cover bg-center will-change-transform"
          />
        )}

        {/* Calm observatory radial vignette for high foreground contrast */}
        {!isLight && (
          <div
            aria-hidden="true"
            style={{
              background: voidWormhole
                ? 'radial-gradient(ellipse at center, rgba(16, 28, 52, 0.16) 0%, rgba(2, 4, 10, 0.72) 100%)'
                : 'radial-gradient(ellipse at center, rgba(6, 10, 20, 0.32) 20%, rgba(4, 7, 14, 0.84) 100%)',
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
              : '拖拽画布平移 · 点击星点查看摘要 · 双击直达文章 · ⌘/Ctrl + 滚轮缩放')}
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
