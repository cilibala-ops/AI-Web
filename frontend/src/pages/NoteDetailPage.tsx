import { ArrowLeft, Heart } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FloatingToc, type TocItem, useSectionScrollSpy } from '../components/layout/FloatingToc';
import { Skeleton, setReadingProgress } from '../components/layout/MotionPrimitives';
import {
  api,
  hasLiked,
  type NoteDetail,
  type NoteMeta,
  recordLike,
  recordViewOnce,
} from '../lib/api';
import { loadMarkdownRenderer, noteDetailIntent, notesIntent } from '../lib/routePrefetch';

const MarkdownRenderer = lazy(loadMarkdownRenderer);

export function NoteDetailPage() {
  const { slug = '' } = useParams();
  return <NotePageContent key={slug} slug={slug} />;
}

function NotePageContent({ slug }: { slug: string }) {
  const cached = api.readCachedNote(slug);
  const [note, setNote] = useState<NoteDetail | null>(() => cached?.note ?? null);
  const [related, setRelated] = useState<NoteMeta[]>(() => cached?.related ?? []);
  const [loading, setLoading] = useState(() => !cached);
  const [liked, setLiked] = useState(() =>
    cached ? hasLiked('note', slug, cached.note.metricId) : false
  );
  const tocItems = useMemo<TocItem[]>(
    () =>
      (note?.toc ?? []).map((item) => ({
        key: item.id,
        targetId: item.id,
        label: item.text,
        level: item.level === 3 ? 3 : 2,
      })),
    [note?.toc]
  );
  const {
    activeKey: activeHeading,
    showBackTop,
    scrollToKey: scrollToHeading,
    scrollToTop,
  } = useSectionScrollSpy(tocItems, { enabled: tocItems.length >= 2 });

  useEffect(() => {
    let cancelled = false;
    window.scrollTo({ top: 0 });
    api
      .getNote(slug, { silent: Boolean(cached) })
      .then((res) => {
        if (cancelled) return;
        setNote(res.note);
        setRelated(res.related);
        setLiked(hasLiked('note', slug, res.note.metricId));
        recordViewOnce('note', slug, res.note.metricId).then((counts) => {
          if (cancelled || !counts) return;
          setNote(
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
        if (!cancelled) setNote(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (!note) {
      setReadingProgress(null);
      return;
    }
    let rafId = 0;
    const measure = () => {
      rafId = 0;
      const h = document.documentElement;
      const total = h.scrollHeight - h.clientHeight;
      const top = window.scrollY || h.scrollTop;
      setReadingProgress(total > 0 ? Math.min(100, Math.max(0, (top / total) * 100)) : 0);
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      setReadingProgress(null);
    };
  }, [note]);

  const handleLike = async () => {
    if (!note || liked) return;
    setLiked(true);
    try {
      const m = await recordLike('note', note.slug, note.metricId);
      setNote((cur) =>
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
      <div className="mx-auto max-w-[1280px] border-x border-line-subtle px-6 py-24 text-center">
        <p className="text-sm text-ink-muted">未找到该篇笔记。</p>
        <Link to="/notes" className="mt-4 inline-block font-mono text-xs text-ink underline">
          ← 返回笔记归档
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      <div className="border-b border-line px-6 py-4 sm:px-10">
        <Link
          to="/notes"
          {...notesIntent}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回笔记列表
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12">
        <article className="min-w-0 px-6 py-10 sm:px-10 lg:col-span-9 lg:border-r lg:border-line lg:py-14">
          <div className="min-w-0 max-w-[70ch]">
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-ink-dim">
              <span className="border border-line px-2 py-0.5 text-ink-2">{note.category}</span>
              <span>{note.date}</span>
              <span>约 {note.readingTime} 分钟读完</span>
              <span>{note.views} 次阅读</span>
            </div>

            <h1 className="mt-5 break-words text-2xl font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-4xl">
              {note.title}
            </h1>

            {note.summary && (
              <p className="mt-5 break-words border-l-2 border-accent pl-4 text-sm leading-relaxed text-ink-muted">
                {note.summary}
              </p>
            )}

            <div className="mt-5 flex flex-wrap gap-2">
              {note.tags.map((t) => (
                <span key={t} className="font-mono text-xs text-ink-dim">
                  #{t}
                </span>
              ))}
            </div>

            <div className="mt-10 border-t border-line pt-8">
              <Suspense
                fallback={
                  <div className="space-y-3">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-11/12" />
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-32 w-full" />
                  </div>
                }
              >
                <MarkdownRenderer content={note.content} />
              </Suspense>
            </div>

            <div className="mt-12 flex items-center justify-between border-t border-line pt-6">
              <span className="font-mono text-xs text-ink-dim">全文完</span>
              <button
                type="button"
                onClick={handleLike}
                className={`inline-flex items-center gap-2 border px-4 py-2 font-mono text-xs transition-colors ${
                  liked
                    ? 'border-accent bg-accent font-semibold text-accent-ink'
                    : 'border-line-strong text-ink-2 hover:border-accent hover:text-ink'
                }`}
              >
                <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} />
                点赞 ({note.likes})
              </button>
            </div>
          </div>
        </article>

        <aside className="hidden lg:col-span-3 lg:block">
          <div className="sticky top-20 p-8">
            <div className="font-mono text-xs uppercase tracking-[0.2em] text-ink-dim">
              文章目录
            </div>
            <nav className="mt-4 space-y-2.5 border-l border-line pl-4 text-xs">
              {note.toc.length === 0 ? (
                <p className="text-ink-faint">—</p>
              ) : (
                note.toc.map((item) => {
                  const isActive = tocItems.length >= 2 && item.id === activeHeading;
                  return (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      aria-current={isActive ? 'location' : undefined}
                      onClick={(e) => {
                        if (tocItems.length >= 2) {
                          e.preventDefault();
                          scrollToHeading(item.id);
                        }
                      }}
                      className={`block leading-relaxed transition-colors hover:text-accent ${
                        item.level === 3 ? 'pl-3 text-xs' : ''
                      } ${
                        isActive
                          ? 'font-medium text-accent'
                          : item.level === 3
                            ? 'text-ink-dim'
                            : 'text-ink-muted'
                      }`}
                    >
                      {item.text}
                    </a>
                  );
                })
              )}
            </nav>
          </div>
        </aside>
      </div>

      {related.length > 0 && (
        <div className="border-t border-line">
          <div className="border-b border-line-subtle px-6 py-3.5 font-mono text-xs uppercase tracking-[0.18em] text-ink-dim sm:px-10">
            相关笔记推荐
          </div>
          <div className="grid grid-cols-1 divide-y divide-line-subtle md:grid-cols-3 md:divide-x md:divide-y-0">
            {related.map((r) => (
              <Link
                key={r.slug}
                to={`/notes/${r.slug}`}
                {...noteDetailIntent(r.slug)}
                className="block min-w-0 p-6 transition-colors hover:bg-surface-hover sm:px-8"
              >
                <div className="font-mono text-xs text-ink-dim">{r.date}</div>
                <div className="mt-2 text-sm font-medium text-ink">{r.title}</div>
                <p className="mt-1.5 line-clamp-2 text-xs text-ink-muted">{r.summary}</p>
              </Link>
            ))}
          </div>
        </div>
      )}

      {tocItems.length >= 2 && (
        <FloatingToc
          items={tocItems}
          ariaLabel="文章目录"
          hideAboveLg
          activeKey={activeHeading}
          showBackTop={showBackTop}
          onSelect={scrollToHeading}
          onScrollTop={scrollToTop}
        />
      )}
    </div>
  );
}
