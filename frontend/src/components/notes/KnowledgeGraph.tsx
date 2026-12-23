import { useEffect, useMemo, useRef, useState } from 'react';
import type { KnowledgeGraph as GraphData } from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { pseudo, type Scene } from '../three/wormholeScene';
import milkyWaySky from '../../assets/milky-way-sky.jpg';

// Keep the throat above the frame. Only the outer plasma and dust cross the sky.
// A fixed, cover-cropped texture avoids regenerating the field on resize or drag.
const sky: Scene = {
  width: 1152, height: 520, ratio: 1.6,
  cx: 910, cy: -416, unit: 650,
  mobile: true,
};

function WormholeSky() {
  const fieldRef = useRef<HTMLCanvasElement>(null);
  const starsRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const field = fieldRef.current!;
    const backdrop = field.getContext('2d', { alpha: false });
    const stars = starsRef.current!.getContext('2d');
    if (!backdrop || !stars) return;

    const random = pseudo(7821);
    stars.setTransform(2, 0, 0, 2, 0, 0);
    stars.clearRect(0, 0, sky.width, sky.height);
    for (let i = 0; i < 3600; i++) {
      const size = 0.28 + random() ** 4 * 0.95;
      stars.globalAlpha = 0.2 + random() * 0.66;
      stars.fillStyle = random() < 0.1 ? '#ffdb9d' : '#c9e6ff';
      stars.fillRect(random() * sky.width, random() * sky.height, size, size);
    }

    const worker = new Worker(new URL('../three/wormholeField.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<ImageData>) => {
      field.width = data.width;
      field.height = data.height;
      backdrop.putImageData(data, 0, 0);
    };
    worker.postMessage(sky);
    return () => worker.terminate();
  }, []);

  return (
    <>
      <canvas ref={fieldRef} className="absolute inset-0 h-full w-full object-cover opacity-65" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_closest-side,#030611a6,transparent)]" />
      <canvas
        ref={starsRef}
        width={sky.width * 2}
        height={sky.height * 2}
        className="absolute inset-0 h-full w-full object-cover"
      />
    </>
  );
}

interface SimNode {
  id: string;
  label: string;
  type: 'note' | 'tag';
  slug?: string;
  category?: string;
  radius: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phaseX: number;
  phaseY: number;
  freqX: number;
  freqY: number;
  orbitAngle: number;
  orbitSpeed: number;
}

interface Pulse {
  edgeIdx: number;
  t: number;
  speed: number;
  dir: 1 | -1;
}

interface DustMote {
  x: number; // 0..1 normalized
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  depth: number;
  twinkleSpeed: number;
  twinklePhase: number;
  flare: boolean;
  rgb: string;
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
}

interface Props {
  graph: GraphData;
  onSelectNote: (slug: string) => void;
  onSelectTag?: (tag: string) => void;
}

export function KnowledgeGraph({ graph, onSelectNote, onSelectTag }: Props) {
  const { themeId, wormholeMode, wormholeBrightness } = useTheme();
  const wormhole = themeId === 'wormhole';
  const reading = wormhole && wormholeMode === 'reading';
  const brightness = wormholeBrightness / 100;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bgLayerRef = useRef<HTMLDivElement>(null);
  const [hoveredLabel, setHoveredLabel] = useState<string>('');
  const mouseNormRef = useRef({ x: 0.5, y: 0.5 });

  const onSelectNoteRef = useRef(onSelectNote);
  const onSelectTagRef = useRef(onSelectTag);
  onSelectNoteRef.current = onSelectNote;
  onSelectTagRef.current = onSelectTag;

  const graphSignature = useMemo(() => {
    const nSig = graph.nodes.map((n) => `${n.id}:${n.label}:${n.weight}`).join('|');
    const eSig = graph.edges.map((e) => `${e.source}->${e.target}:${e.kind}`).join('|');
    return `${nSig}##${eSig}`;
  }, [graph]);

  const graphRef = useRef(graph);
  graphRef.current = graph;

  useEffect(() => {
    const currentGraph = graphRef.current;
    const canvas = canvasRef.current;
    if (!canvas || currentGraph.nodes.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = canvas.clientWidth || 960;
    let height = canvas.clientHeight || 480;

    const resize = () => {
      width = canvas.clientWidth || 960;
      height = canvas.clientHeight || 480;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const cx = width / 2;
    const cy = height / 2;
    const spreadX = Math.min(width * 0.34, 340);
    const spreadY = Math.min(height * 0.31, 165);

    const noteNodesRaw = currentGraph.nodes.filter((n) => n.type === 'note');
    const tagNodesRaw = currentGraph.nodes.filter((n) => n.type === 'tag');

    // Place notes generously across the wide canvas ellipse first, then tags around outer orbit
    const simNodes: SimNode[] = [];
    noteNodesRaw.forEach((n, idx) => {
      const angle = (idx / Math.max(noteNodesRaw.length, 1)) * Math.PI * 2 - Math.PI / 4;
      simNodes.push({
        id: n.id,
        label: n.label,
        type: 'note',
        slug: n.slug,
        category: n.category,
        radius: 8 + Math.min(n.weight, 5) * 0.75,
        x: cx + Math.cos(angle) * spreadX * 0.62,
        y: cy + Math.sin(angle) * spreadY * 0.68,
        vx: 0,
        vy: 0,
        phaseX: idx * 1.7 + 0.3,
        phaseY: idx * 2.3 + 1.1,
        freqX: 0.52 + (idx % 4) * 0.08,
        freqY: 0.44 + (idx % 3) * 0.09,
        orbitAngle: idx * 1.1,
        orbitSpeed: (idx % 2 === 0 ? 1 : -1) * (0.28 + (idx % 3) * 0.08),
      });
    });

    tagNodesRaw.forEach((n, idx) => {
      const angle = (idx / Math.max(tagNodesRaw.length, 1)) * Math.PI * 2 + 0.2;
      simNodes.push({
        id: n.id,
        label: n.label,
        type: 'tag',
        radius: 3.6 + Math.min(n.weight, 3) * 0.45,
        x: cx + Math.cos(angle) * spreadX * 1.05,
        y: cy + Math.sin(angle) * spreadY * 1.05,
        vx: 0,
        vy: 0,
        phaseX: idx * 1.29 + 2.1,
        phaseY: idx * 1.93 + 0.4,
        freqX: 0.62 + (idx % 5) * 0.07,
        freqY: 0.55 + (idx % 4) * 0.08,
        orbitAngle: 0,
        orbitSpeed: 0,
      });
    });

    const nodeMap = new Map<string, SimNode>();
    simNodes.forEach((n) => nodeMap.set(n.id, n));

    const adjacency = new Map<string, Set<string>>();
    const simEdges = currentGraph.edges
      .map((e, i) => {
        const s = nodeMap.get(e.source);
        const t = nodeMap.get(e.target);
        if (!s || !t) return null;
        if (!adjacency.has(s.id)) adjacency.set(s.id, new Set());
        if (!adjacency.has(t.id)) adjacency.set(t.id, new Set());
        adjacency.get(s.id)!.add(t.id);
        adjacency.get(t.id)!.add(s.id);
        return {
          source: s,
          target: t,
          kind: e.kind,
          curveSign: i % 2 === 0 ? 1 : -1,
          curveAmp: e.kind === 'related' ? 22 : 12,
        };
      })
      .filter(
        (
          x
        ): x is {
          source: SimNode;
          target: SimNode;
          kind: 'tag' | 'related';
          curveSign: number;
          curveAmp: number;
        } => Boolean(x)
      );

    // Living traveling signal pulses along every edge
    const pulses: Pulse[] = simEdges.map((e, idx) => ({
      edgeIdx: idx,
      t: (idx * 0.37) % 1,
      speed: e.kind === 'related' ? 0.24 + (idx % 3) * 0.05 : 0.16 + (idx % 4) * 0.04,
      dir: idx % 2 === 0 ? 1 : -1,
    }));

    // Realistic astronomical spectral star colors (blue-white, diamond white, pale gold, soft sapphire)
    const starSpectrum = [
      '207, 228, 255',
      '248, 250, 255',
      '255, 232, 188',
      '168, 202, 255',
      '235, 242, 255',
    ];

    // Multi-layered deep observatory starfield (far micro-stars + mid stars + rare 4-point flare stars)
    const dust: DustMote[] = Array.from({ length: 190 }, (_, i) => {
      const layer = i < 125 ? 0 : i < 176 ? 1 : 2;
      const hash1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
      const hash2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
      const rx = hash1 - Math.floor(hash1);
      const ry = hash2 - Math.floor(hash2);
      return {
        x: rx,
        y: ry,
        vx: (layer === 0 ? 0.0005 : layer === 1 ? 0.0014 : 0.0022) * (i % 2 === 0 ? 1 : -0.6) / 60,
        vy: (layer === 0 ? 0.0003 : 0.0009) * (i % 3 === 0 ? -1 : 1) / 60,
        r: layer === 0 ? 0.55 + (i % 3) * 0.16 : layer === 1 ? 0.95 + (i % 3) * 0.22 : 1.5 + (i % 2) * 0.4,
        alpha: layer === 0 ? 0.24 + (i % 5) * 0.07 : layer === 1 ? 0.46 + (i % 4) * 0.1 : 0.8 + (i % 3) * 0.06,
        depth: layer === 0 ? 0.18 : layer === 1 ? 0.52 : 0.95,
        twinkleSpeed: 0.75 + (i % 9) * 0.28,
        twinklePhase: i * 1.91,
        flare: layer === 2,
        rgb: starSpectrum[i % starSpectrum.length],
      };
    });

    let meteor: Meteor | null = null;
    let nextMeteorAt = 4.5;

    const ripples: Ripple[] = [];

    let hovered: SimNode | null = null;
    let dragging: SimNode | null = null;
    let dragMoved = false;
    let pointerDownPos = { x: 0, y: 0 };
    let pointerPos: { x: number; y: number } | null = null;
    let lastPointerPos: { x: number; y: number } | null = null;
    let kineticEnergy = 0;

    const tickPhysics = (damping: number) => {
      const aspectRatio = width / Math.max(height, 1);

      for (let i = 0; i < simNodes.length; i++) {
        const a = simNodes[i];
        for (let j = i + 1; j < simNodes.length; j++) {
          const b = simNodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 25;
          const dist = Math.sqrt(distSq);
          // Strong repulsion between note hubs so titles never collide
          const baseForce =
            a.type === 'note' && b.type === 'note'
              ? 14000
              : a.type === 'note' || b.type === 'note'
                ? 5200
                : 3200;
          const repulse = Math.min(baseForce / distSq, 10);
          const fx = (dx / dist) * repulse;
          const fy = (dy / dist) * repulse;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }

      for (const e of simEdges) {
        const dx = e.target.x - e.source.x;
        const dy = e.target.y - e.source.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const ideal = e.kind === 'related' ? Math.min(width * 0.26, 250) : 122;
        const spring = (dist - ideal) * 0.022;
        const fx = (dx / dist) * spring;
        const fy = (dy / dist) * spring;
        e.source.vx += fx;
        e.source.vy += fy;
        e.target.vx -= fx;
        e.target.vy -= fy;
      }

      let energy = 0;
      for (const n of simNodes) {
        if (n === dragging) continue;
        // Elliptical center gravity matching wide canvas aspect
        n.vx += ((width / 2 - n.x) / Math.max(aspectRatio * 0.85, 1)) * 0.0065;
        n.vy += (height / 2 - n.y) * 0.0085;
        n.vx *= damping;
        n.vy *= damping;

        const speed = Math.hypot(n.vx, n.vy);
        if (speed > 10) {
          n.vx = (n.vx / speed) * 10;
          n.vy = (n.vy / speed) * 10;
        }
        n.x = Math.max(76, Math.min(width - 76, n.x + n.vx));
        n.y = Math.max(52, Math.min(height - 54, n.y + n.vy));
        energy += n.vx * n.vx + n.vy * n.vy;
      }
      kineticEnergy = energy;
    };

    // Pre-settle to spacious balanced geometry (<1ms)
    for (let k = 0; k < 220; k++) {
      tickPhysics(0.78);
    }
    for (const n of simNodes) {
      n.vx = 0;
      n.vy = 0;
    }
    kineticEnergy = 0;

    const mountStart = performance.now();
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const getRenderPos = (n: SimNode, elapsedSec: number) => {
      const bloomT = reducedMotion ? 1 : Math.min(1, elapsedSec / 0.78);
      const easeOut = 1 - Math.pow(1 - bloomT, 3);
      const scale = 0.82 + 0.18 * easeOut;

      let rx = width / 2 + (n.x - width / 2) * scale;
      let ry = height / 2 + (n.y - height / 2) * scale;

      if (!reducedMotion && n !== dragging) {
        const amp = n.type === 'note' ? 4.5 : 5.8;
        rx += Math.sin(elapsedSec * n.freqX + n.phaseX) * amp;
        ry += Math.cos(elapsedSec * n.freqY + n.phaseY) * amp;
      }

      return { x: rx, y: ry };
    };

    const getCanvasPos = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const hitTest = (x: number, y: number, elapsedSec: number): SimNode | null => {
      for (let i = simNodes.length - 1; i >= 0; i--) {
        const n = simNodes[i];
        const pos = getRenderPos(n, elapsedSec);
        const dx = x - pos.x;
        const dy = y - pos.y;
        const hitR = n.radius + 14;
        if (dx * dx + dy * dy <= hitR * hitR) return n;
      }
      return null;
    };

    const spawnRipple = (x: number, y: number, maxR = 68) => {
      ripples.push({ x, y, r: 8, maxR, alpha: 0.55 });
    };

    const onPointerDown = (e: PointerEvent) => {
      const p = getCanvasPos(e);
      pointerDownPos = p;
      pointerPos = p;
      dragMoved = false;
      const elapsedSec = (performance.now() - mountStart) / 1000;
      const hit = hitTest(p.x, p.y, elapsedSec);
      if (hit) {
        dragging = hit;
        kineticEnergy = 6;
        const rpos = getRenderPos(hit, elapsedSec);
        spawnRipple(rpos.x, rpos.y, 76);
        canvas.setPointerCapture(e.pointerId);
      } else {
        spawnRipple(p.x, p.y, 54);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const p = getCanvasPos(e);
      const elapsedSec = (performance.now() - mountStart) / 1000;

      // Subtle wake impulse when swiping mouse across the constellation
      if (!dragging && lastPointerPos && !reducedMotion) {
        const swipeVx = (p.x - lastPointerPos.x) * 0.045;
        const swipeVy = (p.y - lastPointerPos.y) * 0.045;
        const swipeMag = Math.hypot(swipeVx, swipeVy);
        if (swipeMag > 0.15) {
          for (const n of simNodes) {
            const d = Math.hypot(n.x - p.x, n.y - p.y);
            if (d < 130) {
              const influence = (1 - d / 130) * 0.45;
              n.vx += swipeVx * influence;
              n.vy += swipeVy * influence;
              kineticEnergy = Math.max(kineticEnergy, 1.2);
            }
          }
        }
      }
      lastPointerPos = p;
      pointerPos = p;
      mouseNormRef.current.x = p.x / Math.max(width, 1);
      mouseNormRef.current.y = 1 - p.y / Math.max(height, 1);

      if (dragging) {
        if (Math.hypot(p.x - pointerDownPos.x, p.y - pointerDownPos.y) > 4) {
          dragMoved = true;
        }
        dragging.x = Math.max(40, Math.min(width - 40, p.x));
        dragging.y = Math.max(36, Math.min(height - 36, p.y));
        dragging.vx = 0;
        dragging.vy = 0;
        kineticEnergy = 6;
        canvas.style.cursor = 'grabbing';
        return;
      }

      const hit = hitTest(p.x, p.y, elapsedSec);
      if (hit !== hovered) {
        hovered = hit;
        if (hit) {
          const rpos = getRenderPos(hit, elapsedSec);
          spawnRipple(rpos.x, rpos.y, hit.type === 'note' ? 66 : 40);
        }
        setHoveredLabel(
          hit
            ? hit.type === 'note'
              ? `打开文章 → ${hit.label}`
              : `筛选标签 → ${hit.label}`
            : ''
        );
      }
      canvas.style.cursor = hit ? 'pointer' : 'crosshair';
    };

    const onPointerLeave = () => {
      pointerPos = null;
      lastPointerPos = null;
      mouseNormRef.current.x = 0.5;
      mouseNormRef.current.y = 0.5;
      if (hovered) {
        hovered = null;
        setHoveredLabel('');
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (dragging) {
        const clicked = dragging;
        dragging = null;
        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        if (!dragMoved) {
          if (clicked.type === 'note' && clicked.slug) {
            onSelectNoteRef.current(clicked.slug);
          } else if (clicked.type === 'tag' && onSelectTagRef.current) {
            onSelectTagRef.current(clicked.label.replace(/^#/, ''));
          }
        }
      }
    };

    const onResize = () => {
      resize();
      kineticEnergy = 2;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('pointerup', onPointerUp);
    window.addEventListener('resize', onResize);

    // Quadratic bezier point helper for flowing signal pulses
    const quadPoint = (
      x0: number,
      y0: number,
      cxp: number,
      cyp: number,
      x1: number,
      y1: number,
      t: number
    ) => {
      const mt = 1 - t;
      return {
        x: mt * mt * x0 + 2 * mt * t * cxp + t * t * x1,
        y: mt * mt * y0 + 2 * mt * t * cyp + t * t * y1,
      };
    };

    let lastFrameTime = performance.now();
    let rafId = 0;
    const smoothPar = { x: 0, y: 0 };

    const drawFrame = (now: number) => {
      const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
      lastFrameTime = now;
      const elapsedSec = (now - mountStart) / 1000;

      // Smooth GPU parallax on real Milky Way astrophotography layer
      if (bgLayerRef.current && !reducedMotion) {
        const targetX = (0.5 - mouseNormRef.current.x) * 22 + Math.sin(elapsedSec * 0.14) * 5;
        const targetY = (mouseNormRef.current.y - 0.5) * 16 + Math.cos(elapsedSec * 0.11) * 4;
        smoothPar.x += (targetX - smoothPar.x) * 0.06;
        smoothPar.y += (targetY - smoothPar.y) * 0.06;
        bgLayerRef.current.style.transform = `translate3d(${smoothPar.x.toFixed(2)}px, ${smoothPar.y.toFixed(2)}px, 0) scale(1.07)`;
      }

      if (dragging || kineticEnergy > 0.015) {
        tickPhysics(0.84);
      }

      // Clear transparent foreground layer so WebGL Milky Way astrophotography shines through
      ctx.clearRect(0, 0, width, height);

      // Faint celestial astrolabe coordinate rings
      ctx.strokeStyle = 'rgba(215, 232, 255, 0.055)';
      ctx.lineWidth = 1;
      for (const ratio of [0.22, 0.38, 0.54]) {
        ctx.beginPath();
        ctx.ellipse(
          width / 2,
          height / 2,
          width * ratio * 0.78,
          height * ratio * 0.85,
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }

      // Multi-depth drifting foreground stardust motes + optical flares for true 3D depth over the Milky Way
      const pxOffset = pointerPos ? (pointerPos.x / width - 0.5) * 32 : 0;
      const pyOffset = pointerPos ? (pointerPos.y / height - 0.5) * 22 : 0;
      for (let i = 95; i < dust.length; i++) {
        const m = dust[i];
        if (!reducedMotion) {
          m.x = (m.x + m.vx * 2.4 + 1) % 1;
          m.y = (m.y + m.vy * 2.4 + 1) % 1;
        }
        const mx = m.x * width - pxOffset * m.depth;
        const my = m.y * height - pyOffset * m.depth;
        const twinkle = reducedMotion
          ? 0.85
          : 0.35 + 0.65 * Math.sin(elapsedSec * m.twinkleSpeed + m.twinklePhase);
        const a = m.alpha * twinkle;

        ctx.fillStyle = `rgba(${m.rgb}, ${a * 0.85})`;
        ctx.beginPath();
        ctx.arc(mx, my, m.r, 0, Math.PI * 2);
        ctx.fill();

        if (m.flare && a > 0.36) {
          const halo = ctx.createRadialGradient(mx, my, 0.5, mx, my, 7);
          halo.addColorStop(0, `rgba(${m.rgb}, ${a * 0.45})`);
          halo.addColorStop(1, `rgba(${m.rgb}, 0)`);
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(mx, my, 7, 0, Math.PI * 2);
          ctx.fill();

          const arm = 4.5 + twinkle * 5.5;
          ctx.strokeStyle = `rgba(${m.rgb}, ${a * 0.52})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(mx - arm, my);
          ctx.lineTo(mx + arm, my);
          ctx.moveTo(mx, my - arm);
          ctx.lineTo(mx, my + arm);
          ctx.stroke();
        }
      }

      // 3b. Occasional shooting star with ice-blue starlight tail
      if (!reducedMotion) {
        if (!meteor && elapsedSec >= nextMeteorAt) {
          meteor = {
            x: width * (0.2 + Math.random() * 0.65),
            y: height * (0.05 + Math.random() * 0.26),
            vx: -340 - Math.random() * 140,
            vy: 140 + Math.random() * 75,
            life: 0,
            maxLife: 0.78,
            len: 85 + Math.random() * 50,
          };
          nextMeteorAt = elapsedSec + 6 + Math.random() * 4.5;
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
            mg.addColorStop(0, `rgba(255, 255, 255, ${0.95 * fade})`);
            mg.addColorStop(0.35, `rgba(186, 222, 255, ${0.55 * fade})`);
            mg.addColorStop(1, 'rgba(120, 170, 255, 0)');
            ctx.strokeStyle = mg;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(meteor.x, meteor.y);
            ctx.lineTo(tx, ty);
            ctx.stroke();
          }
        }
      }

      const rendered = new Map<string, { x: number; y: number }>();
      for (const n of simNodes) {
        rendered.set(n.id, getRenderPos(n, elapsedSec));
      }

      // 4. Delicate magnetic cursor filaments to nearest stars
      if (pointerPos && !dragging) {
        for (const n of simNodes) {
          const pos = rendered.get(n.id)!;
          const d = Math.hypot(pos.x - pointerPos.x, pos.y - pointerPos.y);
          if (d < 150) {
            const strength = (1 - d / 150) * 0.22;
            ctx.beginPath();
            ctx.moveTo(pointerPos.x, pointerPos.y);
            ctx.lineTo(pos.x, pos.y);
            ctx.strokeStyle = `rgba(243, 243, 239, ${strength})`;
            ctx.lineWidth = 0.7;
            ctx.stroke();
          }
        }
      }

      const activeNeighbors = hovered ? adjacency.get(hovered.id) : null;

      // 5. Organic curved Bezier filaments + traveling signal pulses
      const edgeControls: { x0: number; y0: number; cxp: number; cyp: number; x1: number; y1: number; focused: boolean }[] = [];

      for (const e of simEdges) {
        const ps = rendered.get(e.source.id)!;
        const pt = rendered.get(e.target.id)!;
        const focused =
          !hovered || e.source.id === hovered.id || e.target.id === hovered.id;

        const mx = (ps.x + pt.x) / 2;
        const my = (ps.y + pt.y) / 2;
        const dx = pt.x - ps.x;
        const dy = pt.y - ps.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * e.curveSign;
        const ny = (dx / len) * e.curveSign;
        const breathe = reducedMotion ? 1 : 1 + Math.sin(elapsedSec * 0.7 + e.curveAmp) * 0.2;
        const cxp = mx + nx * e.curveAmp * breathe;
        const cyp = my + ny * e.curveAmp * breathe;

        edgeControls.push({ x0: ps.x, y0: ps.y, cxp, cyp, x1: pt.x, y1: pt.y, focused });

        ctx.beginPath();
        ctx.moveTo(ps.x, ps.y);
        ctx.quadraticCurveTo(cxp, cyp, pt.x, pt.y);
        if (e.kind === 'related') {
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = focused
            ? 'rgba(243, 243, 239, 0.45)'
            : 'rgba(255, 255, 255, 0.05)';
          ctx.lineWidth = focused ? 1.15 : 0.7;
        } else {
          ctx.setLineDash([]);
          ctx.strokeStyle = focused
            ? 'rgba(243, 243, 239, 0.20)'
            : 'rgba(255, 255, 255, 0.04)';
          ctx.lineWidth = focused ? 0.95 : 0.6;
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw flowing light packets along edges
      if (!reducedMotion) {
        for (const p of pulses) {
          const ec = edgeControls[p.edgeIdx];
          if (!ec) continue;
          const speedBoost = hovered && ec.focused ? 2.1 : 1;
          p.t += p.speed * speedBoost * dt * p.dir;
          if (p.t > 1) p.t -= 1;
          if (p.t < 0) p.t += 1;

          if (!ec.focused && hovered) continue;
          const pt = quadPoint(ec.x0, ec.y0, ec.cxp, ec.cyp, ec.x1, ec.y1, p.t);
          const edgeFade = Math.sin(p.t * Math.PI); // softly fade in/out near terminals
          const alpha = (hovered ? 0.9 : 0.55) * edgeFade;

          const glow = ctx.createRadialGradient(pt.x, pt.y, 0.5, pt.x, pt.y, 6);
          glow.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
          glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, alpha * 1.4)})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 6. Expanding sonar ripple waves
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += (rp.maxR - rp.r) * Math.min(1, dt * 4.2) + dt * 16;
        rp.alpha -= dt * 0.85;
        if (rp.alpha <= 0.01) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(243, 243, 239, ${rp.alpha})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // 7. Render layered star nodes (tags first, note hubs on top)
      const orderedNodes = [...simNodes].sort((a, b) =>
        a.type === b.type ? 0 : a.type === 'tag' ? -1 : 1
      );

      for (const n of orderedNodes) {
        const pos = rendered.get(n.id)!;
        const focused =
          !hovered ||
          n.id === hovered.id ||
          (activeNeighbors ? activeNeighbors.has(n.id) : false);
        const alpha = focused ? 1 : 0.16;

        if (n.type === 'note') {
          const heartbeat = reducedMotion ? 0 : Math.sin(elapsedSec * 1.6 + n.phaseX) * 1.6;

          // Subtle starlight blue-silver atmospheric corona
          const auraR = n.radius * 4.0 + heartbeat;
          const aura = ctx.createRadialGradient(pos.x, pos.y, 1, pos.x, pos.y, auraR);
          aura.addColorStop(
            0,
            n === hovered
              ? 'rgba(218, 236, 255, 0.45)'
              : `rgba(186, 214, 255, ${0.24 * alpha})`
          );
          aura.addColorStop(1, 'rgba(130, 175, 255, 0)');
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, auraR, 0, Math.PI * 2);
          ctx.fill();

          // Rotating dashed orbital ring
          if (!reducedMotion) {
            n.orbitAngle += n.orbitSpeed * dt;
          }
          ctx.save();
          ctx.translate(pos.x, pos.y);
          ctx.rotate(n.orbitAngle);
          ctx.beginPath();
          ctx.setLineDash([3, 4]);
          ctx.arc(0, 0, n.radius + 7 + (n === hovered ? 3 : heartbeat * 0.4), 0, Math.PI * 2);
          ctx.strokeStyle =
            n === hovered
              ? 'rgba(255, 255, 255, 0.72)'
              : `rgba(243, 243, 239, ${0.26 * alpha})`;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();

          // Crisp ivory core + bright pinpoint
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, n.radius, 0, Math.PI * 2);
          ctx.fillStyle = n === hovered ? '#FFFFFF' : `rgba(243, 243, 239, ${0.95 * alpha})`;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(pos.x, pos.y, n.radius * 0.36, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(12, 12, 12, ${0.55 * alpha})`;
          ctx.fill();
        } else {
          // Diamond-rotated tag star
          const s = n === hovered ? n.radius * 1.45 : n.radius * 1.15;
          ctx.save();
          ctx.translate(pos.x, pos.y);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle =
            n === hovered
              ? '#FFFFFF'
              : focused && hovered
                ? 'rgba(243, 243, 239, 0.85)'
                : `rgba(138, 138, 133, ${0.82 * alpha})`;
          ctx.fillRect(-s, -s, s * 2, s * 2);
          ctx.restore();
        }

        // Crisp labels with subtle matte pill backdrop
        const shortLabel = n.label.length > 18 ? `${n.label.slice(0, 17)}…` : n.label;
        ctx.font =
          n.type === 'note'
            ? '500 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
            : '400 10.5px ui-monospace, "SF Mono", Menlo, monospace';
        ctx.textAlign = 'center';

        const labelY = pos.y + n.radius + (n.type === 'note' ? 22 : 16);
        if (n.type === 'note' && focused) {
          const tw = ctx.measureText(shortLabel).width;
          ctx.fillStyle = 'rgba(8, 8, 8, 0.82)';
          ctx.fillRect(pos.x - tw / 2 - 6, labelY - 11, tw + 12, 16);
          ctx.strokeStyle =
            n === hovered ? 'rgba(243, 243, 239, 0.45)' : 'rgba(255, 255, 255, 0.08)';
          ctx.lineWidth = 0.8;
          ctx.strokeRect(pos.x - tw / 2 - 6, labelY - 11, tw + 12, 16);
        }

        ctx.fillStyle =
          n.type === 'note'
            ? `rgba(243, 243, 239, ${0.95 * alpha})`
            : `rgba(154, 154, 148, ${0.88 * alpha})`;
        ctx.fillText(shortLabel, pos.x, labelY);
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
    };
  }, [graphSignature]);

  return (
    <div className="border border-[#232323] bg-[#040814]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232323] px-4 py-2.5 font-mono text-xs text-[#777772]">
        <div className="flex items-center gap-5">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#F3F3EF]" />
            笔记节点
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rotate-45 bg-[#8A8A85]" />
            标签节点
          </span>
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <span className="h-0 w-4 border-t border-dashed border-[#8A8A85]" />
            关联连线
          </span>
        </div>
        <div className="text-[#F3F3EF]">
          {hoveredLabel || '滑动 · 拖拽 · 点击节点探索'}
        </div>
      </div>
      <div className={`relative h-[440px] w-full overflow-hidden sm:h-[520px] ${wormhole ? 'bg-[#030611]' : 'bg-[#040814]'}`}>
        {/* Wormhole nebula sky under wormhole skin, Milky Way photo under other skins */}
        <div
          ref={bgLayerRef}
          aria-hidden="true"
          style={
            wormhole
              ? {
                  opacity: reading ? 0.35 + brightness * 0.25 : 0.35 + brightness * 0.65,
                  transform: 'translate3d(0, 0, 0) scale(1.07)',
                }
              : {
                  backgroundImage: `url(${milkyWaySky})`,
                  transform: 'translate3d(0, 0, 0) scale(1.07)',
                }
          }
          className="pointer-events-none absolute inset-0 bg-cover bg-center will-change-transform"
        >
          {wormhole && <WormholeSky />}
        </div>
        {/* Subtle observatory vignette for crisp foreground contrast & seamless dark border blend */}
        <div
          aria-hidden="true"
          style={{
            background: wormhole
              ? 'radial-gradient(ellipse at center, transparent 55%, rgba(3, 6, 17, 0.62) 100%)'
              : 'radial-gradient(ellipse at center, rgba(4, 9, 20, 0.18) 25%, rgba(4, 7, 14, 0.68) 100%)',
          }}
          className="pointer-events-none absolute inset-0"
        />
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="知识图谱星图画布"
          className="relative z-10 block h-full w-full"
        />
      </div>
    </div>
  );
}
