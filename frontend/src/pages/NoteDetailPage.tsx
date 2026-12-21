import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Heart } from 'lucide-react';
import { api, type NoteDetail, type NoteMeta } from '../lib/api';
import { MarkdownRenderer } from '../components/notes/MarkdownRenderer';
import { Skeleton } from '../components/layout/MotionPrimitives';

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
      <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C]">
        <div className="border-b border-[#232323] px-6 py-4 sm:px-10">
          <Skeleton className="h-3.5 w-28" />
        </div>
        <div className="max-w-[70ch] space-y-5 px-6 py-12 sm:px-10">
          <Skeleton className="h-3.5 w-48" />
          <Skeleton className="h-10 w-5/6" />
          <Skeleton className="h-16 w-full" />
          <div className="space-y-3 pt-6">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-32 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (!note) {
    return (
      <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C] px-6 py-24 text-center">
        <p className="text-sm text-[#8A8A85]">未找到该篇笔记。</p>
        <Link to="/notes" className="mt-4 inline-block font-mono text-xs text-[#F3F3EF] underline">
          ← 返回笔记归档
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="fixed inset-x-0 top-14 z-40 h-[1px] bg-transparent">
        <div
          className="h-full bg-[#F3F3EF] transition-[width] duration-75"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C]">
        <div className="border-b border-[#232323] px-6 py-4 sm:px-10">
          <Link
            to="/notes"
            className="inline-flex items-center gap-1.5 font-mono text-xs text-[#8A8A85] transition-colors hover:text-[#F3F3EF]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            BACK TO NOTES
          </Link>
        </div>

        <div className="grid lg:grid-cols-12">
          <article className="px-6 py-10 sm:px-10 lg:col-span-9 lg:border-r lg:border-[#232323] lg:py-14">
            <div className="max-w-[70ch]">
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#6E6E6A]">
                <span className="border border-[#2A2A2A] px-2 py-0.5 text-[#D6D6D0]">
                  {note.category}
                </span>
                <span>{note.date}</span>
                <span>{note.readingTime} MIN READ</span>
                <span>{note.views} VIEWS</span>
              </div>

              <h1 className="mt-5 text-2xl font-semibold leading-tight tracking-[-0.03em] text-[#F3F3EF] sm:text-4xl">
                {note.title}
              </h1>

              {note.summary && (
                <p className="mt-5 border-l-2 border-[#3A3A3A] pl-4 text-sm leading-relaxed text-[#9A9A94]">
                  {note.summary}
                </p>
              )}

              <div className="mt-5 flex flex-wrap gap-2">
                {note.tags.map((t) => (
                  <span key={t} className="font-mono text-xs text-[#777772]">
                    #{t}
                  </span>
                ))}
              </div>

              <div className="mt-10 border-t border-[#232323] pt-8">
                <MarkdownRenderer content={note.content} />
              </div>

              <div className="mt-12 flex items-center justify-between border-t border-[#232323] pt-6">
                <span className="font-mono text-xs text-[#6E6E6A]">END OF NOTE</span>
                <button
                  type="button"
                  onClick={handleLike}
                  className={`inline-flex items-center gap-2 border px-4 py-2 font-mono text-xs transition-colors ${
                    liked
                      ? 'border-[#F3F3EF] bg-[#F3F3EF] font-semibold text-[#080808]'
                      : 'border-[#2D2D2D] text-[#D6D6D0] hover:border-[#F3F3EF]'
                  }`}
                >
                  <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} />
                  LIKE ({note.likes})
                </button>
              </div>
            </div>
          </article>

          <aside className="hidden lg:col-span-3 lg:block">
            <div className="sticky top-20 p-8">
              <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#6E6E6A]">
                CONTENTS
              </div>
              <nav className="mt-4 space-y-2.5 border-l border-[#232323] pl-4 text-xs">
                {note.toc.length === 0 ? (
                  <p className="text-[#555550]">—</p>
                ) : (
                  note.toc.map((item) => (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      className={`block leading-relaxed text-[#8A8A85] transition-colors hover:text-[#F3F3EF] ${
                        item.level === 3 ? 'pl-3 text-[11px] text-[#6E6E6A]' : ''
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

        {related.length > 0 && (
          <div className="border-t border-[#232323]">
            <div className="border-b border-[#1D1D1D] px-6 py-3.5 font-mono text-[11px] uppercase tracking-[0.18em] text-[#6E6E6A] sm:px-10">
              RELATED NOTES
            </div>
            <div className="grid divide-y divide-[#1D1D1D] md:grid-cols-3 md:divide-x md:divide-y-0">
              {related.map((r) => (
                <Link
                  key={r.slug}
                  to={`/notes/${r.slug}`}
                  className="block p-6 transition-colors hover:bg-[#101010] sm:px-8"
                >
                  <div className="font-mono text-[11px] text-[#6E6E6A]">{r.date}</div>
                  <div className="mt-2 text-sm font-medium text-[#F3F3EF]">{r.title}</div>
                  <p className="mt-1.5 line-clamp-2 text-xs text-[#8A8A85]">{r.summary}</p>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
