import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Eye, Github, Heart, Sparkles } from 'lucide-react';
import { api, type ProjectDetail } from '../lib/api';
import { MarkdownRenderer } from '../components/notes/MarkdownRenderer';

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
      <div className="mx-auto max-w-4xl px-4 pt-32">
        <div className="h-64 animate-pulse rounded-2xl bg-white/5" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-3xl px-4 pt-36 text-center">
        <p className="text-slate-400">未找到该作品案例。</p>
        <Link to="/projects" className="mt-4 inline-block text-sm text-cyan-300 underline">
          返回作品展厅
        </Link>
      </div>
    );
  }

  const isInternalDemo = project.demoUrl.startsWith('/');

  return (
    <div className="mx-auto max-w-4xl px-4 pt-28 pb-16 sm:px-6">
      <Link
        to="/projects"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-cyan-300"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        返回作品展厅
      </Link>

      <article className="hud-card mt-6 rounded-2xl p-6 sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/35 bg-cyan-400/10 px-3 py-0.5 font-mono text-xs text-cyan-200">
            <Sparkles className="h-3.5 w-3.5" />
            {project.status || 'ACTIVE'}
          </span>
          <div className="flex items-center gap-3 font-mono text-xs text-slate-500">
            <span>{project.date}</span>
            <span className="inline-flex items-center gap-1">
              <Eye className="h-3.5 w-3.5" />
              {project.views}
            </span>
          </div>
        </div>

        <h1 className="mt-4 text-3xl font-bold text-white sm:text-4xl">{project.title}</h1>
        {project.subtitle && (
          <p className="mt-2 text-sm font-medium text-cyan-300/90">{project.subtitle}</p>
        )}
        <p className="mt-4 text-sm leading-relaxed text-slate-300">{project.summary}</p>

        <div className="mt-5 flex flex-wrap gap-2">
          {project.demoUrl &&
            (isInternalDemo ? (
              <Link
                to={project.demoUrl}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                立即体验
              </Link>
            ) : (
              <a
                href={project.demoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                在线演示
              </a>
            ))}
          {project.repoUrl && (
            <a
              href={project.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/40"
            >
              <Github className="h-3.5 w-3.5" />
              源码仓库
            </a>
          )}
          <button
            type="button"
            onClick={handleLike}
            className={`ml-auto inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              liked
                ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                : 'border-white/15 bg-white/5 text-slate-200 hover:border-rose-400/40'
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-rose-400 text-rose-400' : ''}`} />
            赞 ({project.likes})
          </button>
        </div>

        {project.highlights.length > 0 && (
          <div className="mt-6 rounded-xl border border-white/10 bg-slate-950/60 p-4">
            <div className="font-mono text-[11px] tracking-wider text-amber-300">
              KEY HIGHLIGHTS
            </div>
            <ul className="mt-2 space-y-1.5 text-sm text-slate-200">
              {project.highlights.map((h) => (
                <li key={h} className="flex items-start gap-2">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-8 border-t border-white/10 pt-6">
          <MarkdownRenderer content={project.content} />
        </div>
      </article>
    </div>
  );
}
