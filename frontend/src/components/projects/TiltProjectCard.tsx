import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Eye, Heart, Sparkles } from 'lucide-react';
import type { ProjectMeta } from '../../lib/api';

const accentStyles: Record<string, { badge: string; glow: string; border: string }> = {
  cyan: {
    badge: 'border-cyan-400/35 bg-cyan-400/10 text-cyan-300',
    glow: 'rgba(34, 211, 238, 0.22)',
    border: 'hover:border-cyan-400/45',
  },
  amber: {
    badge: 'border-amber-400/35 bg-amber-400/10 text-amber-300',
    glow: 'rgba(245, 158, 11, 0.22)',
    border: 'hover:border-amber-400/45',
  },
  violet: {
    badge: 'border-violet-400/35 bg-violet-400/10 text-violet-300',
    glow: 'rgba(167, 139, 250, 0.24)',
    border: 'hover:border-violet-400/45',
  },
};

export function TiltProjectCard({ project }: { project: ProjectMeta }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  const style = accentStyles[project.accent] || accentStyles.cyan;

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 10,
      ry: (px - 0.5) * 12,
      gx: px * 100,
      gy: py * 100,
      active: true,
    });
  };

  const handleLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  };

  return (
    <div style={{ perspective: 1000 }} className="h-full">
      <div
        ref={cardRef}
        onMouseMove={handleMove}
        onMouseLeave={handleLeave}
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(0)`,
          transition: tilt.active
            ? 'transform 80ms ease-out, border-color 220ms ease'
            : 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), border-color 220ms ease',
        }}
        className={`hud-card group relative flex h-full flex-col overflow-hidden rounded-2xl p-6 ${style.border}`}
      >
        {/* Interactive radial specular spotlight */}
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: tilt.active ? 1 : 0,
            background: `radial-gradient(360px circle at ${tilt.gx}% ${tilt.gy}%, ${style.glow}, transparent 65%)`,
          }}
        />

        <div className="relative z-10 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${style.badge}`}
          >
            <Sparkles className="h-3 w-3" />
            {project.status || 'ACTIVE'}
          </span>
          <span className="font-mono text-xs text-slate-500">{project.date}</span>
        </div>

        <Link
          to={`/projects/${project.slug}`}
          className="relative z-10 mt-4 block space-y-2 focus:outline-none"
        >
          <h3 className="flex items-start justify-between gap-2 text-lg font-bold text-white transition-colors group-hover:text-cyan-200">
            <span>{project.title}</span>
            <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-cyan-300" />
          </h3>
          {project.subtitle && (
            <p className="text-xs font-medium text-cyan-300/80">{project.subtitle}</p>
          )}
          <p className="line-clamp-3 text-sm leading-relaxed text-slate-400">
            {project.summary}
          </p>
        </Link>

        {project.highlights.length > 0 && (
          <ul className="relative z-10 mt-4 space-y-1.5 border-t border-white/10 pt-3 text-xs text-slate-300">
            {project.highlights.slice(0, 2).map((h) => (
              <li key={h} className="flex items-start gap-2">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-cyan-400" />
                <span className="line-clamp-1">{h}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="relative z-10 mt-auto flex flex-wrap items-center justify-between gap-2 pt-5">
          <div className="flex flex-wrap gap-1.5">
            {project.tags.slice(0, 4).map((t) => (
              <span
                key={t}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-slate-300"
              >
                {t}
              </span>
            ))}
          </div>

          <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Eye className="h-3.5 w-3.5" />
              {project.views}
            </span>
            <span className="inline-flex items-center gap-1">
              <Heart className="h-3.5 w-3.5" />
              {project.likes}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
