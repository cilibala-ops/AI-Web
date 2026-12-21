import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Clock, Eye, Heart, ListTree } from 'lucide-react';
import { api, type NoteDetail, type NoteMeta } from '../lib/api';
import { MarkdownRenderer } from '../components/notes/MarkdownRenderer';

export function NoteDetailPage() {
  const { slug = '' } = useParams();
  const [note, setNote] = useState<NoteDetail | null>(null);
  const [related, setRelated] = useState<NoteMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [liked, setLiked] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    setLoading(true);
    setLiked(false);
    window.scrollTo({ top: 0 });
    api
      .getNote(slug)
      .then((res) => {
        setNote(res.note);
        setRelated(res.related);
        api
          .bumpView('note', slug)
          .then((m) =>
            setNote((cur) => (cur ? { ...cur, views: m.views, likes: m.likes } : cur))
          )
          .catch(() => {});
      })
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => {
    const onScroll = () => {
      const h = document.documentElement;
      const total = h.scrollHeight - h.clientHeight;
      setProgress(total > 0 ? Math.min(100, (h.scrollTop / total) * 100) : 0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleLike = async () => {
    if (!note || liked) return;
    setLiked(true);
    try {
      const m = await api.bumpLike('note', note.slug);
      setNote((cur) => (cur ? { ...cur, views: m.views, likes: m.likes } : cur));
    } catch {
      setLiked(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 pt-32">
        <div className="h-64 animate-pulse rounded-2xl bg-white/5" />
      </div>
    );
  }

  if (!note) {
    return (
      <div className="mx-auto max-w-3xl px-4 pt-36 text-center">
        <p className="text-slate-400">未找到该篇笔记。</p>
        <Link to="/notes" className="mt-4 inline-block text-sm text-cyan-300 underline">
          返回知识星图
        </Link>
      </div>
    );
  }

  return (
    <>
      {/* Top Reading Progress Bar */}
      <div className="fixed inset-x-0 top-0 z-50 h-0.5 bg-transparent">
        <div
          className="h-full bg-gradient-to-r from-cyan-400 via-violet-400 to-amber-400 transition-[width] duration-75"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="mx-auto max-w-6xl px-4 pt-28 pb-16 sm:px-6">
        <Link
          to="/notes"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-cyan-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回知识星图
        </Link>

        <div className="mt-6 grid gap-10 lg:grid-cols-12">
          <article className="hud-card rounded-2xl p-6 sm:p-10 lg:col-span-9">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="rounded-full border border-violet-400/35 bg-violet-400/10 px-3 py-0.5 font-medium text-violet-200">
                {note.category}
              </span>
              <span className="font-mono text-slate-500">{note.date}</span>
              <span className="inline-flex items-center gap-1 font-mono text-slate-500">
                <Clock className="h-3.5 w-3.5" />
                {note.readingTime} 分钟阅读
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-slate-500">
                <Eye className="h-3.5 w-3.5" />
                {note.views} 次阅读
              </span>
            </div>

            <h1 className="mt-4 text-2xl font-bold leading-tight text-white sm:text-4xl">
              {note.title}
            </h1>
            {note.summary && (
              <p className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm leading-relaxed text-slate-300">
                {note.summary}
              </p>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              {note.tags.map((t) => (
                <span
                  key={t}
                  className="rounded-md border border-cyan-400/20 bg-cyan-400/5 px-2 py-0.5 font-mono text-xs text-cyan-300"
                >
                  #{t}
                </span>
              ))}
            </div>

            <div className="mt-8 border-t border-white/10 pt-6">
              <MarkdownRenderer content={note.content} />
            </div>

            {/* Like Footer */}
            <div className="mt-10 flex items-center justify-between border-t border-white/10 pt-6">
              <div className="text-xs text-slate-400">觉得这篇笔记有启发？留下一颗星尘信号</div>
              <button
                type="button"
                onClick={handleLike}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
                  liked
                    ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                    : 'border-white/15 bg-white/5 text-slate-200 hover:border-rose-400/40 hover:text-rose-200'
                }`}
              >
                <Heart className={`h-4 w-4 ${liked ? 'fill-rose-400 text-rose-400' : ''}`} />
                点赞 ({note.likes})
              </button>
            </div>
          </article>

          {/* Sticky Right TOC */}
          <aside className="hidden lg:col-span-3 lg:block">
            <div className="hud-card sticky top-24 space-y-4 rounded-2xl p-5">
              <div className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-cyan-300">
                <ListTree className="h-4 w-4" />
                ON THIS PAGE
              </div>
              <nav className="space-y-2 text-xs">
                {note.toc.length === 0 ? (
                  <p className="text-slate-500">无二级标题目录</p>
                ) : (
                  note.toc.map((item) => (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      className={`block leading-relaxed text-slate-400 transition hover:text-cyan-200 ${
                        item.level === 3 ? 'pl-3 text-[11px]' : 'font-medium'
                      }`}
                    >
                      {item.text}
                    </a>
                  ))
                )}
              </nav>
            </div>
          </aside>
        </div>

        {/* Related Notes */}
        {related.length > 0 && (
          <div className="mt-12 space-y-4">
            <h2 className="font-mono text-xs tracking-widest text-violet-400">
              LINKED KNOWLEDGE // 相关联结笔记
            </h2>
            <div className="grid gap-4 md:grid-cols-3">
              {related.map((r) => (
                <Link
                  key={r.slug}
                  to={`/notes/${r.slug}`}
                  className="hud-card hud-card-hover rounded-2xl p-5"
                >
                  <div className="font-mono text-[11px] text-slate-500">{r.date}</div>
                  <div className="mt-1.5 text-sm font-bold text-white">{r.title}</div>
                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-400">{r.summary}</p>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
