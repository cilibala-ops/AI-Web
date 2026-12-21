import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Search, X } from 'lucide-react';
import {
  api,
  readSWRCache,
  writeSWRCache,
  type KnowledgeGraph as GraphData,
  type NoteMeta,
} from '../lib/api';
import { KnowledgeGraph } from '../components/notes/KnowledgeGraph';
import { Skeleton } from '../components/layout/MotionPrimitives';

export function NotesPage() {
  const navigate = useNavigate();
  const cachedNotes = readSWRCache<{ notes: NoteMeta[]; graph: GraphData }>('notes');
  const [notes, setNotes] = useState<NoteMeta[]>(() => cachedNotes?.notes ?? []);
  const [graph, setGraph] = useState<GraphData>(
    () => cachedNotes?.graph ?? { nodes: [], edges: [] }
  );
  const [loading, setLoading] = useState(() => !cachedNotes);
  const [viewMode, setViewMode] = useState<'both' | 'graph' | 'list'>('both');
  const [category, setCategory] = useState('全部');
  const [selectedTag, setSelectedTag] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    api
      .getNotes()
      .then((res) => {
        setNotes(res.notes);
        setGraph(res.graph);
        writeSWRCache('notes', res);
      })
      .finally(() => setLoading(false));
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>(['全部']);
    notes.forEach((n) => set.add(n.category));
    return Array.from(set);
  }, [notes]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    notes.forEach((n) =>
      n.tags.forEach((t) => counts.set(t, (counts.get(t) || 0) + 1))
    );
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
    <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C]">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 border-b border-[#232323] px-6 py-10 sm:flex-row sm:items-end sm:px-10">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#6E6E6A]">
            WRITING & KNOWLEDGE GRAPH
          </div>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-[#F3F3EF] sm:text-4xl">
            笔记与知识沉淀
          </h1>
          <p className="mt-2 text-xs text-[#8A8A85]">
            本地 Markdown 热加载归档，通过关系图谱与标签串联不同主题。
          </p>
        </div>

        <div className="inline-flex border border-[#262626] text-xs">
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
              onClick={() => setViewMode(mode)}
              className={`px-3.5 py-2 transition-colors ${
                viewMode === mode
                  ? 'bg-[#F3F3EF] font-semibold text-[#080808]'
                  : 'text-[#8A8A85] hover:text-[#F3F3EF]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Monochrome Knowledge Graph */}
      {(viewMode === 'both' || viewMode === 'graph') && (
        <div className="border-b border-[#232323] p-6 sm:p-10">
          {loading ? (
            <Skeleton className="h-[400px] w-full sm:h-[440px]" />
          ) : (
            <div className="animate-fade-up">
              <KnowledgeGraph
                graph={graph}
                onSelectNote={(slug) => navigate(`/notes/${slug}`)}
                onSelectTag={(tag) => setSelectedTag((cur) => (cur === tag ? '' : tag))}
              />
            </div>
          )}
        </div>
      )}

      {/* Filters & Editorial List */}
      {(viewMode === 'both' || viewMode === 'list') && (
        <>
          <div className="space-y-3 border-b border-[#232323] bg-[#0B0B0B] px-6 py-4 sm:px-10">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-3 py-1.5 text-xs transition-colors ${
                      category === cat
                        ? 'bg-[#F3F3EF] font-semibold text-[#080808]'
                        : 'border border-[#262626] text-[#8A8A85] hover:text-[#F3F3EF]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#555550]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="检索标题、摘要或标签..."
                  className="w-full border border-[#262626] bg-[#080808] py-1.5 pl-8 pr-3 text-xs text-[#F3F3EF] placeholder:text-[#555550] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-[#1D1D1D] pt-3">
              <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-[#555550]">
                TAGS:
              </span>
              {allTags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag((cur) => (cur === tag ? '' : tag))}
                  className={`px-2 py-0.5 font-mono text-[11px] transition-colors ${
                    selectedTag === tag
                      ? 'bg-[#F3F3EF] font-semibold text-[#080808]'
                      : 'border border-[#232323] text-[#8A8A85] hover:border-[#555] hover:text-[#F3F3EF]'
                  }`}
                >
                  #{tag} <span className="opacity-50">{count}</span>
                </button>
              ))}
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => setSelectedTag('')}
                  className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[#A3A39E] hover:text-[#F3F3EF]"
                >
                  <X className="h-3 w-3" />
                  清除
                </button>
              )}
            </div>
          </div>

          <div className="divide-y divide-[#1D1D1D]">
            {loading
              ? [0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="grid gap-4 px-6 py-6 sm:px-10 md:grid-cols-12"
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
                    style={{ animationDelay: `${Math.min(idx, 8) * 40}ms` }}
                    className="animate-fade-up group grid gap-4 px-6 py-6 transition-colors hover:bg-[#101010] sm:px-10 md:grid-cols-12 md:items-start"
                  >
                <div className="font-mono text-xs text-[#6E6E6A] md:col-span-2">
                  <div>{note.date}</div>
                  <div className="mt-1 text-[11px] text-[#555550]">{note.category}</div>
                </div>
                <div className="md:col-span-7">
                  <h2 className="text-lg font-medium text-[#F3F3EF] transition-transform duration-200 group-hover:translate-x-1">
                    {note.title}
                  </h2>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#8A8A85]">
                    {note.summary}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {note.tags.map((t) => (
                      <span key={t} className="font-mono text-[11px] text-[#6E6E6A]">
                        #{t}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-[#6E6E6A] md:col-span-3 md:justify-end md:gap-4">
                  <span>{note.readingTime} min</span>
                  <span>{note.views} reads</span>
                    <ArrowUpRight className="h-4 w-4 text-[#555550] transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#F3F3EF]" />
                  </div>
                </Link>
              ))}
          </div>
        </>
      )}
    </div>
  );
}
