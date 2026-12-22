import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import {
  DEFAULT_HOME_SECTIONS,
  formatCurrencyCompact,
  formatLimitByStatus,
  type BootstrapPayload,
} from '../lib/api';
import { MonochromeField } from '../components/three/MonochromeField';
import { Reveal, Skeleton } from '../components/layout/MotionPrimitives';

export function HomePage({ bootstrap }: { bootstrap: BootstrapPayload | null }) {
  const site = bootstrap?.site ?? null;
  const sections = {
    fundsTitle: site?.homeSections?.fundsTitle?.trim() || DEFAULT_HOME_SECTIONS.fundsTitle,
    fundsSubtitle: site?.homeSections?.fundsSubtitle?.trim() || DEFAULT_HOME_SECTIONS.fundsSubtitle,
    projectsTitle: site?.homeSections?.projectsTitle?.trim() || DEFAULT_HOME_SECTIONS.projectsTitle,
    notesTitle: site?.homeSections?.notesTitle?.trim() || DEFAULT_HOME_SECTIONS.notesTitle,
    profileTitle: site?.homeSections?.profileTitle?.trim() || DEFAULT_HOME_SECTIONS.profileTitle,
  };
  const summary = bootstrap?.summary ?? null;
  const topPurchasable = bootstrap?.topPurchasable ?? [];
  const notes = bootstrap?.notes ?? [];
  const projects = bootstrap?.projects ?? [];
  const loading = bootstrap === null;

  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      {/* HERO: Asymmetric Architectural Split + Adaptive GLSL Topographic Field */}
      <section className="grid border-b border-line lg:grid-cols-12">
        <div className="flex flex-col justify-between p-6 sm:p-10 lg:col-span-7 lg:border-r lg:border-line lg:p-14">
          <div>
            <div className="animate-fade-up font-mono text-[11px] uppercase tracking-[0.2em] text-ink-dim">
              {site?.role || '软件工程师 · 独立开发者'}
            </div>

            <h1 className="animate-fade-up mt-6 text-4xl font-semibold leading-[1.08] tracking-[-0.035em] text-ink [animation-delay:70ms] sm:text-5xl lg:text-[3.5rem]">
              {site?.heroTitle || '工程、市场数据与长期笔记。'}
            </h1>

            <p className="animate-fade-up mt-6 max-w-xl text-sm leading-[1.85] text-ink-muted [animation-delay:140ms] sm:text-base">
              {site?.heroDesc ||
                '记录我写的代码、持续追踪的纳斯达克 100 与标普 500 场外基金限购额度，以及一些值得反复翻阅的技术与投资笔记。'}
            </p>
          </div>

          <div className="animate-fade-up mt-10 flex flex-wrap items-center gap-3 pt-6 [animation-delay:210ms]">
            <Link
              to="/funds"
              className="group inline-flex items-center gap-2 bg-accent px-5 py-2.5 text-xs font-semibold tracking-wide text-accent-ink transition-opacity hover:opacity-90"
            >
              <span>查看 QDII 限购监控</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              to="/notes"
              className="inline-flex items-center gap-2 border border-line-strong px-5 py-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-accent hover:text-ink"
            >
              阅读笔记归档
            </Link>
            <Link
              to="/projects"
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs text-ink-muted transition-colors hover:text-ink"
            >
              作品集 ↗
            </Link>
          </div>
        </div>

        {/* Interactive Adaptive Topographic Shader Field */}
        <div className="relative h-[300px] border-t border-line sm:h-[380px] lg:col-span-5 lg:h-auto lg:min-h-[460px] lg:border-t-0">
          <MonochromeField />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between border-t border-line-subtle bg-bg-header px-4 py-2 font-mono text-[10px] tracking-wider text-ink-dim">
            <span>交互等高线画布</span>
            <span>移动鼠标体验</span>
          </div>
        </div>
      </section>

      {/* LIVE QDII QUOTA STRIP */}
      <Reveal>
        <section className="border-b border-line">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle px-6 py-3.5 sm:px-10">
            <div className="flex items-center gap-3">
              <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-dim">
                {sections.fundsTitle}
              </span>
              <span className="h-1.5 w-1.5 rounded-full bg-status-open" />
              <span className="font-mono text-[11px] text-ink-muted">
                {sections.fundsSubtitle}
              </span>
            </div>
            <Link
              to="/funds"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:text-accent hover:decoration-accent"
            >
              打开完整筛选终端
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="grid divide-y divide-line-subtle sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
            <div className="p-6 sm:px-8">
              <div className="font-mono text-[11px] text-ink-dim">可申购 / 监控池</div>
              {loading ? (
                <div className="mt-3 space-y-2.5">
                  <Skeleton className="h-8 w-24" />
                  <Skeleton className="h-3 w-36" />
                </div>
              ) : (
                <div className="animate-fade-up">
                  <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-ink">
                    <span className="text-status-open">
                      {summary ? summary.purchasableCount : '--'}
                    </span>
                    <span className="text-base text-ink-faint">
                      {' '}
                      / {summary ? summary.totalFunds : '--'}
                    </span>
                  </div>
                  <div className="mt-1.5 font-mono text-[11px] text-ink-dim">
                    纳指可买 {summary?.nasdaqPurchasable ?? '-'} · 标普可买{' '}
                    {summary?.sp500Purchasable ?? '-'}
                  </div>
                </div>
              )}
            </div>

            <div className="p-6 sm:px-8">
              <div className="font-mono text-[11px] text-ink-dim">今日理论可买总额</div>
              {loading ? (
                <div className="mt-3 space-y-2.5">
                  <Skeleton className="h-8 w-28" />
                  <Skeleton className="h-3 w-32" />
                </div>
              ) : (
                <div className="animate-fade-up [animation-delay:50ms]">
                  <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-ink">
                    {summary
                      ? `${formatCurrencyCompact(summary.totalDailyQuota)}${
                          summary.hasUnlimited ? '+' : ''
                        }`
                      : '--'}
                  </div>
                  <div className="mt-1.5 font-mono text-[11px] text-ink-dim">
                    当前可买基金各买满一次合计
                  </div>
                </div>
              )}
            </div>

            <div className="divide-y divide-line-subtle bg-surface sm:col-span-2">
              {loading ? (
                [0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center justify-between px-6 py-3 sm:px-8">
                    <Skeleton className="h-3.5 w-48" />
                    <Skeleton className="h-3.5 w-16" />
                  </div>
                ))
              ) : topPurchasable.length === 0 ? (
                <div className="flex h-full items-center px-8 py-6 text-xs text-ink-dim">
                  当前监控列表暂无开放申购标的
                </div>
              ) : (
                topPurchasable.map((f, idx) => (
                  <Link
                    key={f.code}
                    to="/funds"
                    style={{ animationDelay: `${idx * 45}ms` }}
                    className="animate-fade-up flex items-center justify-between gap-4 px-6 py-3 text-xs transition-colors hover:bg-surface-hover sm:px-8"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="font-mono text-[11px] text-ink-dim">{f.code}</span>
                      <span className="truncate text-ink-2">{f.name}</span>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-status-limited">
                      {formatLimitByStatus(f.status, f.effectiveDailyLimit)}
                    </span>
                  </Link>
                ))
              )}
            </div>
          </div>
        </section>
      </Reveal>

      {/* SELECTED PROJECTS */}
      <Reveal delay={60}>
        <section className="border-b border-line">
          <div className="flex items-center justify-between border-b border-line-subtle px-6 py-4 sm:px-10">
            <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-dim">
              {sections.projectsTitle}
            </span>
            <Link
              to="/projects"
              className="font-mono text-[11px] text-ink-muted transition-colors hover:text-ink"
            >
              全部作品 ({projects.length}) ↗
            </Link>
          </div>

          <div className="divide-y divide-line-subtle">
            {loading
              ? [0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="grid items-center gap-4 px-6 py-6 sm:px-10 md:grid-cols-12"
                  >
                    <Skeleton className="h-3.5 w-8 md:col-span-1" />
                    <div className="space-y-2 md:col-span-5">
                      <Skeleton className="h-5 w-52" />
                      <Skeleton className="h-3 w-36" />
                    </div>
                    <Skeleton className="hidden h-8 w-full md:col-span-4 md:block" />
                    <Skeleton className="ml-auto h-3.5 w-20 md:col-span-2" />
                  </div>
                ))
              : projects.slice(0, 3).map((p, idx) => (
                  <Link
                    key={p.slug}
                    to={`/projects/${p.slug}`}
                    style={{ animationDelay: `${idx * 55}ms` }}
                    className="animate-fade-up group grid items-center gap-4 px-6 py-6 transition-colors hover:bg-surface-hover sm:px-10 md:grid-cols-12"
                  >
                    <div className="font-mono text-xs text-ink-faint md:col-span-1">
                      {String(idx + 1).padStart(2, '0')}
                    </div>
                    <div className="md:col-span-5">
                      <div className="text-lg font-medium tracking-tight text-ink transition-transform duration-200 group-hover:translate-x-1">
                        {p.title}
                      </div>
                      {p.subtitle && (
                        <div className="mt-1 text-xs text-ink-dim">{p.subtitle}</div>
                      )}
                    </div>
                    <div className="hidden text-xs leading-relaxed text-ink-muted md:col-span-4 md:block">
                      <p className="line-clamp-2">{p.summary}</p>
                    </div>
                    <div className="flex items-center justify-between gap-3 md:col-span-2 md:justify-end">
                      <span className="font-mono text-[11px] text-ink-dim">{p.date}</span>
                      <ArrowUpRight className="h-4 w-4 text-ink-faint transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent" />
                    </div>
                  </Link>
                ))}
          </div>
        </section>
      </Reveal>

      {/* WRITING & PROFILE */}
      <Reveal delay={80}>
        <section className="grid divide-y divide-line lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          <div className="lg:col-span-7">
            <div className="flex items-center justify-between border-b border-line-subtle px-6 py-4 sm:px-10">
              <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-dim">
                {sections.notesTitle}
              </span>
              <Link
                to="/notes"
                className="font-mono text-[11px] text-ink-muted transition-colors hover:text-ink"
              >
                图谱与归档 ↗
              </Link>
            </div>

            <div className="divide-y divide-line-subtle">
              {loading
                ? [0, 1, 2, 3].map((i) => (
                    <div key={i} className="space-y-2.5 px-6 py-5 sm:px-10">
                      <div className="flex justify-between">
                        <Skeleton className="h-3 w-16" />
                        <Skeleton className="h-3 w-24" />
                      </div>
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-3 w-full" />
                    </div>
                  ))
                : notes.slice(0, 4).map((note, idx) => (
                    <Link
                      key={note.slug}
                      to={`/notes/${note.slug}`}
                      style={{ animationDelay: `${idx * 45}ms` }}
                      className="animate-fade-up group block px-6 py-5 transition-colors hover:bg-surface-hover sm:px-10"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-ink-dim">
                        <span>{note.category}</span>
                        <span>
                          {note.date} · 约 {note.readingTime} 分钟
                        </span>
                      </div>
                      <h3 className="mt-2 text-base font-medium text-ink transition-transform duration-200 group-hover:translate-x-1">
                        {note.title}
                      </h3>
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-ink-muted">
                        {note.summary}
                      </p>
                    </Link>
                  ))}
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="border-b border-line-subtle px-6 py-4 sm:px-10">
              <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-dim">
                {sections.profileTitle}
              </span>
            </div>

            <div className="space-y-6 p-6 sm:p-10">
              {loading ? (
                <div className="space-y-4">
                  <Skeleton className="h-14 w-full" />
                  <div className="flex flex-wrap gap-2 pt-2">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <Skeleton key={i} className="h-6 w-16" />
                    ))}
                  </div>
                  <Skeleton className="h-28 w-full" />
                </div>
              ) : (
                <div className="animate-fade-up space-y-6">
                  <p className="text-sm leading-[1.85] text-ink-body">{site?.bio}</p>

                  <div className="flex flex-wrap gap-1.5 border-t border-line-subtle pt-5">
                    {(site?.skills || []).map((skill) => (
                      <span
                        key={skill}
                        className="border border-line px-2.5 py-1 font-mono text-[11px] text-ink-body"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>

                  <div className="space-y-5 border-t border-line-subtle pt-5">
                    {(site?.timeline || []).map((item) => (
                      <div key={item.period} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-medium text-ink">
                            {item.role} · {item.org}
                          </span>
                          <span className="font-mono text-[10px] text-ink-dim">
                            {item.period}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-ink-dim">
                          {item.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      </Reveal>
    </div>
  );
}
