import { ArrowUpRight, Search, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Skeleton } from '../components/layout/MotionPrimitives';
import { KnowledgeGraph } from '../components/notes/KnowledgeGraph';
import { api, type KnowledgeGraph as GraphData, type NoteMeta } from '../lib/api';
import { noteDetailIntent } from '../lib/routePrefetch';
import { isWormholeTheme, useTheme } from '../lib/theme';

export function NotesPage() {
  const navigate = useNavigate();
  const { themeId } = useTheme();
  const cachedNotes = api.readCachedNotes();
  const [notes, setNotes] = useState<NoteMeta[]>(() => cachedNotes?.notes ?? []);
  const [graph, setGraph] = useState<GraphData>(
    () => cachedNotes?.graph ?? { nodes: [], edges: [] }
  );
  const [loading, setLoading] = useState(() => !cachedNotes);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [viewMode, setViewMode] = useState<'both' | 'graph' | 'list'>('both');
  const [category, setCategory] = useState('全部');
  const [selectedTag, setSelectedTag] = useState('');
  const [query, setQuery] = useState('');
  const segRef = useRef<HTMLDivElement>(null);
  const [segPill, setSegPill] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  useLayoutEffect(() => {
    if (!isWormholeTheme(themeId)) {
      setSegPill((prev) => (prev.ready ? { left: 0, width: 0, ready: false } : prev));
      return;
    }
    const container = segRef.current;
    if (!container) return;

    const sync = () => {
      const active = container.querySelector<HTMLElement>('button[aria-pressed="true"]');
      if (!active) return;
      setSegPill({ left: active.offsetLeft, width: active.offsetWidth, ready: true });
    };

    sync();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    ro?.observe(container);
    return () => ro?.disconnect();
  }, [themeId, viewMode]);

  useEffect(() => {
    let alive = true;
    setError('');
    if (retryCount > 0 && !notes.length) setLoading(true);
    api
      .getNotes({ silent: Boolean(cachedNotes) && retryCount === 0, force: retryCount > 0 })
      .then((res) => {
        if (!alive) return;
        setNotes(res.notes);
        setGraph(res.graph);
      })
      .catch((err) => {
        if (!alive || notes.length > 0) return;
        setError(err instanceof Error ? err.message : '笔记列表加载失败');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [retryCount]);

  const categories = useMemo(() => {
    const set = new Set<string>(['全部']);
    notes.forEach((n) => set.add(n.category));
    return Array.from(set);
  }, [notes]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    notes.forEach((n) => n.tags.forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [notes]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((n) => {
      if (category !== '全部' && n.category !== category) return false;
      if (selectedTag && !n.tags.includes(selectedTag)) return false;
      if (q) {
        const hay = `${n.title} ${n.summary} ${n.category} ${n.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notes, category, selectedTag, query]);

  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 border-b border-line px-6 py-10 sm:flex-row sm:items-end sm:px-10">
        <div>
          <div className="font-mono text-xs uppercase tracking-[0.18em] text-ink-dim">
            写作与知识星图
          </div>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
            笔记与知识沉淀
          </h1>
          <p className="mt-2 text-xs text-ink-muted">
            本地 Markdown 热加载归档，通过关系图谱与标签串联不同主题。
          </p>
        </div>

        <div
          ref={segRef}
          className="wormhole-segmented relative inline-flex border border-line text-xs"
        >
          {isWormholeTheme(themeId) && (
            <span
              aria-hidden="true"
              className="wormhole-segmented-pill"
              data-ready={segPill.ready ? 'true' : 'false'}
              style={{
                transform: `translate3d(${segPill.left}px, 0, 0)`,
                width: `${segPill.width}px`,
              }}
            />
          )}
          {(
            [
              ['both', '图谱 + 列表'],
              ['graph', '仅图谱'],
              ['list', '仅列表'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={viewMode === mode}
              onClick={() => setViewMode(mode)}
              className={`relative z-[1] px-3.5 py-2 transition-colors ${
                viewMode === mode
                  ? 'bg-accent font-semibold text-accent-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Knowledge Graph */}
      {(viewMode === 'both' || viewMode === 'graph') && (
        <div className="border-b border-line p-6 sm:p-10">
          {loading ? (
            <Skeleton className="h-[400px] w-full sm:h-[440px]" />
          ) : (
            <div className="animate-fade-up">
              <KnowledgeGraph
                graph={graph}
                notes={notes}
                activeCategory={category}
                activeTag={selectedTag}
                onSelectNote={(slug) => navigate(`/notes/${slug}`)}
                onSelectTag={(tag) => setSelectedTag((cur) => (cur === tag ? '' : tag))}
                onSelectCategory={(cat) => setCategory(cat)}
              />
            </div>
          )}
        </div>
      )}

      {/* Filters & Editorial List */}
      {(viewMode === 'both' || viewMode === 'list') && (
        <>
          <div className="space-y-3 border-b border-line bg-surface px-6 py-4 sm:px-10">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-3 py-1.5 text-xs transition-colors ${
                      category === cat
                        ? 'bg-accent font-semibold text-accent-ink'
                        : 'border border-line text-ink-muted hover:text-ink'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="检索标题、摘要或标签..."
                  className="w-full border border-line bg-bg py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-line-subtle pt-3">
              <span className="mr-1 font-mono text-xs uppercase tracking-wider text-ink-faint">
                标签：
              </span>
              {allTags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag((cur) => (cur === tag ? '' : tag))}
                  className={`px-2 py-0.5 font-mono text-xs transition-colors ${
                    selectedTag === tag
                      ? 'bg-accent font-semibold text-accent-ink'
                      : 'border border-line text-ink-muted hover:border-line-strong hover:text-ink'
                  }`}
                >
                  #{tag} <span className="opacity-50">{count}</span>
                </button>
              ))}
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => setSelectedTag('')}
                  className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 text-xs text-ink-body hover:text-ink"
                >
                  <X className="h-3 w-3" />
                  清除
                </button>
              )}
            </div>
          </div>

          {error && notes.length === 0 && !loading && (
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

          <div className="divide-y divide-line-subtle">
            {loading
              ? [0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="grid grid-cols-1 gap-4 px-6 py-6 sm:px-10 md:grid-cols-12"
                  >
                    <Skeleton className="h-4 w-24 md:col-span-2" />
                    <div className="space-y-2 md:col-span-7">
                      <Skeleton className="h-5 w-3/4" />
                      <Skeleton className="h-3.5 w-full" />
                    </div>
                    <Skeleton className="ml-auto h-3.5 w-24 md:col-span-3" />
                  </div>
                ))
              : filtered.map((note, idx) => (
                  <Link
                    key={note.slug}
                    to={`/notes/${note.slug}`}
                    {...noteDetailIntent(note.slug)}
                    style={{ animationDelay: `${Math.min(idx, 8) * 40}ms` }}
                    className="animate-fade-up group grid grid-cols-1 gap-4 px-6 py-6 transition-colors hover:bg-surface-hover sm:px-10 md:grid-cols-12 md:items-start"
                  >
                    <div className="font-mono text-xs text-ink-dim md:col-span-2">
                      <div>{note.date}</div>
                      <div className="mt-1 text-xs text-ink-faint">{note.category}</div>
                    </div>
                    <div className="min-w-0 md:col-span-7">
                      <h2 className="text-lg font-medium text-ink transition-transform duration-200 group-hover:translate-x-1">
                        {note.title}
                      </h2>
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-ink-muted">
                        {note.summary}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {note.tags.map((t) => (
                          <span key={t} className="font-mono text-xs text-ink-dim">
                            #{t}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-between font-mono text-xs tabular-nums text-ink-dim md:col-span-3 md:justify-end md:gap-4">
                      <span>约 {note.readingTime} 分钟</span>
                      <span>{note.views} 次阅读</span>
                      <ArrowUpRight className="h-4 w-4 text-ink-faint transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent" />
                    </div>
                  </Link>
                ))}
          </div>
        </>
      )}
    </div>
  );
}
