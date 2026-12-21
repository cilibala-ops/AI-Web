import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Clock,
  Cpu,
  FolderKanban,
  MapPin,
  Network,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  api,
  formatCurrencyCompact,
  type FundsDashboard,
  type NoteMeta,
  type ProjectMeta,
  type SiteConfig,
} from '../lib/api';
import { TiltProjectCard } from '../components/projects/TiltProjectCard';

const ObservatoryScene = lazy(() => import('../components/three/ObservatoryScene'));

export function HomePage({ site }: { site: SiteConfig | null }) {
  const [fundsData, setFundsData] = useState<FundsDashboard | null>(null);
  const [notes, setNotes] = useState<NoteMeta[]>([]);
  const [projects, setProjects] = useState<ProjectMeta[]>([]);

  useEffect(() => {
    api.getFunds(false).then(setFundsData).catch(() => {});
    api.getNotes().then((res) => setNotes(res.notes)).catch(() => {});
    api.getProjects().then((res) => setProjects(res.projects)).catch(() => {});
  }, []);

  const topPurchasable = (fundsData?.funds || [])
    .filter((f) => f.status !== 'suspended')
    .slice(0, 4);

  return (
    <div className="space-y-24">
      {/* HERO: 3D Cyber Observatory */}
      <section className="relative overflow-hidden pt-28 pb-10 sm:pt-32">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 space-y-6 lg:col-span-7"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3.5 py-1.5 font-mono text-xs text-cyan-200">
              <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
              <span>{site?.tagline || 'PERSONAL DIGITAL OBSERVATORY'}</span>
              <span className="text-slate-500">/</span>
              <span className="text-emerald-300">{site?.status || '在线运行中'}</span>
            </div>

            <h1 className="text-3xl font-bold leading-[1.18] tracking-tight text-white sm:text-5xl">
              {site?.heroTitle ||
                '把代码、资本信号与长期思考，装进同一座星穹驾驶舱。'}
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-slate-300/90 sm:text-lg">
              {site?.heroDesc ||
                '实时追踪纳斯达克100与标普500场外 QDII 基金限购额度，沉淀可联结的知识星图，并陈列我亲手打磨的创意交互作品。'}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/funds"
                className="group inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 px-5 py-3 text-sm font-semibold text-slate-950 shadow-[0_0_30px_rgba(34,211,238,0.3)] transition hover:brightness-110"
              >
                <Activity className="h-4 w-4" />
                打开 QDII 限购雷达
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link
                to="/notes"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-medium text-slate-100 backdrop-blur transition hover:border-cyan-400/40 hover:bg-cyan-400/10"
              >
                <Network className="h-4 w-4 text-violet-300" />
                漫游知识星图
              </Link>
              <Link
                to="/projects"
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 py-3 text-sm font-medium text-slate-300 transition hover:border-white/25 hover:text-white"
              >
                <FolderKanban className="h-4 w-4" />
                作品展厅
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-2 font-mono text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-cyan-400" />
                {site?.location || 'Shanghai · UTC+8'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-amber-400" />
                Go + SQLite 后端 · 2C2G 低内存架构
              </span>
            </div>
          </motion.div>

          {/* 3D Interactive Stellar Core */}
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
            className="relative h-[340px] sm:h-[420px] lg:col-span-5 lg:h-[460px]"
          >
            <div className="pointer-events-none absolute inset-6 rounded-full bg-cyan-500/10 blur-3xl" />
            <Suspense
              fallback={
                <div className="flex h-full w-full items-center justify-center">
                  <div className="h-40 w-40 animate-pulse rounded-full border border-cyan-400/30 bg-cyan-400/10 blur-md" />
                </div>
              }
            >
              <ObservatoryScene />
            </Suspense>
            <div className="pointer-events-none absolute bottom-3 right-3 rounded-lg border border-white/10 bg-slate-950/75 px-2.5 py-1 font-mono text-[10px] text-slate-400 backdrop-blur">
              3D INTERACTIVE · 移动光标触发星核视差
            </div>
          </motion.div>
        </div>
      </section>

      {/* LIVE QDII QUOTA RADAR TICKER */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="hud-card relative overflow-hidden rounded-2xl p-5 sm:p-6">
          <div className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full bg-amber-500/10 blur-3xl" />
          <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-400/10 text-amber-300">
                <TrendingUp className="h-5 w-5" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-white">
                    美股场外 QDII 限购实时遥测
                  </h2>
                  <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                    LIVE
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  纳斯达克100 & 标普500 场外联接基金申购状态与单日限额速览
                </p>
              </div>
            </div>

            <Link
              to="/funds"
              className="inline-flex items-center gap-1.5 self-start rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/20 sm:self-auto"
            >
              进入完整筛选雷达
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-4">
              <div className="text-xs text-slate-400">当前可申购 / 监控总数</div>
              <div className="mt-1.5 flex items-baseline gap-1.5 font-mono text-2xl font-bold tabular-nums text-white">
                <span className="text-emerald-400">
                  {fundsData ? fundsData.summary.purchasableCount : '--'}
                </span>
                <span className="text-sm text-slate-500">
                  / {fundsData ? fundsData.summary.totalFunds : '--'}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500">
                纳指可买 {fundsData?.summary.nasdaqPurchasable ?? '-'} · 标普可买{' '}
                {fundsData?.summary.sp500Purchasable ?? '-'}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-4">
              <div className="text-xs text-slate-400">今日理论单日可买总额</div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-amber-300">
                {fundsData
                  ? `${formatCurrencyCompact(fundsData.summary.totalDailyQuota)}${
                      fundsData.summary.hasUnlimited ? '+' : ''
                    }`
                  : '--'}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500">
                按当前可买基金各买满 1 次估算
              </div>
            </div>

            <div className="sm:col-span-2 rounded-xl border border-white/10 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>当前可上车标的 Top 4</span>
                <span className="font-mono text-[10px] text-slate-500">单日限额</span>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {topPurchasable.length === 0 ? (
                  <div className="col-span-2 py-2 text-xs text-slate-500">
                    {fundsData ? '当前监控池暂全部暂停申购，点击进入雷达添加更多标的' : '正在同步实时限购数据...'}
                  </div>
                ) : (
                  topPurchasable.map((f) => (
                    <Link
                      key={f.code}
                      to="/funds"
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-1.5 text-xs transition hover:border-cyan-400/35"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-200">{f.name}</div>
                        <div className="font-mono text-[10px] text-slate-500">{f.code}</div>
                      </div>
                      <span className="shrink-0 rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-300">
                        {f.status === 'open'
                          ? '不限额'
                          : formatCurrencyCompact(f.effectiveDailyLimit)}
                      </span>
                    </Link>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FEATURED PROJECTS */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <div className="font-mono text-xs tracking-widest text-cyan-400">
              01 // SELECTED WORKS
            </div>
            <h2 className="mt-1 text-2xl font-bold text-white sm:text-3xl">精选作品展厅</h2>
          </div>
          <Link
            to="/projects"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-cyan-300"
          >
            查看全部作品
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          {projects.slice(0, 3).map((p) => (
            <TiltProjectCard key={p.slug} project={p} />
          ))}
        </div>
      </section>

      {/* LATEST KNOWLEDGE NOTES & ABOUT TIMELINE */}
      <section className="mx-auto grid max-w-6xl gap-8 px-4 sm:px-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <div className="flex items-end justify-between">
            <div>
              <div className="font-mono text-xs tracking-widest text-violet-400">
                02 // KNOWLEDGE VAULT
              </div>
              <h2 className="mt-1 text-2xl font-bold text-white">最新沉淀笔记</h2>
            </div>
            <Link
              to="/notes"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-cyan-300"
            >
              打开知识星图
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="space-y-3">
            {notes.slice(0, 4).map((note) => (
              <Link
                key={note.slug}
                to={`/notes/${note.slug}`}
                className="hud-card hud-card-hover block rounded-2xl p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="rounded-full border border-violet-400/30 bg-violet-400/10 px-2.5 py-0.5 font-medium text-violet-200">
                    {note.category}
                  </span>
                  <span className="flex items-center gap-3 font-mono text-slate-500">
                    <span>{note.date}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {note.readingTime} min
                    </span>
                  </span>
                </div>
                <h3 className="mt-2.5 text-base font-bold text-white">{note.title}</h3>
                <p className="mt-1.5 line-clamp-2 text-sm text-slate-400">{note.summary}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {note.tags.map((t) => (
                    <span
                      key={t}
                      className="font-mono text-[11px] text-cyan-300/80"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* ABOUT & TIMELINE */}
        <div className="space-y-5 lg:col-span-5">
          <div>
            <div className="font-mono text-xs tracking-widest text-amber-400">
              03 // ABOUT OBSERVER
            </div>
            <h2 className="mt-1 text-2xl font-bold text-white">关于我与轨迹</h2>
          </div>

          <div className="hud-card space-y-5 rounded-2xl p-6">
            <div>
              <div className="flex items-center gap-2 text-base font-bold text-white">
                <BookOpen className="h-4 w-4 text-cyan-400" />
                {site?.ownerName || 'Yellven'}
              </div>
              <p className="mt-1 text-xs font-medium text-cyan-300/90">
                {site?.role || '全栈工程师 / 创意技术探索者'}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                {site?.bio}
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 border-t border-white/10 pt-4">
              {(site?.skills || []).map((skill) => (
                <span
                  key={skill}
                  className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-xs text-slate-200"
                >
                  {skill}
                </span>
              ))}
            </div>

            <div className="space-y-4 border-t border-white/10 pt-4">
              {(site?.timeline || []).map((item) => (
                <div key={item.period} className="relative pl-4">
                  <span className="absolute left-0 top-1.5 h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
                  <div className="font-mono text-[11px] text-slate-500">{item.period}</div>
                  <div className="text-sm font-semibold text-white">
                    {item.role} · <span className="text-cyan-300">{item.org}</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
