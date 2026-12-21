import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Heart } from 'lucide-react';
import { api, type ProjectDetail } from '../lib/api';
import { MarkdownRenderer } from '../components/notes/MarkdownRenderer';
import { Skeleton } from '../components/layout/MotionPrimitives';

export function ProjectDetailPage() {
  const { slug = '' } = useParams();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [liked, setLiked] = useState(false);

  useEffect(() => {
    setLoading(true);
    setLiked(false);
    window.scrollTo({ top: 0 });
    api
      .getProject(slug)
      .then((res) => {
        setProject(res.project);
        api
          .bumpView('project', slug)
          .then((m) =>
            setProject((cur) => (cur ? { ...cur, views: m.views, likes: m.likes } : cur))
          )
          .catch(() => {});
      })
      .finally(() => setLoading(false));
  }, [slug]);

  const handleLike = async () => {
    if (!project || liked) return;
    setLiked(true);
    try {
      const m = await api.bumpLike('project', project.slug);
      setProject((cur) => (cur ? { ...cur, views: m.views, likes: m.likes } : cur));
    } catch {
      setLiked(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C]">
        <div className="border-b border-[#232323] px-6 py-4 sm:px-10">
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
      <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C] px-6 py-24 text-center">
        <p className="text-sm text-[#8A8A85]">未找到该作品案例。</p>
        <Link to="/projects" className="mt-4 inline-block font-mono text-xs text-[#F3F3EF] underline">
          ← 返回作品集
        </Link>
      </div>
    );
  }

  const isInternalDemo = project.demoUrl.startsWith('/');

  return (
    <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C]">
      <div className="border-b border-[#232323] px-6 py-4 sm:px-10">
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-[#8A8A85] transition-colors hover:text-[#F3F3EF]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          BACK TO PROJECTS
        </Link>
      </div>

      <article className="px-6 py-10 sm:px-10 lg:py-14">
        <div className="max-w-[74ch]">
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#6E6E6A]">
            <span className="border border-[#2A2A2A] px-2 py-0.5 text-[#D6D6D0]">
              {project.status || 'ACTIVE'}
            </span>
            <span>{project.date}</span>
            <span>{project.views} READS</span>
          </div>

          <h1 className="mt-5 text-3xl font-semibold tracking-[-0.03em] text-[#F3F3EF] sm:text-4xl">
            {project.title}
          </h1>
          {project.subtitle && (
            <p className="mt-2 text-sm text-[#8A8A85]">{project.subtitle}</p>
          )}
          <p className="mt-5 text-sm leading-[1.85] text-[#B5B5AF]">{project.summary}</p>

          <div className="mt-6 flex flex-wrap items-center gap-2">
            {project.demoUrl &&
              (isInternalDemo ? (
                <Link
                  to={project.demoUrl}
                  className="inline-flex items-center gap-1.5 bg-[#F3F3EF] px-4 py-2 text-xs font-semibold text-[#080808] hover:opacity-90"
                >
                  打开体验
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <a
                  href={project.demoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 bg-[#F3F3EF] px-4 py-2 text-xs font-semibold text-[#080808] hover:opacity-90"
                >
                  在线演示
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              ))}
            {project.repoUrl && (
              <a
                href={project.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 border border-[#2D2D2D] px-4 py-2 text-xs text-[#D6D6D0] hover:border-[#F3F3EF] hover:text-[#F3F3EF]"
              >
                源码仓库 ↗
              </a>
            )}
            <button
              type="button"
              onClick={handleLike}
              className={`ml-auto inline-flex items-center gap-1.5 border px-3.5 py-2 font-mono text-xs transition-colors ${
                liked
                  ? 'border-[#F3F3EF] bg-[#F3F3EF] font-semibold text-[#080808]'
                  : 'border-[#2D2D2D] text-[#D6D6D0] hover:border-[#F3F3EF]'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} />
              LIKE ({project.likes})
            </button>
          </div>

          {project.highlights.length > 0 && (
            <div className="mt-8 border border-[#232323] bg-[#0B0B0B] p-5">
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#6E6E6A]">
                HIGHLIGHTS
              </div>
              <ul className="mt-3 space-y-2 text-xs text-[#D6D6D0]">
                {project.highlights.map((h) => (
                  <li key={h} className="flex items-start gap-2.5">
                    <span className="font-mono text-[#555550]">—</span>
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-10 border-t border-[#232323] pt-8">
            <MarkdownRenderer content={project.content} />
          </div>
        </div>
      </article>
    </div>
  );
}
