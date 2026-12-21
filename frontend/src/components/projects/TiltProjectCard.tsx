import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import type { ProjectMeta } from '../../lib/api';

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
      className="group relative flex h-full flex-col justify-between border border-[#232323] bg-[#0B0B0B] p-6 transition-colors duration-200 hover:border-[#555550] hover:bg-[#101010]"
    >
      <div>
        <div className="flex items-center justify-between border-b border-[#1D1D1D] pb-3 font-mono text-[11px] text-[#6E6E6A]">
          <span>{num}</span>
          <div className="flex items-center gap-3">
            <span>{project.status || 'ACTIVE'}</span>
            <span>{project.date}</span>
          </div>
        </div>

        <div className="mt-5 flex items-start justify-between gap-3">
          <h3 className="text-lg font-semibold tracking-tight text-[#F3F3EF] transition-transform duration-200 group-hover:translate-x-0.5">
            {project.title}
          </h3>
          <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-[#6E6E6A] transition-all duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#F3F3EF]" />
        </div>

        {project.subtitle && (
          <p className="mt-1.5 text-xs text-[#8A8A85]">{project.subtitle}</p>
        )}

        <p className="mt-4 line-clamp-3 text-sm leading-relaxed text-[#A3A39E]">
          {project.summary}
        </p>

        {project.highlights.length > 0 && (
          <ul className="mt-5 space-y-1.5 border-t border-[#1C1C1C] pt-4 text-xs text-[#8A8A85]">
            {project.highlights.slice(0, 2).map((h) => (
              <li key={h} className="flex items-start gap-2">
                <span className="font-mono text-[#555550]">—</span>
                <span className="line-clamp-1">{h}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#1C1C1C] pt-4">
        <div className="flex flex-wrap gap-1.5">
          {project.tags.slice(0, 4).map((t) => (
            <span
              key={t}
              className="border border-[#262626] px-2 py-0.5 font-mono text-[10px] text-[#9A9A94]"
            >
              {t}
            </span>
          ))}
        </div>
        <span className="font-mono text-[10px] tabular-nums text-[#5F5F5A]">
          {project.views} READS
        </span>
      </div>
    </Link>
  );
}
