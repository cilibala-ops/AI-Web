import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import {
  api,
  formatCurrencyCompact,
  type FundsDashboard,
  type NoteMeta,
  type ProjectMeta,
  type SiteConfig,
} from '../lib/api';
import { MonochromeField } from '../components/three/MonochromeField';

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
    <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C]">
      {/* HERO: Asymmetric Architectural Split + Bespoke GLSL Monochrome Field */}
      <section className="grid border-b border-[#232323] lg:grid-cols-12">
        <div className="flex flex-col justify-between p-6 sm:p-10 lg:col-span-7 lg:border-r lg:border-[#232323] lg:p-14">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#6E6E6A]">
              {site?.role || 'SOFTWARE ENGINEER · INDEPENDENT'}
            </div>

            <motion.h1
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="mt-6 text-4xl font-semibold leading-[1.08] tracking-[-0.035em] text-[#F3F3EF] sm:text-5xl lg:text-[3.5rem]"
            >
              {site?.heroTitle || '工程、市场数据与长期笔记。'}
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              className="mt-6 max-w-xl text-sm leading-[1.85] text-[#9A9A94] sm:text-base"
            >
              {site?.heroDesc}
            </motion.p>
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-3 pt-6">
            <Link
              to="/funds"
              className="group inline-flex items-center gap-2 bg-[#F3F3EF] px-5 py-2.5 text-xs font-semibold tracking-wide text-[#080808] transition-opacity hover:opacity-90"
            >
              <span>查看 QDII 限购监控</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              to="/notes"
              className="inline-flex items-center gap-2 border border-[#2D2D2D] px-5 py-2.5 text-xs font-medium text-[#D6D6D0] transition-colors hover:border-[#F3F3EF] hover:text-[#F3F3EF]"
            >
              阅读笔记归档
            </Link>
            <Link
              to="/projects"
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs text-[#8A8A85] transition-colors hover:text-[#F3F3EF]"
            >
              作品集 ↗
            </Link>
          </div>
        </div>

        {/* Interactive Monochrome Topographic Shader Field */}
        <div className="relative h-[300px] border-t border-[#232323] sm:h-[380px] lg:col-span-5 lg:h-auto lg:min-h-[460px] lg:border-t-0">
          <MonochromeField />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between border-t border-[#1D1D1D] bg-[#080808]/80 px-4 py-2 font-mono text-[10px] tracking-wider text-[#6E6E6A]">
            <span>FIG.01 — INTERACTIVE CONTOUR</span>
            <span>MOVE POINTER</span>
          </div>
        </div>
      </section>

      {/* LIVE QDII QUOTA STRIP — Minimal Financial Terminal Style */}
      <section className="border-b border-[#232323]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D1D1D] px-6 py-3.5 sm:px-10">
          <div className="flex items-center gap-3">
            <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#6E6E6A]">
              01 / QDII QUOTA MONITOR
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span className="font-mono text-[11px] text-[#8A8A85]">
              纳斯达克 100 · 标普 500 场外限购实时概览
            </span>
          </div>
          <Link
            to="/funds"
            className="inline-flex items-center gap-1 font-mono text-[11px] text-[#F3F3EF] underline decoration-[#444] underline-offset-4 transition-colors hover:decoration-[#F3F3EF]"
          >
            打开完整筛选终端
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="grid divide-y divide-[#1D1D1D] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          <div className="p-6 sm:px-8">
            <div className="font-mono text-[11px] text-[#6E6E6A]">可申购 / 监控池</div>
            <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#F3F3EF]">
              <span className="text-emerald-400">
                {fundsData ? fundsData.summary.purchasableCount : '--'}
              </span>
              <span className="text-base text-[#555550]">
                {' '}
                / {fundsData ? fundsData.summary.totalFunds : '--'}
              </span>
            </div>
            <div className="mt-1.5 font-mono text-[11px] text-[#6E6E6A]">
              纳指可买 {fundsData?.summary.nasdaqPurchasable ?? '-'} · 标普可买{' '}
              {fundsData?.summary.sp500Purchasable ?? '-'}
            </div>
          </div>

          <div className="p-6 sm:px-8">
            <div className="font-mono text-[11px] text-[#6E6E6A]">今日理论可买总额</div>
            <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-[#F3F3EF]">
              {fundsData
                ? `${formatCurrencyCompact(fundsData.summary.totalDailyQuota)}${
                    fundsData.summary.hasUnlimited ? '+' : ''
                  }`
                : '--'}
            </div>
            <div className="mt-1.5 font-mono text-[11px] text-[#6E6E6A]">
              当前可买基金各买满一次合计
            </div>
          </div>

          <div className="sm:col-span-2 divide-y divide-[#1A1A1A] bg-[#0A0A0A]">
            {topPurchasable.length === 0 ? (
              <div className="flex h-full items-center px-8 py-6 text-xs text-[#6E6E6A]">
                {fundsData ? '当前监控列表暂无开放申购标的' : '正在同步东方财富实时限购状态...'}
              </div>
            ) : (
              topPurchasable.map((f) => (
                <Link
                  key={f.code}
                  to="/funds"
                  className="flex items-center justify-between gap-4 px-6 py-3 text-xs transition-colors hover:bg-[#121212] sm:px-8"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="font-mono text-[11px] text-[#6E6E6A]">{f.code}</span>
                    <span className="truncate text-[#D6D6D0]">{f.name}</span>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-amber-400">
                    {f.status === 'open'
                      ? '不限额'
                      : `${formatCurrencyCompact(f.effectiveDailyLimit)} / 日`}
                  </span>
                </Link>
              ))
            )}
          </div>
        </div>
      </section>

      {/* SELECTED PROJECTS — Monochrome Editorial Index List */}
      <section className="border-b border-[#232323]">
        <div className="flex items-center justify-between border-b border-[#1D1D1D] px-6 py-4 sm:px-10">
          <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#6E6E6A]">
            02 / SELECTED PROJECTS
          </span>
          <Link
            to="/projects"
            className="font-mono text-[11px] text-[#8A8A85] transition-colors hover:text-[#F3F3EF]"
          >
            ALL ({projects.length}) ↗
          </Link>
        </div>

        <div className="divide-y divide-[#1D1D1D]">
          {projects.slice(0, 3).map((p, idx) => (
            <Link
              key={p.slug}
              to={`/projects/${p.slug}`}
              className="group grid items-center gap-4 px-6 py-6 transition-colors hover:bg-[#101010] sm:px-10 md:grid-cols-12"
            >
              <div className="font-mono text-xs text-[#555550] md:col-span-1">
                {String(idx + 1).padStart(2, '0')}
              </div>
              <div className="md:col-span-5">
                <div className="text-lg font-medium tracking-tight text-[#F3F3EF] transition-transform duration-200 group-hover:translate-x-1">
                  {p.title}
                </div>
                {p.subtitle && (
                  <div className="mt-1 text-xs text-[#777772]">{p.subtitle}</div>
                )}
              </div>
              <div className="hidden text-xs leading-relaxed text-[#8A8A85] md:col-span-4 md:block">
                <p className="line-clamp-2">{p.summary}</p>
              </div>
              <div className="flex items-center justify-between gap-3 md:col-span-2 md:justify-end">
                <span className="font-mono text-[11px] text-[#6E6E6A]">{p.date}</span>
                <ArrowUpRight className="h-4 w-4 text-[#555550] transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#F3F3EF]" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* WRITING & PROFILE — Swiss Two-Column Hairline Grid */}
      <section className="grid divide-y divide-[#232323] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Writing */}
        <div className="lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#1D1D1D] px-6 py-4 sm:px-10">
            <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#6E6E6A]">
              03 / NOTES & WRITING
            </span>
            <Link
              to="/notes"
              className="font-mono text-[11px] text-[#8A8A85] transition-colors hover:text-[#F3F3EF]"
            >
              GRAPH & ARCHIVE ↗
            </Link>
          </div>

          <div className="divide-y divide-[#1A1A1A]">
            {notes.slice(0, 4).map((note) => (
              <Link
                key={note.slug}
                to={`/notes/${note.slug}`}
                className="group block px-6 py-5 transition-colors hover:bg-[#101010] sm:px-10"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#6E6E6A]">
                  <span>{note.category}</span>
                  <span>
                    {note.date} · {note.readingTime}m
                  </span>
                </div>
                <h3 className="mt-2 text-base font-medium text-[#F3F3EF] transition-transform duration-200 group-hover:translate-x-1">
                  {note.title}
                </h3>
                <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#8A8A85]">
                  {note.summary}
                </p>
              </Link>
            ))}
          </div>
        </div>

        {/* Profile & Timeline */}
        <div className="lg:col-span-5">
          <div className="border-b border-[#1D1D1D] px-6 py-4 sm:px-10">
            <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#6E6E6A]">
              04 / PROFILE
            </span>
          </div>

          <div className="space-y-6 p-6 sm:p-10">
            <p className="text-sm leading-[1.85] text-[#A3A39E]">{site?.bio}</p>

            <div className="flex flex-wrap gap-1.5 border-t border-[#1D1D1D] pt-5">
              {(site?.skills || []).map((skill) => (
                <span
                  key={skill}
                  className="border border-[#262626] px-2.5 py-1 font-mono text-[11px] text-[#B5B5AF]"
                >
                  {skill}
                </span>
              ))}
            </div>

            <div className="space-y-5 border-t border-[#1D1D1D] pt-5">
              {(site?.timeline || []).map((item) => (
                <div key={item.period} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-[#F3F3EF]">
                      {item.role} · {item.org}
                    </span>
                    <span className="font-mono text-[10px] text-[#6E6E6A]">
                      {item.period}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#777772]">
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
