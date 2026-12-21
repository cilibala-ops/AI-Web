import { useEffect, useMemo, useState } from 'react';
import { api, readSWRCache, writeSWRCache, type ProjectMeta } from '../lib/api';
import { TiltProjectCard } from '../components/projects/TiltProjectCard';
import { Skeleton } from '../components/layout/MotionPrimitives';

export function ProjectsPage() {
  const cached = readSWRCache<ProjectMeta[]>('projects');
  const [projects, setProjects] = useState<ProjectMeta[]>(() => cached ?? []);
  const [loading, setLoading] = useState(() => !cached);
  const [tag, setTag] = useState('全部');

  useEffect(() => {
    api
      .getProjects()
      .then((res) => {
        setProjects(res.projects);
        writeSWRCache('projects', res.projects);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const tags = useMemo(() => {
    const set = new Set<string>(['全部']);
    projects.forEach((p) => p.tags.forEach((t) => set.add(t)));
    return Array.from(set);
  }, [projects]);

  const filtered = useMemo(
    () => (tag === '全部' ? projects : projects.filter((p) => p.tags.includes(tag))),
    [projects, tag]
  );

  return (
    <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C]">
      <div className="border-b border-[#232323] px-6 py-10 sm:px-10">
        <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#6E6E6A]">
          PROJECTS & EXPERIMENTS
        </div>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-[#F3F3EF] sm:text-4xl">
          作品集
        </h1>
        <p className="mt-2 text-xs text-[#8A8A85]">
          独立构建的工具、监控终端与 Web 交互实验。
        </p>

        <div className="mt-6 flex flex-wrap gap-1">
          {tags.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTag(t)}
              className={`px-3 py-1.5 text-xs transition-colors ${
                tag === t
                  ? 'bg-[#F3F3EF] font-semibold text-[#080808]'
                  : 'border border-[#262626] text-[#8A8A85] hover:border-[#555] hover:text-[#F3F3EF]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 p-6 sm:p-10 md:grid-cols-2 lg:grid-cols-3">
        {loading
          ? [0, 1, 2].map((i) => (
              <div
                key={i}
                className="space-y-4 border border-[#232323] bg-[#0B0B0B] p-6"
              >
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-6 w-3/4" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-5 w-1/2" />
              </div>
            ))
          : filtered.map((p, idx) => (
              <div
                key={p.slug}
                style={{ animationDelay: `${idx * 55}ms` }}
                className="animate-fade-up h-full"
              >
                <TiltProjectCard project={p} index={idx} />
              </div>
            ))}
      </div>
    </div>
  );
}
