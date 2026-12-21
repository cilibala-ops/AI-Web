import { useEffect, useMemo, useRef, useState } from 'react';
import type { KnowledgeGraph as GraphData } from '../../lib/api';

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
}

interface Props {
  graph: GraphData;
  onSelectNote: (slug: string) => void;
  onSelectTag?: (tag: string) => void;
}

export function KnowledgeGraph({ graph, onSelectNote, onSelectTag }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoveredLabel, setHoveredLabel] = useState<string>('');

  // Keep latest callbacks in refs so re-renders never reset the physics simulation
  const onSelectNoteRef = useRef(onSelectNote);
  const onSelectTagRef = useRef(onSelectTag);
  onSelectNoteRef.current = onSelectNote;
  onSelectTagRef.current = onSelectTag;

  // Stable structural signature — prevents SWR revalidation with identical data from re-initializing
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
    let width = canvas.clientWidth || 800;
    let height = canvas.clientHeight || 440;

    const resize = () => {
      width = canvas.clientWidth || 800;
      height = canvas.clientHeight || 440;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const cx = width / 2;
    const cy = height / 2;

    const simNodes: SimNode[] = currentGraph.nodes.map((n, idx) => {
      const angle = (idx / Math.max(currentGraph.nodes.length, 1)) * Math.PI * 2;
      const dist = n.type === 'note' ? 90 + (idx % 3) * 28 : 155 + (idx % 4) * 22;
      return {
        id: n.id,
        label: n.label,
        type: n.type,
        slug: n.slug,
        category: n.category,
        radius: n.type === 'note' ? 7 + Math.min(n.weight, 4) * 0.7 : 4,
        x: cx + Math.cos(angle) * dist,
        y: cy + Math.sin(angle) * dist,
        vx: 0,
        vy: 0,
      };
    });

    const nodeMap = new Map<string, SimNode>();
    simNodes.forEach((n) => nodeMap.set(n.id, n));

    const adjacency = new Map<string, Set<string>>();
    const simEdges = currentGraph.edges
      .map((e) => {
        const s = nodeMap.get(e.source);
        const t = nodeMap.get(e.target);
        if (!s || !t) return null;
        if (!adjacency.has(s.id)) adjacency.set(s.id, new Set());
        if (!adjacency.has(t.id)) adjacency.set(t.id, new Set());
        adjacency.get(s.id)!.add(t.id);
        adjacency.get(t.id)!.add(s.id);
        return { source: s, target: t, kind: e.kind };
      })
      .filter((x): x is { source: SimNode; target: SimNode; kind: 'tag' | 'related' } => Boolean(x));

    let hovered: SimNode | null = null;
    let dragging: SimNode | null = null;
    let dragMoved = false;
    let pointerDownPos = { x: 0, y: 0 };
    let needsRender = true;
    let kineticEnergy = 1;

    const tickPhysics = (damping: number) => {
      for (let i = 0; i < simNodes.length; i++) {
        const a = simNodes[i];
        for (let j = i + 1; j < simNodes.length; j++) {
          const b = simNodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 16;
          const dist = Math.sqrt(distSq);
          const repulse = Math.min(2800 / distSq, 8);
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
        const ideal = e.kind === 'related' ? 155 : 105;
        const spring = (dist - ideal) * 0.02;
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
        n.vx += (width / 2 - n.x) * 0.005;
        n.vy += (height / 2 - n.y) * 0.005;
        n.vx *= damping;
        n.vy *= damping;
        // Clamp velocity to prevent sudden violent collisions
        const speed = Math.hypot(n.vx, n.vy);
        if (speed > 12) {
          n.vx = (n.vx / speed) * 12;
          n.vy = (n.vy / speed) * 12;
        }
        n.x = Math.max(48, Math.min(width - 48, n.x + n.vx));
        n.y = Math.max(40, Math.min(height - 40, n.y + n.vy));
        energy += n.vx * n.vx + n.vy * n.vy;
      }
      kineticEnergy = energy;
    };

    // Pre-warm layout synchronously (<1ms) so frame 1 opens already calm and balanced
    for (let k = 0; k < 160; k++) {
      tickPhysics(0.8);
    }
    for (const n of simNodes) {
      n.vx = 0;
      n.vy = 0;
    }
    kineticEnergy = 0;

    const getCanvasPos = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const hitTest = (x: number, y: number): SimNode | null => {
      for (let i = simNodes.length - 1; i >= 0; i--) {
        const n = simNodes[i];
        const dx = x - n.x;
        const dy = y - n.y;
        const hitR = n.radius + 10;
        if (dx * dx + dy * dy <= hitR * hitR) return n;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      const p = getCanvasPos(e);
      pointerDownPos = p;
      dragMoved = false;
      const hit = hitTest(p.x, p.y);
      if (hit) {
        dragging = hit;
        kineticEnergy = 5;
        needsRender = true;
        canvas.setPointerCapture(e.pointerId);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const p = getCanvasPos(e);
      if (dragging) {
        if (Math.hypot(p.x - pointerDownPos.x, p.y - pointerDownPos.y) > 4) {
          dragMoved = true;
        }
        dragging.x = Math.max(28, Math.min(width - 28, p.x));
        dragging.y = Math.max(28, Math.min(height - 28, p.y));
        dragging.vx = 0;
        dragging.vy = 0;
        kineticEnergy = 5;
        needsRender = true;
        canvas.style.cursor = 'grabbing';
        return;
      }
      const hit = hitTest(p.x, p.y);
      if (hit !== hovered) {
        hovered = hit;
        needsRender = true;
        setHoveredLabel(
          hit
            ? hit.type === 'note'
              ? `OPEN → ${hit.label}`
              : `FILTER → ${hit.label}`
            : ''
        );
      }
      canvas.style.cursor = hit ? 'pointer' : 'crosshair';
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
      needsRender = true;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    window.addEventListener('resize', onResize);

    const drawFrame = () => {
      ctx.fillStyle = '#0A0A0A';
      ctx.fillRect(0, 0, width, height);

      // Architectural drafting crosshairs
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.lineWidth = 1;
      for (let gx = 48; gx < width; gx += 64) {
        for (let gy = 48; gy < height; gy += 64) {
          ctx.beginPath();
          ctx.moveTo(gx - 3, gy);
          ctx.lineTo(gx + 3, gy);
          ctx.moveTo(gx, gy - 3);
          ctx.lineTo(gx, gy + 3);
          ctx.stroke();
        }
      }

      const activeNeighbors = hovered ? adjacency.get(hovered.id) : null;

      for (const e of simEdges) {
        const isConnected =
          !hovered || e.source.id === hovered.id || e.target.id === hovered.id;
        ctx.beginPath();
        ctx.moveTo(e.source.x, e.source.y);
        ctx.lineTo(e.target.x, e.target.y);
        if (e.kind === 'related') {
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = isConnected ? 'rgba(243, 243, 239, 0.65)' : 'rgba(255, 255, 255, 0.07)';
          ctx.lineWidth = isConnected ? 1.2 : 0.8;
        } else {
          ctx.setLineDash([]);
          ctx.strokeStyle = isConnected ? 'rgba(243, 243, 239, 0.28)' : 'rgba(255, 255, 255, 0.05)';
          ctx.lineWidth = isConnected ? 1 : 0.7;
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      for (const n of simNodes) {
        const focused =
          !hovered ||
          n.id === hovered.id ||
          (activeNeighbors ? activeNeighbors.has(n.id) : false);
        const alpha = focused ? 1 : 0.18;

        ctx.beginPath();
        if (n.type === 'note') {
          ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
          ctx.fillStyle = n === hovered ? '#FFFFFF' : `rgba(243, 243, 239, ${0.95 * alpha})`;
          ctx.fill();
          if (n === hovered) {
            ctx.beginPath();
            ctx.arc(n.x, n.y, n.radius + 5, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(243, 243, 239, 0.55)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        } else {
          const s = n.radius * 1.7;
          ctx.fillStyle = n === hovered ? '#F3F3EF' : `rgba(110, 110, 106, ${0.9 * alpha})`;
          ctx.fillRect(n.x - s / 2, n.y - s / 2, s, s);
        }

        const shortLabel = n.label.length > 18 ? `${n.label.slice(0, 17)}…` : n.label;
        ctx.font =
          n.type === 'note'
            ? '500 11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
            : '400 10.5px ui-monospace, "SF Mono", Menlo, monospace';
        ctx.textAlign = 'center';

        const labelY = n.y + n.radius + 16;
        if (n.type === 'note' && focused) {
          const tw = ctx.measureText(shortLabel).width;
          ctx.fillStyle = 'rgba(10, 10, 10, 0.78)';
          ctx.fillRect(n.x - tw / 2 - 4, labelY - 10.5, tw + 8, 14);
        }

        ctx.fillStyle =
          n.type === 'note'
            ? `rgba(243, 243, 239, ${0.92 * alpha})`
            : `rgba(138, 138, 133, ${0.9 * alpha})`;
        ctx.fillText(shortLabel, n.x, labelY);
      }
    };

    let rafId = 0;
    const loop = () => {
      if (dragging || kineticEnergy > 0.02) {
        tickPhysics(0.82);
        needsRender = true;
      }
      if (needsRender) {
        drawFrame();
        needsRender = false;
      }
      rafId = requestAnimationFrame(loop);
    };

    drawFrame();
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
    };
  }, [graphSignature]);

  return (
    <div className="border border-[#232323] bg-[#0A0A0A]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232323] px-4 py-2.5 font-mono text-[11px] text-[#777772]">
        <div className="flex items-center gap-5">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#F3F3EF]" />
            NOTE
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 bg-[#6E6E6A]" />
            TAG
          </span>
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <span className="h-0 w-4 border-t border-dashed border-[#8A8A85]" />
            LINK
          </span>
        </div>
        <div className="text-[#F3F3EF]">
          {hoveredLabel || 'DRAG NODES · CLICK TO OPEN'}
        </div>
      </div>
      <canvas ref={canvasRef} className="h-[400px] w-full sm:h-[440px]" />
    </div>
  );
}
