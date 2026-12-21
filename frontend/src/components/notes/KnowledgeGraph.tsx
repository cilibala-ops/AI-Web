import { useEffect, useRef, useState } from 'react';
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || graph.nodes.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = canvas.clientWidth || 800;
    let height = canvas.clientHeight || 460;

    const resize = () => {
      width = canvas.clientWidth || 800;
      height = canvas.clientHeight || 460;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const cx = width / 2;
    const cy = height / 2;

    const simNodes: SimNode[] = graph.nodes.map((n, idx) => {
      const angle = (idx / Math.max(graph.nodes.length, 1)) * Math.PI * 2;
      const dist = n.type === 'note' ? 90 + (idx % 3) * 35 : 155 + (idx % 4) * 28;
      return {
        id: n.id,
        label: n.label,
        type: n.type,
        slug: n.slug,
        category: n.category,
        radius: n.type === 'note' ? 11 + Math.min(n.weight, 5) : 6.5 + Math.min(n.weight, 4) * 0.8,
        x: cx + Math.cos(angle) * dist,
        y: cy + Math.sin(angle) * dist,
        vx: 0,
        vy: 0,
      };
    });

    const nodeMap = new Map<string, SimNode>();
    simNodes.forEach((n) => nodeMap.set(n.id, n));

    const adjacency = new Map<string, Set<string>>();
    const simEdges = graph.edges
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

    const getCanvasPos = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const hitTest = (x: number, y: number): SimNode | null => {
      for (let i = simNodes.length - 1; i >= 0; i--) {
        const n = simNodes[i];
        const dx = x - n.x;
        const dy = y - n.y;
        const hitR = n.radius + 8;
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
        canvas.setPointerCapture(e.pointerId);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const p = getCanvasPos(e);
      if (dragging) {
        if (Math.hypot(p.x - pointerDownPos.x, p.y - pointerDownPos.y) > 4) {
          dragMoved = true;
        }
        dragging.x = Math.max(24, Math.min(width - 24, p.x));
        dragging.y = Math.max(24, Math.min(height - 24, p.y));
        dragging.vx = 0;
        dragging.vy = 0;
        canvas.style.cursor = 'grabbing';
        return;
      }
      const hit = hitTest(p.x, p.y);
      if (hit !== hovered) {
        hovered = hit;
        setHoveredLabel(hit ? (hit.type === 'note' ? `点击阅读：${hit.label}` : `按标签筛选：${hit.label}`) : '');
      }
      canvas.style.cursor = hit ? 'pointer' : 'default';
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
            onSelectNote(clicked.slug);
          } else if (clicked.type === 'tag' && onSelectTag) {
            onSelectTag(clicked.label.replace(/^#/, ''));
          }
        }
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    window.addEventListener('resize', resize);

    let rafId = 0;
    const step = () => {
      // Force-directed physics step
      for (let i = 0; i < simNodes.length; i++) {
        const a = simNodes[i];
        for (let j = i + 1; j < simNodes.length; j++) {
          const b = simNodes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 0.1;
          const dist = Math.sqrt(distSq);
          const repulse = 2600 / distSq;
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
        const ideal = e.kind === 'related' ? 140 : 95;
        const spring = (dist - ideal) * 0.018;
        const fx = (dx / dist) * spring;
        const fy = (dy / dist) * spring;
        e.source.vx += fx;
        e.source.vy += fy;
        e.target.vx -= fx;
        e.target.vy -= fy;
      }

      for (const n of simNodes) {
        if (n === dragging) continue;
        // Center gravity
        n.vx += (width / 2 - n.x) * 0.0045;
        n.vy += (height / 2 - n.y) * 0.0045;
        n.vx *= 0.84;
        n.vy *= 0.84;
        n.x = Math.max(36, Math.min(width - 36, n.x + n.vx));
        n.y = Math.max(36, Math.min(height - 36, n.y + n.vy));
      }

      // Render frame
      ctx.clearRect(0, 0, width, height);

      const activeNeighbors = hovered ? adjacency.get(hovered.id) : null;

      for (const e of simEdges) {
        const isConnected =
          !hovered || e.source.id === hovered.id || e.target.id === hovered.id;
        ctx.beginPath();
        ctx.moveTo(e.source.x, e.source.y);
        ctx.lineTo(e.target.x, e.target.y);
        if (e.kind === 'related') {
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = isConnected
            ? 'rgba(245, 158, 11, 0.65)'
            : 'rgba(148, 163, 184, 0.09)';
          ctx.lineWidth = isConnected ? 1.6 : 1;
        } else {
          ctx.setLineDash([]);
          ctx.strokeStyle = isConnected
            ? 'rgba(34, 211, 238, 0.42)'
            : 'rgba(148, 163, 184, 0.08)';
          ctx.lineWidth = isConnected ? 1.2 : 0.8;
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      for (const n of simNodes) {
        const focused =
          !hovered ||
          n.id === hovered.id ||
          (activeNeighbors ? activeNeighbors.has(n.id) : false);
        const alpha = focused ? 1 : 0.22;

        // Outer halo
        const grad = ctx.createRadialGradient(n.x, n.y, 1, n.x, n.y, n.radius * 2.6);
        if (n.type === 'note') {
          grad.addColorStop(0, `rgba(34, 211, 238, ${0.42 * alpha})`);
          grad.addColorStop(1, 'rgba(34, 211, 238, 0)');
        } else {
          grad.addColorStop(0, `rgba(167, 139, 250, ${0.35 * alpha})`);
          grad.addColorStop(1, 'rgba(167, 139, 250, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius * 2.6, 0, Math.PI * 2);
        ctx.fill();

        // Core node circle
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        ctx.fillStyle =
          n.type === 'note'
            ? `rgba(34, 211, 238, ${0.9 * alpha})`
            : `rgba(167, 139, 250, ${0.85 * alpha})`;
        ctx.fill();
        ctx.lineWidth = n === hovered ? 2.5 : 1.2;
        ctx.strokeStyle =
          n === hovered
            ? '#ffffff'
            : n.type === 'note'
              ? `rgba(207, 250, 254, ${0.8 * alpha})`
              : `rgba(237, 233, 254, ${0.7 * alpha})`;
        ctx.stroke();

        // Labels
        ctx.font =
          n.type === 'note'
            ? '600 12px "Space Grotesk", -apple-system, sans-serif'
            : '500 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle =
          n.type === 'note'
            ? `rgba(241, 245, 249, ${0.95 * alpha})`
            : `rgba(196, 181, 253, ${0.85 * alpha})`;
        const shortLabel =
          n.label.length > 18 ? `${n.label.slice(0, 17)}…` : n.label;
        ctx.fillText(shortLabel, n.x, n.y + n.radius + 16);
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', resize);
    };
  }, [graph, onSelectNote, onSelectTag]);

  return (
    <div className="hud-card relative overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-4 text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
            知识笔记节点
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-violet-400" />
            主题标签星团
          </span>
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <span className="h-0.5 w-4 border-t border-dashed border-amber-400" />
            文章双链关联
          </span>
        </div>
        <div className="font-mono text-[11px] text-cyan-300">
          {hoveredLabel || '可拖拽星体节点 · 点击文章节点直达阅读'}
        </div>
      </div>
      <canvas ref={canvasRef} className="h-[420px] w-full sm:h-[480px]" />
    </div>
  );
}
