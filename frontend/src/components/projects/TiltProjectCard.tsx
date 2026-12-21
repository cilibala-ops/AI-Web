import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { formatProjectStatus, type ProjectMeta } from '../../lib/api';

export function TiltProjectCard({
  project,
  index,
}: {
  project: ProjectMeta;
  index?: number;
}) {
  const num = index !== undefined ? String(index + 1).padStart(2, '0') : '01';

  return (
    <Link
      to={`/projects/${project.slug}`}
      className="group relative flex h-full flex-col justify-between border border-line bg-surface p-6 transition-colors duration-200 hover:border-line-strong hover:bg-surface-hover"
    >
      <div>
        <div className="flex items-center justify-between border-b border-line-subtle pb-3 font-mono text-[11px] text-ink-dim">
          <span>{num}</span>
          <div className="flex items-center gap-3">
            <span>{formatProjectStatus(project.status)}</span>
            <span>{project.date}</span>
          </div>
        </div>

        <div className="mt-5 flex items-start justify-between gap-3">
          <h3 className="text-lg font-semibold tracking-tight text-ink transition-transform duration-200 group-hover:translate-x-0.5">
            {project.title}
          </h3>
          <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-ink-dim transition-all duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent" />
        </div>

        {project.subtitle && (
          <p className="mt-1.5 text-xs text-ink-muted">{project.subtitle}</p>
        )}

        <p className="mt-4 line-clamp-3 text-sm leading-relaxed text-ink-body">
          {project.summary}
        </p>

        {project.highlights.length > 0 && (
          <ul className="mt-5 space-y-1.5 border-t border-line-subtle pt-4 text-xs text-ink-muted">
            {project.highlights.slice(0, 2).map((h) => (
              <li key={h} className="flex items-start gap-2">
                <span className="font-mono text-ink-faint">—</span>
                <span className="line-clamp-1">{h}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-4">
        <div className="flex flex-wrap gap-1.5">
          {project.tags.slice(0, 4).map((t) => (
            <span
              key={t}
              className="border border-line px-2 py-0.5 font-mono text-[10px] text-ink-muted"
            >
              {t}
            </span>
          ))}
        </div>
        <span className="font-mono text-[10px] tabular-nums text-ink-faint">
          {project.views} 次浏览
        </span>
      </div>
    </Link>
  );
}
