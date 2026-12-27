import { ArrowLeft, ArrowUpRight, Heart } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Skeleton } from '../components/layout/MotionPrimitives';
import {
  api,
  formatProjectStatus,
  hasLiked,
  isSafeInternalPath,
  type ProjectDetail,
  recordLike,
  recordViewOnce,
  sanitizeExternalUrl,
} from '../lib/api';
import { loadMarkdownRenderer, projectsIntent } from '../lib/routePrefetch';

const MarkdownRenderer = lazy(loadMarkdownRenderer);

export function ProjectDetailPage() {
  const { slug = '' } = useParams();
  return <ProjectPageContent key={slug} slug={slug} />;
}

function ProjectPageContent({ slug }: { slug: string }) {
  const cached = api.readCachedProject(slug);
  const [project, setProject] = useState<ProjectDetail | null>(() => cached?.project ?? null);
  const [loading, setLoading] = useState(() => !cached);
  const [liked, setLiked] = useState(() =>
    cached ? hasLiked('project', slug, cached.project.metricId) : false
  );

  useEffect(() => {
    let cancelled = false;
    window.scrollTo({ top: 0 });
    api
      .getProject(slug, { silent: Boolean(cached) })
      .then((res) => {
        if (cancelled) return;
        setProject(res.project);
        setLiked(hasLiked('project', slug, res.project.metricId));
        recordViewOnce('project', slug, res.project.metricId).then((counts) => {
          if (cancelled || !counts) return;
          setProject(
            (cur) =>
              cur && {
                ...cur,
                views: Math.max(cur.views, counts.views),
                likes: Math.max(cur.likes, counts.likes),
              }
          );
        });
      })
      .catch(() => {
        if (!cancelled) setProject(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const handleLike = async () => {
    if (!project || liked) return;
    setLiked(true);
    try {
      const m = await recordLike('project', project.slug, project.metricId);
      setProject((cur) =>
        cur ? { ...cur, views: Math.max(cur.views, m.views), likes: m.likes } : cur
      );
    } catch {
      setLiked(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
        <div className="border-b border-line px-6 py-4 sm:px-10">
          <Skeleton className="h-3.5 w-32" />
        </div>
        <div className="max-w-[74ch] space-y-5 px-6 py-12 sm:px-10">
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-[1280px] border-x border-line-subtle px-6 py-24 text-center">
        <p className="text-sm text-ink-muted">未找到该作品案例。</p>
        <Link to="/projects" className="mt-4 inline-block font-mono text-xs text-ink underline">
          ← 返回作品集
        </Link>
      </div>
    );
  }

  const isInternalDemo = isSafeInternalPath(project.demoUrl);
  const demoUrl = isInternalDemo ? project.demoUrl : sanitizeExternalUrl(project.demoUrl);
  const repoUrl = isSafeInternalPath(project.repoUrl)
    ? project.repoUrl
    : sanitizeExternalUrl(project.repoUrl);

  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      <div className="border-b border-line px-6 py-4 sm:px-10">
        <Link
          to="/projects"
          {...projectsIntent}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回作品集
        </Link>
      </div>

      <article className="min-w-0 px-6 py-10 sm:px-10 lg:py-14">
        <div className="min-w-0 max-w-[74ch]">
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-ink-dim">
            <span className="border border-line px-2 py-0.5 text-ink-2">
              {formatProjectStatus(project.status)}
            </span>
            <span>{project.date}</span>
            <span>{project.views} 次浏览</span>
          </div>

          <h1 className="mt-5 break-words text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
            {project.title}
          </h1>
          {project.subtitle && <p className="mt-2 text-sm text-ink-muted">{project.subtitle}</p>}
          <p className="mt-5 text-sm leading-[1.85] text-ink-body">{project.summary}</p>

          <div className="mt-6 flex flex-wrap items-center gap-2">
            {demoUrl &&
              (isInternalDemo ? (
                <Link
                  to={demoUrl}
                  className="inline-flex items-center gap-1.5 bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90"
                >
                  打开体验
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <a
                  href={demoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90"
                >
                  在线演示
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              ))}
            {repoUrl && (
              <a
                href={repoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 border border-line-strong px-4 py-2 text-xs text-ink-2 hover:border-accent hover:text-ink"
              >
                源码仓库 ↗
              </a>
            )}
            <button
              type="button"
              onClick={handleLike}
              className={`inline-flex items-center gap-1.5 border px-3.5 py-2 font-mono text-xs transition-colors sm:ml-auto ${
                liked
                  ? 'border-accent bg-accent font-semibold text-accent-ink'
                  : 'border-line-strong text-ink-2 hover:border-accent hover:text-ink'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} />
              点赞 ({project.likes})
            </button>
          </div>

          {project.highlights.length > 0 && (
            <div className="mt-8 border border-line bg-surface p-5">
              <div className="font-mono text-xs uppercase tracking-[0.18em] text-ink-dim">
                核心亮点
              </div>
              <ul className="mt-3 space-y-2 text-xs text-ink-2">
                {project.highlights.map((h) => (
                  <li key={h} className="flex items-start gap-2.5">
                    <span className="font-mono text-ink-faint">—</span>
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-10 border-t border-line pt-8">
            <Suspense
              fallback={
                <div className="space-y-3">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-11/12" />
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-28 w-full" />
                </div>
              }
            >
              <MarkdownRenderer content={project.content} />
            </Suspense>
          </div>
        </div>
      </article>
    </div>
  );
}
