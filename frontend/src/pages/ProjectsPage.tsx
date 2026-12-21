import { useEffect, useMemo, useState } from 'react';
import { FolderKanban } from 'lucide-react';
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
    <div className="mx-auto max-w-6xl space-y-8 px-4 pt-28 pb-12 sm:px-6">
      <div>
        <div className="inline-flex items-center gap-2 font-mono text-xs tracking-widest text-cyan-400">
          <FolderKanban className="h-3.5 w-3.5" />
          PROJECT SHOWCASE // 3D 交互作品展厅
        </div>
        <h1 className="mt-1.5 text-3xl font-bold text-white sm:text-4xl">作品集与创意实验</h1>
        <p className="mt-2 text-sm text-slate-400">
          悬停卡片感受 3D 透视与光斑交互，点击进入完整工程复盘与演示入口。
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {tags.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTag(t)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-medium transition ${
              tag === t
                ? 'bg-cyan-400 font-semibold text-slate-950'
                : 'border border-white/10 bg-white/5 text-slate-300 hover:border-cyan-400/40'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((p) => (
          <TiltProjectCard key={p.slug} project={p} />
        ))}
      </div>
    </div>
  );
}
