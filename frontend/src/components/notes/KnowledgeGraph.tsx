import { ArrowUpRight, RotateCcw, Tags, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import milkyWaySky from '../../assets/milky-way-sky.jpg';
import wormholeSky from '../../assets/wormhole-sky.jpg';
import type { KnowledgeGraph as GraphData, NoteMeta } from '../../lib/api';
import { isWormholeTheme, useTheme } from '../../lib/theme';
import {
  type ClusterRegion,
  computeClusteredGraph,
  createGraphProjector,
  type GraphLayoutResult,
  type LayoutNode,
  type ProjectedPoint,
  perspectiveScale,
  resolveScreenLabels,
  type ScreenLabel,
} from './graphLayout';

interface Star3D {
  x: number;
  y: number;
  z: number;
  r: number;
  alpha: number;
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
  vz: number;
  restX: number;
  restY: number;
  restZ: number;
  freqX: number;
  freqY: number;
  freqZ: number;
}

interface CanvasLabel extends ScreenLabel {
  kind: 'note' | 'tag' | 'heading';
  text: string;
  font: string;
  rgb: string;
  alpha: number;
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

const DEFAULT_PITCH = 0.16;
const MAX_PITCH = 0.86;
const MIN_SCALE = 0.65;
const MAX_SCALE = 2.2;

function create3DStarfield(): Star3D[] {
  return Array.from({ length: 112 }, (_, i) => {
    const h1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    const h2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
    const h3 = Math.sin(i * 419.2 + 97.1) * 43758.5453;
    const u = h1 - Math.floor(h1);
    const v = h2 - Math.floor(h2);
    const w = h3 - Math.floor(h3);

    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const radius = 340 + w * 290;
    const layer = i < 72 ? 0 : i < 102 ? 1 : 2;

    return {
      x: radius * Math.sin(phi) * Math.cos(theta),
      y: radius * Math.cos(phi) * 0.72,
      z: radius * Math.sin(phi) * Math.sin(theta),
      r:
        layer === 0
          ? 0.55 + (i % 3) * 0.14
          : layer === 1
            ? 0.9 + (i % 3) * 0.2
            : 1.3 + (i % 2) * 0.25,
      alpha:
        layer === 0
          ? 0.22 + (i % 5) * 0.06
          : layer === 1
            ? 0.42 + (i % 4) * 0.08
            : 0.72 + (i % 3) * 0.06,
      twinkleSpeed: 0.7 + (i % 8) * 0.24,
      twinklePhase: i * 1.91,
      breather: layer === 2,
      rgb: STAR_SPECTRUM[i % STAR_SPECTRUM.length],
    };
  });
}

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

// A centered point-spread profile. The reticle stays hairline-thin at any zoom.
function drawBeacon(
  ctx: CanvasRenderingContext2D,
  rgb: string,
  light: boolean,
  focused: boolean,
  size: number,
  breath: number
) {
  const ink = light ? '19, 55, 130' : '255, 255, 255';
  const extent = size * (2.65 + breath * 0.1);
  const corona = ctx.createRadialGradient(0, 0, 0, 0, 0, extent);
  corona.addColorStop(0, `rgba(${ink}, 1)`);
  corona.addColorStop(0.055, `rgba(${rgb}, ${light ? 0.58 : 0.96})`);
  corona.addColorStop(0.16, `rgba(${rgb}, ${light ? 0.2 : 0.48})`);
  corona.addColorStop(0.38, `rgba(${rgb}, ${light ? 0.08 : 0.16})`);
  corona.addColorStop(0.68, `rgba(${rgb}, ${light ? 0.025 : 0.05})`);
  corona.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = corona;
  ctx.fillRect(-extent, -extent, extent * 2, extent * 2);

  const ring = size * 0.78;
  ctx.lineWidth = 0.75;
  ctx.strokeStyle = `rgba(${rgb}, ${focused ? 0.86 : 0.42})`;
  ctx.beginPath();
  ctx.arc(0, 0, ring, 0, Math.PI * 2);
  ctx.stroke();
  if (focused) {
    const outer = ring + 4;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.moveTo(Math.cos(a) * (outer - 2), Math.sin(a) * (outer - 2));
      ctx.lineTo(Math.cos(a) * (outer + 2), Math.sin(a) * (outer + 2));
      ctx.moveTo(Math.cos(a + 0.18) * outer, Math.sin(a + 0.18) * outer);
      ctx.arc(0, 0, outer, a + 0.18, a + Math.PI / 2 - 0.18);
    }
    ctx.stroke();
  }

  // Concave flanks taper to four fine diffraction spikes beyond the ring.
  ctx.rotate(-0.12);
  const spike = size * (1.28 + breath * 0.035);
  const center = size * 0.13;
  const rays = ctx.createRadialGradient(0, 0, 0, 0, 0, spike);
  rays.addColorStop(0, `rgb(${ink})`);
  rays.addColorStop(0.32, `rgba(${ink}, 0.98)`);
  rays.addColorStop(1, `rgba(${light ? ink : rgb}, 0.42)`);
  ctx.fillStyle = rays;
  ctx.beginPath();
  ctx.moveTo(spike, 0);
  for (let i = 0; i < 4; i++) {
    ctx.bezierCurveTo(spike * 0.36, 0.5, center * 1.65, 0.5, center, center);
    ctx.bezierCurveTo(0.5, center * 1.65, 0.5, spike * 0.36, 0, spike);
    ctx.rotate(Math.PI / 2);
  }
  ctx.fill();
  ctx.fillStyle = light ? 'rgb(10, 30, 76)' : 'white';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1.3, center), 0, Math.PI * 2);
  ctx.fill();
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  labels: CanvasLabel[],
  width: number,
  height: number,
  light: boolean,
  preview: HTMLDivElement | null
) {
  const obstacles = [{ left: 0, top: height - 31, width: width * 0.65 + 16, height: 31 }];
  if (preview) {
    obstacles.push({
      left: preview.offsetLeft,
      top: preview.offsetTop,
      width: preview.offsetWidth,
      height: preview.offsetHeight,
    });
  }
  const placed = resolveScreenLabels(labels, width, height, obstacles);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 0.75;
  for (const { label, left, top, width: w, height: h, offset } of placed) {
    const { x, y, radius, rgb, alpha } = label;
    ctx.globalAlpha = alpha;
    if (offset) {
      const tx = Math.max(left, Math.min(left + w, x + (left + w / 2 - x) * 0.32));
      const ty = Math.max(top, Math.min(top + h, y));
      const distance = Math.hypot(tx - x, ty - y) || 1;
      const t = Math.max(radius, distance - 9) / distance;
      ctx.strokeStyle = `rgba(${rgb}, 0.62)`;
      ctx.beginPath();
      ctx.moveTo(x + (tx - x) * t, y + (ty - y) * t);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    if (label.kind === 'note') {
      drawRoundedRect(ctx, left, top, w, h, 4);
      ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.72)' : 'rgba(5, 12, 27, 0.55)';
      ctx.fill();
      ctx.strokeStyle = `rgba(${rgb}, ${label.focused ? 0.76 : 0.21})`;
      ctx.stroke();
      ctx.fillStyle = light ? 'rgb(15, 23, 42)' : 'rgb(245, 249, 255)';
    } else {
      ctx.fillStyle = `rgb(${rgb})`;
    }
    ctx.font = label.font;
    ctx.fillText(label.text, left + w / 2, top + h / 2 + 0.5);
  }
  ctx.restore();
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
  const previewRef = useRef<HTMLDivElement>(null);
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

  // 3D Orbit camera state (yaw, pitch, angular inertia, zoom scale)
  const cameraRef = useRef({
    yaw: 0,
    pitch: DEFAULT_PITCH,
    velYaw: 0,
    velPitch: 0,
    scale: 1,
    resetting: false,
  });
  const liveNodesRef = useRef<LiveNode[]>([]);
  const layoutRef = useRef<GraphLayoutResult | null>(null);

  const applyZoom = useCallback((factor: number) => {
    const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cameraRef.current.scale * factor));
    cameraRef.current.scale = next;
    setZoomPercent(Math.round(next * 100));
  }, []);

  const resetView = useCallback(() => {
    cameraRef.current.velYaw = 0;
    cameraRef.current.velPitch = 0;
    cameraRef.current.scale = 1;
    cameraRef.current.resetting = true;
    setZoomPercent(100);
    setLockedNodeId(null);
    for (const n of liveNodesRef.current) {
      n.vx = (n.restX - n.x) * 0.14;
      n.vy = (n.restY - n.y) * 0.14;
      n.vz = (n.restZ - n.z) * 0.14;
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
    const stars3D = create3DStarfield();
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
        vz: 0,
        restX: n.x,
        restY: n.y,
        restZ: n.z,
        freqX: 0.46 + (idx % 4) * 0.08,
        freqY: 0.4 + (idx % 3) * 0.09,
        freqZ: 0.35 + (idx % 5) * 0.06,
      }));

      edgeRestLens = computed.edges.map((e) => {
        const s = computed.nodes[e.sourceIdx];
        const t = computed.nodes[e.targetIdx];
        return Math.hypot(t.x - s.x, t.y - s.y, t.z - s.z) || 1;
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
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');

    let hovered: LiveNode | null = null;
    let draggingNode: LiveNode | null = null;
    let dragPlaneZ = 0;
    let isOrbiting = false;
    let pointerDownPos = { x: 0, y: 0 };
    let pointerPos: { x: number; y: number } | null = null;
    let lastPointerPos: { x: number; y: number } | null = null;
    let dragMoved = false;
    let kineticEnergy = 0;
    const mouseNorm = { x: 0.5, y: 0.5 };
    const smoothHoverTilt = { yaw: 0, pitch: 0 };
    const smoothPar = { x: 0, y: 0 };
    const ripples: Ripple[] = [];
    let reducedMotion = motionPreference.matches;
    const onMotionChange = () => {
      reducedMotion = motionPreference.matches;
      if (reducedMotion) {
        ripples.length = 0;
        meteor = null;
      }
    };
    motionPreference.addEventListener('change', onMotionChange);

    // Active rotation snapshot for consistent hit-testing and unprojection
    let currentEffYaw = 0;
    let currentEffPitch = DEFAULT_PITCH;
    let lastProjected: ProjectedPoint[] = [];

    const unprojectToWorld3D = (
      sx: number,
      sy: number,
      camZ: number,
      yaw: number,
      pitch: number,
      scale: number
    ) => {
      const persp = perspectiveScale(camZ);
      const x1 = (sx - width / 2) / (persp * scale);
      const y2 = (sy - height / 2) / (persp * scale);
      const z2 = camZ;

      // Inverse X rotation (-pitch)
      const cosX = Math.cos(-pitch);
      const sinX = Math.sin(-pitch);
      const oy = y2 * cosX - z2 * sinX;
      const z1 = y2 * sinX + z2 * cosX;

      // Inverse Y rotation (-yaw)
      const cosY = Math.cos(-yaw);
      const sinY = Math.sin(-yaw);
      const ox = x1 * cosY + z1 * sinY;
      const oz = -x1 * sinY + z1 * cosY;

      return {
        x: width / 2 + ox,
        y: height / 2 + oy,
        z: oz,
      };
    };

    const getCanvasPos = (e: PointerEvent | WheelEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const getWorldPos3D = (n: LiveNode, elapsedSec: number) => {
      const bloomT = reducedMotion ? 1 : Math.min(1, elapsedSec / 0.72);
      const easeOut = 1 - (1 - bloomT) ** 3;
      const bloomScale = 0.84 + 0.16 * easeOut;

      let ox = (n.x - width / 2) * bloomScale;
      let oy = (n.y - height / 2) * bloomScale;
      let oz = n.z * bloomScale;

      if (!reducedMotion && n !== draggingNode) {
        const amp = n.type === 'note' ? 3.2 : 3.8;
        ox += Math.sin(elapsedSec * n.freqX + n.phaseX) * amp;
        oy += Math.cos(elapsedSec * n.freqY + n.phaseY) * amp;
        oz += Math.sin(elapsedSec * n.freqZ + n.phaseX * 0.7) * (amp * 1.4);
      }

      return { ox, oy, oz };
    };

    // Real 3D multi-hop Hooke spring network + 3D soft repulsion + gentle cluster tether
    const tickElasticPhysics3D = () => {
      const nodes = liveNodesRef.current;
      const layout = layoutRef.current;
      if (!layout) return;

      // 1. 3D Elastic edge springs (propagates smoothly across 1-hop, 2-hop, 3-hop stars)
      for (let i = 0; i < layout.edges.length; i++) {
        const e = layout.edges[i];
        const s = nodes[e.sourceIdx];
        const t = nodes[e.targetIdx];
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dz = t.z - s.z;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const restLen = edgeRestLens[i] || 110;
        const stretch = dist - restLen;
        const stiffness = e.kind === 'related' ? 0.072 : 0.055;
        const force = stretch * stiffness;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        const fz = (dz / dist) * force;

        if (s !== draggingNode) {
          s.vx += fx;
          s.vy += fy;
          s.vz += fz;
        }
        if (t !== draggingNode) {
          t.vx -= fx;
          t.vy -= fy;
          t.vz -= fz;
        }
      }

      // 2. 3D short-range repulsion so displaced stars nudge nearby stars aside
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dy, dz) || 0.5;
          const restDist = Math.hypot(b.restX - a.restX, b.restY - a.restY, b.restZ - a.restZ);
          const clearance = Math.min(restDist, a.type === 'note' && b.type === 'note' ? 96 : 68);
          if (dist < clearance) {
            const push = (clearance - dist) * 0.095;
            const fx = (dx / dist) * push;
            const fy = (dy / dist) * push;
            const fz = (dz / dist) * push;
            if (a !== draggingNode) {
              a.vx -= fx;
              a.vy -= fy;
              a.vz -= fz;
            }
            if (b !== draggingNode) {
              b.vx += fx;
              b.vy += fy;
              b.vz += fz;
            }
          }
        }
      }

      // 3. Soft cluster tether + silky damping
      let energy = 0;
      for (const n of nodes) {
        if (n === draggingNode) continue;
        const tether = draggingNode ? 0.012 : 0.022;
        n.vx += (n.restX - n.x) * tether;
        n.vy += (n.restY - n.y) * tether;
        n.vz += (n.restZ - n.z) * tether;
        n.vx *= 0.85;
        n.vy *= 0.85;
        n.vz *= 0.85;

        const speed = Math.hypot(n.vx, n.vy, n.vz);
        if (speed > 12) {
          n.vx = (n.vx / speed) * 12;
          n.vy = (n.vy / speed) * 12;
          n.vz = (n.vz / speed) * 12;
        }
        n.x = Math.max(32, Math.min(width - 32, n.x + n.vx));
        n.y = Math.max(32, Math.min(height - 32, n.y + n.vy));
        n.z = Math.max(-220, Math.min(220, n.z + n.vz));
        energy +=
          n.vx * n.vx +
          n.vy * n.vy +
          n.vz * n.vz +
          (n.restX - n.x) ** 2 * 0.01 +
          (n.restY - n.y) ** 2 * 0.01 +
          (n.restZ - n.z) ** 2 * 0.01;
      }
      kineticEnergy = energy;
    };

    // Hit test front-to-back using live 3D projected screen coordinates
    const hitTest = (sx: number, sy: number): LiveNode | null => {
      const nodes = liveNodesRef.current;
      if (lastProjected.length !== nodes.length) return null;

      let bestNote: { node: LiveNode; z: number } | null = null;
      let bestTag: { node: LiveNode; z: number } | null = null;

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const p = lastProjected[i];
        const hitR = n.radius * p.persp * cameraRef.current.scale + (n.type === 'note' ? 14 : 11);
        if (Math.hypot(sx - p.sx, sy - p.sy) <= hitR) {
          if (n.type === 'note') {
            if (!bestNote || p.z < bestNote.z) bestNote = { node: n, z: p.z };
          } else if (!bestTag || p.z < bestTag.z) {
            bestTag = { node: n, z: p.z };
          }
        }
      }

      return bestNote?.node ?? bestTag?.node ?? null;
    };

    const spawnRipple = (sx: number, sy: number, rgb: string, maxR = 56) => {
      if (reducedMotion) return;
      ripples.push({ x: sx, y: sy, r: 7, maxR, alpha: 0.56, rgb });
    };

    const onPointerDown = (e: PointerEvent) => {
      const p = getCanvasPos(e);
      pointerDownPos = p;
      pointerPos = p;
      lastPointerPos = p;
      dragMoved = false;
      cameraRef.current.resetting = false;

      const hit = hitTest(p.x, p.y);
      if (hit) {
        draggingNode = hit;
        const proj = lastProjected[hit.idx];
        dragPlaneZ = proj ? proj.z : 0;
        kineticEnergy = 5;
        const rgb = filterRef.current.isLight ? hit.palette.lightRgb : hit.palette.darkRgb;
        if (proj) spawnRipple(proj.sx, proj.sy, rgb, 64);
        canvas.setPointerCapture(e.pointerId);
      } else {
        spawnRipple(p.x, p.y, filterRef.current.isLight ? '15, 23, 42' : '218, 232, 255', 42);
        isOrbiting = true;
        cameraRef.current.velYaw = 0;
        cameraRef.current.velPitch = 0;
        canvas.setPointerCapture(e.pointerId);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const p = getCanvasPos(e);

      if (Math.hypot(p.x - pointerDownPos.x, p.y - pointerDownPos.y) > 4) {
        dragMoved = true;
      }

      // 3D drag of a star on its camera-aligned depth plane
      if (draggingNode) {
        const world = unprojectToWorld3D(
          p.x,
          p.y,
          dragPlaneZ,
          currentEffYaw,
          currentEffPitch,
          cameraRef.current.scale
        );
        draggingNode.x = Math.max(32, Math.min(width - 32, world.x));
        draggingNode.y = Math.max(32, Math.min(height - 32, world.y));
        draggingNode.z = Math.max(-220, Math.min(220, world.z));
        draggingNode.vx = 0;
        draggingNode.vy = 0;
        draggingNode.vz = 0;
        kineticEnergy = 6;
        lastPointerPos = p;
        pointerPos = p;
        canvas.style.cursor = 'grabbing';
        return;
      }

      // 3D Orbit when dragging empty space
      if (isOrbiting && lastPointerPos) {
        const dx = p.x - lastPointerPos.x;
        const dy = p.y - lastPointerPos.y;
        const dYaw = dx * 0.0058;
        const dPitch = -dy * 0.0046;
        cameraRef.current.yaw += dYaw;
        cameraRef.current.pitch = Math.max(
          -MAX_PITCH,
          Math.min(MAX_PITCH, cameraRef.current.pitch + dPitch)
        );
        cameraRef.current.velYaw = dYaw * 0.72;
        cameraRef.current.velPitch = dPitch * 0.72;
        lastPointerPos = p;
        pointerPos = p;
        canvas.style.cursor = 'grabbing';
        return;
      }

      // Wake breeze when gliding cursor across stars
      if (
        lastPointerPos &&
        !reducedMotion &&
        lastProjected.length === liveNodesRef.current.length
      ) {
        const swipeVx = (p.x - lastPointerPos.x) * 0.042;
        const swipeVy = (p.y - lastPointerPos.y) * 0.042;
        if (Math.hypot(swipeVx, swipeVy) > 0.14) {
          for (const n of liveNodesRef.current) {
            const proj = lastProjected[n.idx];
            const d = Math.hypot(proj.sx - p.x, proj.sy - p.y);
            if (d < 140) {
              const influence = (1 - d / 140) * 0.48;
              n.vx += swipeVx * influence;
              n.vy += swipeVy * influence;
              kineticEnergy = Math.max(kineticEnergy, 2.2);
            }
          }
        }
      }

      lastPointerPos = p;
      pointerPos = p;
      mouseNorm.x = p.x / Math.max(width, 1);
      mouseNorm.y = 1 - p.y / Math.max(height, 1);

      const hit = hitTest(p.x, p.y);
      if (hit !== hovered) {
        hovered = hit;
        if (hit) {
          const proj = lastProjected[hit.idx];
          const rgb = filterRef.current.isLight ? hit.palette.lightRgb : hit.palette.darkRgb;
          if (proj) spawnRipple(proj.sx, proj.sy, rgb, hit.type === 'note' ? 54 : 34);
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
      if (draggingNode || isOrbiting) {
        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }

      if (draggingNode && dragMoved) {
        kineticEnergy = Math.max(kineticEnergy, 6);
      }

      if (!dragMoved) {
        const p = getCanvasPos(e);
        const hit = hitTest(p.x, p.y);
        if (hit?.type === 'note') {
          setLockedNodeId((cur) => (cur === hit.id ? null : hit.id));
        } else if (hit?.type === 'tag' && onSelectTagRef.current) {
          onSelectTagRef.current(hit.label.replace(/^#/, ''));
        } else if (!hit) {
          setLockedNodeId(null);
        }
      }

      draggingNode = null;
      isOrbiting = false;
    };

    const onDoubleClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
      if (hit?.type === 'note' && hit.slug) {
        onSelectNoteRef.current(hit.slug);
      }
    };

    const onPointerLeave = () => {
      hovered = null;
      draggingNode = null;
      isOrbiting = false;
      pointerPos = null;
      lastPointerPos = null;
      mouseNorm.x = 0.5;
      mouseNorm.y = 0.5;
      setHoveredText('');
    };

    // Ctrl/Meta + Wheel zooms cleanly without hijacking vertical page scrolling
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cameraRef.current.scale * factor));
      cameraRef.current.scale = next;
      setZoomPercent(Math.round(next * 100));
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

    // Helper: draw a projected 3D circle in world space (arbitrary center, radius, XZ tilt, XY tilt)
    const draw3DRing = (
      cx: number,
      cy: number,
      cz: number,
      radius: number,
      tiltX: number,
      tiltZ: number,
      phase: number,
      segments: number,
      project3D: ReturnType<typeof createGraphProjector>,
      strokeStyle: string,
      lineWidth: number,
      dash: number[] = [],
      tickCount = 0
    ) => {
      const cosTX = Math.cos(tiltX);
      const sinTX = Math.sin(tiltX);
      const cosTZ = Math.cos(tiltZ);
      const sinTZ = Math.sin(tiltZ);

      ctx.beginPath();
      for (let s = 0; s <= segments; s++) {
        const a = phase + (s / segments) * Math.PI * 2;
        const lx = Math.cos(a) * radius;
        const ly = Math.sin(a) * radius;

        // Tilt ring in local 3D space
        const ry = ly * cosTX;
        const rz = ly * sinTX;
        const rx = lx * cosTZ - ry * sinTZ;
        const ry2 = lx * sinTZ + ry * cosTZ;

        const pt = project3D(cx + rx, cy + ry2, cz + rz);
        if (s === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);

        // Project radial graduations in the same plane as the ring.
        if (tickCount && s < segments && s % (segments / tickCount) === 0) {
          const major = s % ((segments * 3) / tickCount) === 0;
          const k = 1 + (major ? 7 : 3) / radius;
          const tip = project3D(cx + rx * k, cy + ry2 * k, cz + rz * k);
          ctx.lineTo(tip.sx, tip.sy);
          ctx.moveTo(pt.sx, pt.sy);
        }
      }
      ctx.setLineDash(dash);
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
      ctx.setLineDash([]);
    };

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

      // Update 3D camera inertia, smooth hover tilt & reset glide
      const cam = cameraRef.current;
      if (reducedMotion) {
        cam.velYaw = cam.velPitch = 0;
        if (cam.resetting) {
          cam.yaw = 0;
          cam.pitch = DEFAULT_PITCH;
        }
      }
      if (cam.resetting) {
        cam.yaw += (0 - cam.yaw) * 0.1;
        cam.pitch += (DEFAULT_PITCH - cam.pitch) * 0.1;
        if (Math.abs(cam.yaw) < 0.002 && Math.abs(cam.pitch - DEFAULT_PITCH) < 0.002) {
          cam.yaw = 0;
          cam.pitch = DEFAULT_PITCH;
          cam.resetting = false;
        }
      } else if (!isOrbiting) {
        cam.yaw += cam.velYaw;
        cam.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, cam.pitch + cam.velPitch));
        cam.velYaw *= 0.93;
        cam.velPitch *= 0.93;
      }

      const targetHoverYaw = reducedMotion ? 0 : (mouseNorm.x - 0.5) * 0.24;
      const targetHoverPitch = reducedMotion ? 0 : (0.5 - mouseNorm.y) * 0.16;
      smoothHoverTilt.yaw += (targetHoverYaw - smoothHoverTilt.yaw) * 0.06;
      smoothHoverTilt.pitch += (targetHoverPitch - smoothHoverTilt.pitch) * 0.06;

      // Gentle living spatial sway even when idle so the 3D depth breathes continuously
      const ambientYaw = reducedMotion ? 0 : Math.sin(elapsedSec * 0.22) * 0.065;
      const ambientPitch = reducedMotion ? 0 : Math.cos(elapsedSec * 0.17) * 0.032;

      currentEffYaw = cam.yaw + smoothHoverTilt.yaw + ambientYaw;
      currentEffPitch = Math.max(
        -0.92,
        Math.min(0.92, cam.pitch + smoothHoverTilt.pitch + ambientPitch)
      );

      // Living GPU parallax on dark cosmic backdrop linked to 3D orbit + pointer
      if (bgLayerRef.current && !reducedMotion && !lightMode) {
        const targetX =
          (0.5 - mouseNorm.x) * 20 - Math.sin(currentEffYaw) * 24 + Math.sin(elapsedSec * 0.14) * 4;
        const targetY =
          (mouseNorm.y - 0.5) * 14 +
          Math.sin(currentEffPitch) * 18 +
          Math.cos(elapsedSec * 0.11) * 3;
        smoothPar.x += (targetX - smoothPar.x) * 0.06;
        smoothPar.y += (targetY - smoothPar.y) * 0.06;
        bgLayerRef.current.style.transform = `translate3d(${smoothPar.x.toFixed(2)}px, ${smoothPar.y.toFixed(2)}px, 0) scale(1.09)`;
      }

      if (draggingNode || kineticEnergy > 0.015) {
        tickElasticPhysics3D();
      }

      ctx.clearRect(0, 0, width, height);

      // 1. 3D Deep-Space Starfield (or Porcelain architectural dots) rotating with camera
      if (lightMode) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.055)';
        for (let gx = 24; gx < width; gx += 30) {
          for (let gy = 24; gy < height; gy += 30) {
            ctx.fillRect(gx, gy, 1, 1);
          }
        }
      } else {
        const starYaw = currentEffYaw * 0.65 + (reducedMotion ? 0 : elapsedSec * 0.012);
        const projectStar = createGraphProjector(width, height, starYaw, currentEffPitch * 0.65, 1);
        for (let i = 0; i < stars3D.length; i++) {
          const s = stars3D[i];
          const sp = projectStar(s.x, s.y, s.z);
          if (sp.sx < -20 || sp.sx > width + 20 || sp.sy < -20 || sp.sy > height + 20) continue;

          const depthFade = Math.max(0.25, Math.min(1, (sp.persp - 0.52) / 0.72));
          const breathWave = reducedMotion
            ? 0
            : (0.5 + 0.5 * Math.sin(elapsedSec * (0.26 + (i % 7) * 0.05) + s.twinklePhase * 1.8)) **
              6;
          const twinkle = reducedMotion
            ? 0.8
            : 0.36 +
              0.36 * (0.5 + 0.5 * Math.sin(elapsedSec * s.twinkleSpeed * 0.7 + s.twinklePhase)) +
              breathWave * 0.55;
          const a = Math.min(0.95, s.alpha * twinkle * depthFade);
          const radius = s.r * sp.persp * (1 + breathWave * 0.32);

          if (s.breather && breathWave > 0.18) {
            const haloR = radius * (3.6 + breathWave * 2.5);
            const halo = ctx.createRadialGradient(sp.sx, sp.sy, 0.2, sp.sx, sp.sy, haloR);
            halo.addColorStop(0, `rgba(${s.rgb}, ${a * 0.34 * breathWave})`);
            halo.addColorStop(1, `rgba(${s.rgb}, 0)`);
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(sp.sx, sp.sy, haloR, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.fillStyle = `rgba(${s.rgb}, ${a * 0.9})`;
          ctx.beginPath();
          ctx.arc(sp.sx, sp.sy, radius, 0, Math.PI * 2);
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

      // 2. Armillary reference planes
      const project3D = createGraphProjector(
        width,
        height,
        currentEffYaw,
        currentEffPitch,
        cam.scale
      );
      const armillaryR = Math.min(width * 0.39, height * 0.64);
      const gridColor = lightMode ? 'rgba(32, 60, 116, 0.2)' : 'rgba(195, 220, 255, 0.16)';
      const gridColorSub = lightMode ? 'rgba(32, 60, 116, 0.11)' : 'rgba(195, 220, 255, 0.09)';
      // Horizontal equatorial plane (XZ)
      draw3DRing(0, 0, 0, armillaryR, Math.PI / 2, 0, 0, 144, project3D, gridColor, 0.75, [], 72);
      // Inner equatorial ring
      draw3DRing(
        0,
        0,
        0,
        armillaryR * 0.62,
        Math.PI / 2,
        0,
        0,
        56,
        project3D,
        gridColorSub,
        0.65,
        [3, 5]
      );
      // Gently inclined ecliptic plane
      draw3DRing(
        0,
        0,
        0,
        armillaryR * 0.92,
        Math.PI / 2 - 0.34,
        0.18,
        0,
        64,
        project3D,
        gridColorSub,
        0.65
      );

      // 3. Project all nodes into 3D perspective screen space
      const worldCoords = new Array<{ ox: number; oy: number; oz: number }>(nodes.length);
      const projected = new Array<ProjectedPoint>(nodes.length);
      for (let i = 0; i < nodes.length; i++) {
        const w = getWorldPos3D(nodes[i], elapsedSec);
        worldCoords[i] = w;
        projected[i] = project3D(w.ox, w.oy, w.oz);
      }
      lastProjected = projected;

      const focusId = draggingNode?.id ?? hovered?.id ?? curLockedId;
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

      const labels: CanvasLabel[] = [];
      const queueLabel = (label: Omit<CanvasLabel, 'width' | 'height'>, height: number) => {
        ctx.font = label.font;
        const padding = label.kind === 'note' ? 14 : 6;
        labels.push({
          ...label,
          width: Math.ceil(ctx.measureText(label.text).width) + padding,
          height,
        });
      };

      // 4. 3D Semantic Category Constellation Discs & Eyebrows
      for (let cIdx = 0; cIdx < layout.clusters.length; cIdx++) {
        const cl = layout.clusters[cIdx];
        const rgb = lightMode ? cl.palette.lightRgb : cl.palette.darkRgb;
        const clusterActive = curCategory === '全部' || curCategory === cl.category;
        const clusterDim = focusId ? 0.52 : clusterActive ? 1 : 0.24;
        const breath = reducedMotion ? 1 : 1 + Math.sin(elapsedSec * 0.55 + cIdx * 1.4) * 0.025;

        const clOx = cl.x - width / 2;
        const clOy = cl.y - height / 2;
        const clOz = cl.z;
        const clProj = project3D(clOx, clOy, clOz);
        const depthFade = Math.max(0.42, Math.min(1, (clProj.persp - 0.65) / 0.55));
        const haloR = cl.radius * clProj.persp * cam.scale * breath;

        const grad = ctx.createRadialGradient(clProj.sx, clProj.sy, 6, clProj.sx, clProj.sy, haloR);
        grad.addColorStop(0, `rgba(${rgb}, ${(lightMode ? 0.08 : 0.13) * clusterDim * depthFade})`);
        grad.addColorStop(
          0.7,
          `rgba(${rgb}, ${(lightMode ? 0.025 : 0.038) * clusterDim * depthFade})`
        );
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(clProj.sx, clProj.sy, haloR, 0, Math.PI * 2);
        ctx.fill();

        // 3D inclined orbital disc for each category cluster
        const rot = reducedMotion ? 0 : elapsedSec * (cIdx % 2 === 0 ? 0.035 : -0.03);
        const discTiltX = 0.58 + (cIdx % 3) * 0.18;
        const discTiltZ = (cIdx % 2 === 0 ? 1 : -1) * 0.16;
        draw3DRing(
          clOx,
          clOy,
          clOz,
          cl.radius * 0.86 * breath,
          discTiltX,
          discTiltZ,
          rot,
          96,
          project3D,
          `rgba(${rgb}, ${(lightMode ? 0.24 : 0.22) * clusterDim * depthFade})`,
          0.7,
          [],
          24
        );

        // Keep the heading above the highest projected member, including during tilt.
        let top = clProj.sy;
        for (const n of nodes) {
          if (n.category === cl.category) top = Math.min(top, projected[n.idx].sy);
        }
        queueLabel(
          {
            x: clProj.sx,
            y: Math.max(16, top - (cl.count === 1 ? 56 : 44)),
            z: clProj.z,
            radius: 0,
            text: `${cl.category} (${cl.count})`,
            kind: 'heading',
            font: '600 11px ui-monospace, "SF Mono", "PingFang SC", sans-serif',
            rgb,
            dimmed: !clusterActive || !!focusId,
            alpha: clusterDim * (0.68 + depthFade * 0.28),
          },
          17
        );
      }

      // 5. Delicate magnetic cursor filaments to nearby stars
      if (pointerPos && !draggingNode && !isOrbiting) {
        for (let i = 0; i < nodes.length; i++) {
          const proj = projected[i];
          const d = Math.hypot(proj.sx - pointerPos.x, proj.sy - pointerPos.y);
          if (d < 145) {
            const strength = (1 - d / 145) * (lightMode ? 0.2 : 0.24);
            const rgb = lightMode ? nodes[i].palette.lightRgb : nodes[i].palette.darkRgb;
            ctx.beginPath();
            ctx.moveTo(pointerPos.x, pointerPos.y);
            ctx.lineTo(proj.sx, proj.sy);
            ctx.strokeStyle = `rgba(${rgb}, ${strength.toFixed(3)})`;
            ctx.lineWidth = 0.75;
            ctx.stroke();
          }
        }
      }

      // 6. 3D Curved Constellation Filaments + Depth-Scaled Traveling Starlight Pulses
      const edgeOpacity = (persp: number) => {
        const t = Math.min(1, Math.max(0, (persp - 0.58) / 0.76));
        return 0.36 + 0.64 * t * t * (3 - 2 * t);
      };
      const edgeControls = new Array<{
        x0: number;
        y0: number;
        cxp: number;
        cyp: number;
        x1: number;
        y1: number;
        avgPersp: number;
        active: boolean;
        rgb: string;
        kind: 'tag' | 'related';
      }>(layout.edges.length);

      for (let i = 0; i < layout.edges.length; i++) {
        const e = layout.edges[i];
        const sNode = nodes[e.sourceIdx];
        const tNode = nodes[e.targetIdx];
        const sw = worldCoords[e.sourceIdx];
        const tw = worldCoords[e.targetIdx];
        const sp = projected[e.sourceIdx];
        const tp = projected[e.targetIdx];

        const active = focusId
          ? e.sourceId === focusId || e.targetId === focusId
          : !hasExternalFilter || (matchesFilter(sNode) && matchesFilter(tNode));

        // 3D curved midpoint bows gently in XY and Z before perspective projection
        const dx = tw.ox - sw.ox;
        const dy = tw.oy - sw.oy;
        const len = Math.hypot(dx, dy) || 1;
        const breathe = reducedMotion ? 1 : 1 + Math.sin(elapsedSec * 0.65 + i * 0.9) * 0.14;
        const midOx = (sw.ox + tw.ox) / 2 + (-dy / len) * e.curveAmp * e.curveSign * breathe;
        const midOy = (sw.oy + tw.oy) / 2 + (dx / len) * e.curveAmp * e.curveSign * breathe;
        const midOz = (sw.oz + tw.oz) / 2 + e.curveSign * (e.sameCluster ? 14 : 24) * breathe;
        const mp = project3D(midOx, midOy, midOz);

        const avgPersp = (sp.persp + tp.persp) * 0.5;
        const depthFade = edgeOpacity(avgPersp);
        const rgb = lightMode ? sNode.palette.lightRgb : sNode.palette.darkRgb;

        edgeControls[i] = {
          x0: sp.sx,
          y0: sp.sy,
          cxp: mp.sx,
          cyp: mp.sy,
          x1: tp.sx,
          y1: tp.sy,
          avgPersp,
          active,
          rgb,
          kind: e.kind,
        };

        ctx.beginPath();
        ctx.moveTo(sp.sx, sp.sy);
        ctx.quadraticCurveTo(mp.sx, mp.sy, tp.sx, tp.sy);

        if (e.kind === 'tag') {
          ctx.setLineDash([2, 3]);
          ctx.strokeStyle = lightMode
            ? active
              ? `rgba(71, 85, 105, ${(0.34 * depthFade).toFixed(3)})`
              : 'rgba(15, 23, 42, 0.04)'
            : active
              ? `rgba(180, 198, 224, ${(0.3 * depthFade).toFixed(3)})`
              : 'rgba(255, 255, 255, 0.03)';
          ctx.lineWidth = (focusId && active ? 1.05 : 0.78) * avgPersp;
        } else {
          ctx.setLineDash(e.sameCluster ? [] : [4.5, 5.5]);
          const strength = !active ? 0.06 : focusId ? 0.94 : e.sameCluster ? 0.57 : 0.29;
          const targetRgb = lightMode ? tNode.palette.lightRgb : tNode.palette.darkRgb;
          const filament = ctx.createLinearGradient(sp.sx, sp.sy, tp.sx, tp.sy);
          filament.addColorStop(0, `rgba(${rgb}, ${strength * edgeOpacity(sp.persp)})`);
          filament.addColorStop(1, `rgba(${targetRgb}, ${strength * edgeOpacity(tp.persp)})`);
          ctx.strokeStyle = filament;
          ctx.lineWidth =
            (focusId && active ? 1.45 : e.sameCluster ? 1.05 : 0.85) * Math.sqrt(avgPersp);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Depth-scaled traveling starlight packets along clean 3D constellation arcs
      if (!reducedMotion) {
        for (const p of pulses) {
          const ec = edgeControls[p.edgeIdx];
          if (!ec) continue;
          const speedBoost = focusId && ec.active ? 2.0 : 1;
          p.t += p.speed * speedBoost * dt * p.dir;
          if (p.t > 1) p.t -= 1;
          if (p.t < 0) p.t += 1;

          if (!ec.active && (focusId || hasExternalFilter)) continue;
          if (!focusId && ec.kind === 'tag') continue;

          const mt = 1 - p.t;
          const px = mt * mt * ec.x0 + 2 * mt * p.t * ec.cxp + p.t * p.t * ec.x1;
          const py = mt * mt * ec.y0 + 2 * mt * p.t * ec.cyp + p.t * p.t * ec.y1;
          const edgeFade = Math.sin(p.t * Math.PI);
          const depthFade = edgeOpacity(ec.avgPersp);
          const alpha = (focusId ? 0.94 : lightMode ? 0.58 : 0.62) * edgeFade * depthFade;

          // A short interval of the same quadratic, trailing the pulse in either direction.
          const dx = mt * (ec.cxp - ec.x0) + p.t * (ec.x1 - ec.cxp);
          const dy = mt * (ec.cyp - ec.y0) + p.t * (ec.y1 - ec.cyp);
          const tail = p.dir * Math.min(p.dir > 0 ? p.t : mt, 0.16, 10 / (Math.hypot(dx, dy) || 1));
          const tx = px - 2 * tail * dx + tail * tail * (ec.x0 - 2 * ec.cxp + ec.x1);
          const ty = py - 2 * tail * dy + tail * tail * (ec.y0 - 2 * ec.cyp + ec.y1);
          const trail = ctx.createLinearGradient(tx, ty, px, py);
          trail.addColorStop(0, `rgba(${ec.rgb}, 0)`);
          trail.addColorStop(1, `rgba(${ec.rgb}, ${alpha})`);
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.quadraticCurveTo(px - tail * dx, py - tail * dy, px, py);
          ctx.strokeStyle = trail;
          ctx.lineWidth = (focusId ? 1.6 : 1.15) * Math.sqrt(ec.avgPersp);
          ctx.stroke();

          const glowR = (focusId ? 6.5 : 5) * ec.avgPersp;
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
          ctx.arc(px, py, (focusId ? 1.85 : 1.45) * ec.avgPersp, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 7. Expanding sonar ripple waves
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

      // Paint stars far-to-near. Label priority runs in the opposite direction.
      const sortedIndices = nodes.map((_, i) => i).sort((a, b) => projected[b].z - projected[a].z);
      for (const idx of sortedIndices) {
        const n = nodes[idx];
        const p = projected[idx];
        const focused = isNodeFocused(n);
        const isCurrent = n.id === focusId;
        const rgb = lightMode ? n.palette.lightRgb : n.palette.darkRgb;
        const depth = Math.min(1, Math.max(0, (p.persp - 0.64) / 0.54));
        const scale = Math.max(0.68, Math.min(1.75, Math.sqrt(p.persp * cam.scale)));
        const isTag = n.type === 'tag';
        const size = isTag
          ? n.radius * scale * (isCurrent ? 1.4 : 1)
          : (n.radius + 4.5) * scale * (isCurrent ? 1.28 : 1);

        ctx.save();
        ctx.translate(p.sx, p.sy);
        ctx.globalAlpha = isCurrent ? 1 : (focused ? 1 : 0.2) * (0.68 + depth * 0.32);
        if (isTag) {
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = `rgba(${rgb}, 0.88)`;
          ctx.fillRect(-size, -size, size * 2, size * 2);
        } else {
          const breath = reducedMotion ? 0 : Math.sin(elapsedSec * 1.55 + n.phaseX);
          drawBeacon(ctx, rgb, lightMode, isCurrent, size, breath);
        }
        ctx.restore();

        const fontSize = isTag ? 10.5 : 10.5 + Math.round(depth * 4) * 0.5;
        queueLabel(
          {
            kind: n.type,
            text: n.shortLabel,
            font: isTag
              ? '500 10.5px ui-monospace, "SF Mono", Menlo, monospace'
              : `${isCurrent ? '600' : '500'} ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`,
            x: p.sx,
            y: p.sy,
            z: p.z,
            radius: isTag ? size * 1.42 : size * 1.2,
            focused: isCurrent,
            dimmed: !focused,
            rgb,
            alpha: isCurrent ? 1 : (focused ? 1 : 0.18) * (0.66 + depth * 0.34),
          },
          isTag ? 16 : Math.ceil(fontSize + 8)
        );
      }
      drawLabels(ctx, labels, width, height, lightMode, previewRef.current);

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
      motionPreference.removeEventListener('change', onMotionChange);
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
                <span className="hidden sm:inline">{showSharedTags ? '隐藏' : '展开'}</span>
                {showSharedTags ? '共享标签' : `共享标签 (${summaryStats.sharedTagCount})`}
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
            aria-label="复位三维视角"
            title="复位三维视角"
            className="inline-flex items-center gap-1 border border-line px-2 py-1 text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">复位</span>
          </button>
        </div>
      </div>

      {/* Interactive 3D Constellation Stage */}
      <div className="relative h-[440px] w-full overflow-hidden bg-bg sm:h-[520px]">
        {/* Living deep-space astrophotography backdrop for dark themes */}
        {!isLight && !voidWormhole && (
          <div
            ref={bgLayerRef}
            aria-hidden="true"
            style={
              wormhole
                ? {
                    backgroundImage: `url(${wormholeSky})`,
                    opacity: reading ? 0.36 + brightness * 0.2 : 0.42 + brightness * 0.34,
                    transform: 'translate3d(0, 0, 0) scale(1.09)',
                  }
                : {
                    backgroundImage: `url(${milkyWaySky})`,
                    opacity: 0.54,
                    transform: 'translate3d(0, 0, 0) scale(1.09)',
                  }
            }
            className="pointer-events-none absolute inset-0 bg-cover bg-center will-change-transform"
          />
        )}

        {/* Balanced observatory radial vignette */}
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
          aria-label="三维主题星团知识图谱画布"
          className="relative z-10 block h-full w-full touch-none"
        />

        {/* Bottom-left live status hint */}
        <div className="pointer-events-none absolute bottom-3 left-3.5 z-20 max-w-[65%] truncate font-mono text-xs text-ink-muted">
          {hoveredText ||
            (lockedNode
              ? `已锁定 · ${lockedNode.label}`
              : '拖拽空白环绕三维星海 · 拖拽星点牵引联动 · 单击看摘要 · 双击直达全文')}
        </div>

        {/* Bottom-right floating preview card on node click */}
        {lockedNode && (
          <div
            ref={previewRef}
            className="absolute bottom-3 right-3 z-20 w-[290px] max-w-[calc(100%-24px)] border border-line bg-surface/92 p-3.5 text-xs shadow-lg backdrop-blur-md"
          >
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
