import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, Eye, Heart, LayoutList, Network, Search, X } from 'lucide-react';
import { api, type KnowledgeGraph as GraphData, type NoteMeta } from '../lib/api';
import { KnowledgeGraph } from '../components/notes/KnowledgeGraph';

export function NotesPage() {
  const navigate = useNavigate();
  const [notes, setNotes] = useState<NoteMeta[]>([]);
  const [graph, setGraph] = useState<GraphData>({ nodes: [], edges: [] });
  const [loading, setLoading] = useState(true);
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
    <div className="mx-auto max-w-6xl space-y-8 px-4 pt-28 pb-12 sm:px-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="inline-flex items-center gap-2 font-mono text-xs tracking-widest text-violet-400">
            <Network className="h-3.5 w-3.5" />
            KNOWLEDGE VAULT // 知识沉淀与星图网络
          </div>
          <h1 className="mt-1.5 text-3xl font-bold text-white sm:text-4xl">知识星图与深度笔记</h1>
          <p className="mt-2 text-sm text-slate-400">
            服务端实时扫描 Markdown 笔记目录，支持拖拽式关系星图探索与多标签瞬时检索。
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-white/15 bg-white/5 p-1 text-xs">
          {(
            [
              ['both', '全景模式', Network],
              ['graph', '纯星图', Network],
              ['list', '纯列表', LayoutList],
            ] as const
          ).map(([mode, label, Icon]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setViewMode(mode)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                viewMode === mode
                  ? 'bg-violet-400/20 text-violet-200 ring-1 ring-violet-400/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Knowledge Graph */}
      {(viewMode === 'both' || viewMode === 'graph') && !loading && (
        <KnowledgeGraph
          graph={graph}
          onSelectNote={(slug) => navigate(`/notes/${slug}`)}
          onSelectTag={(tag) => setSelectedTag((cur) => (cur === tag ? '' : tag))}
        />
      )}

      {/* Search & Filter Bar */}
      {(viewMode === 'both' || viewMode === 'list') && (
        <>
          <div className="hud-card space-y-3 rounded-2xl p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                      category === cat
                        ? 'bg-cyan-400 text-slate-950 font-semibold'
                        : 'border border-white/10 bg-white/5 text-slate-300 hover:border-cyan-400/35'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="检索标题、摘要或标签..."
                  className="w-full rounded-xl border border-white/15 bg-slate-950/75 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-3">
              <span className="mr-1 font-mono text-[11px] text-slate-500">TAGS:</span>
              {allTags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag((cur) => (cur === tag ? '' : tag))}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-[11px] transition ${
                    selectedTag === tag
                      ? 'bg-violet-400/25 text-violet-100 ring-1 ring-violet-400/50'
                      : 'bg-white/[0.04] text-slate-400 hover:text-cyan-200'
                  }`}
                >
                  #{tag}
                  <span className="opacity-50">{count}</span>
                </button>
              ))}
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => setSelectedTag('')}
                  className="ml-1 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10"
                >
                  <X className="h-3 w-3" />
                  清除标签
                </button>
              )}
            </div>
          </div>

          {/* Note Cards Grid */}
          <div className="grid gap-4 md:grid-cols-2">
            {filtered.map((note) => (
              <Link
                key={note.slug}
                to={`/notes/${note.slug}`}
                className="hud-card hud-card-hover flex flex-col justify-between rounded-2xl p-6"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="rounded-full border border-violet-400/30 bg-violet-400/10 px-2.5 py-0.5 font-medium text-violet-200">
                      {note.category}
                    </span>
                    <span className="font-mono text-slate-500">{note.date}</span>
                  </div>
                  <h2 className="mt-3 text-lg font-bold text-white">{note.title}</h2>
                  <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-400">
                    {note.summary}
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
                  <div className="flex flex-wrap gap-1.5">
                    {note.tags.map((t) => (
                      <span key={t} className="font-mono text-[11px] text-cyan-300/80">
                        #{t}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {note.readingTime}m
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3 w-3" />
                      {note.views}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Heart className="h-3 w-3" />
                      {note.likes}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
