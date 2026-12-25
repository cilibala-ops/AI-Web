import { useEffect, useMemo, useState } from 'react';
import { Skeleton } from '../components/layout/MotionPrimitives';
import { TiltProjectCard } from '../components/projects/TiltProjectCard';
import { api, type ProjectMeta } from '../lib/api';
import { projectDetailIntent } from '../lib/routePrefetch';

export function ProjectsPage() {
  const cached = api.readCachedProjects();
  const [projects, setProjects] = useState<ProjectMeta[]>(() => cached ?? []);
  const [loading, setLoading] = useState(() => !cached);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [tag, setTag] = useState('全部');

  useEffect(() => {
    let alive = true;
    setError('');
    if (retryCount > 0 && !projects.length) setLoading(true);
    api
      .getProjects({ silent: Boolean(cached) && retryCount === 0, force: retryCount > 0 })
      .then((res) => {
        if (alive) setProjects(res.projects);
      })
      .catch((err) => {
        if (alive && projects.length === 0) {
          setError(err instanceof Error ? err.message : '作品集加载失败');
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [retryCount]);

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
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      <div className="border-b border-line px-6 py-10 sm:px-10">
        <div className="font-mono text-xs uppercase tracking-[0.18em] text-ink-dim">
          项目与交互实验
        </div>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
          作品集
        </h1>
        <p className="mt-2 text-xs text-ink-muted">独立构建的工具、监控终端与 Web 交互实验。</p>

        <div className="mt-6 flex flex-wrap gap-1">
          {tags.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTag(t)}
              className={`px-3 py-1.5 text-xs transition-colors ${
                tag === t
                  ? 'bg-accent font-semibold text-accent-ink'
                  : 'border border-line text-ink-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {error && projects.length === 0 && !loading && (
        <div className="px-6 py-12 text-center sm:px-10">
          <p className="text-xs text-ink-muted">{error}</p>
          <button
            type="button"
            onClick={() => setRetryCount((c) => c + 1)}
            className="mt-3 border border-line px-3.5 py-1.5 font-mono text-xs text-ink-2 transition-colors hover:border-accent hover:text-ink"
          >
            重试
          </button>
        </div>
      )}

      <div className="grid gap-5 p-6 sm:p-10 md:grid-cols-2 lg:grid-cols-3">
        {loading
          ? [0, 1, 2].map((i) => (
              <div key={i} className="space-y-4 border border-line bg-surface p-6">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-6 w-3/4" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-5 w-1/2" />
              </div>
            ))
          : filtered.map((p, idx) => (
              <div
                key={p.slug}
                {...projectDetailIntent(p.slug)}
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
