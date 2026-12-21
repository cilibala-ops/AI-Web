import { useEffect, useMemo, useState } from 'react';
import { api, type ProjectMeta } from '../lib/api';
import { TiltProjectCard } from '../components/projects/TiltProjectCard';

export function ProjectsPage() {
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [tag, setTag] = useState('全部');

  useEffect(() => {
    api.getProjects().then((res) => setProjects(res.projects)).catch(() => {});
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
        {filtered.map((p, idx) => (
          <TiltProjectCard key={p.slug} project={p} index={idx} />
        ))}
      </div>
    </div>
  );
}
