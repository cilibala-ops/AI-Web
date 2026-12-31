import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Expand,
  Newspaper,
  Pause,
  Play,
  Radar,
} from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { Reveal, Skeleton } from '../components/layout/MotionPrimitives';
import {
  type BootstrapMilestone,
  type BootstrapPayload,
  DEFAULT_HOME_SECTIONS,
  formatCurrencyCompact,
  formatLimitByStatus,
} from '../lib/api';
import {
  changelogIntent,
  fundsIntent,
  intelIntent,
  loadMonochromeField,
  noteDetailIntent,
  notesIntent,
  projectDetailIntent,
  projectsIntent,
} from '../lib/routePrefetch';
import { isWormholeTheme, useTheme, useWormholeMotion } from '../lib/theme';

const MonochromeField = lazy(loadMonochromeField);
if (
  typeof window !== 'undefined' &&
  window.location.pathname === '/' &&
  typeof document !== 'undefined' &&
  document.documentElement.dataset.theme &&
  !isWormholeTheme(document.documentElement.dataset.theme)
) {
  void loadMonochromeField();
}

function WormholeTitle({ title }: { title: string }) {
  // Keep custom titles intact, accenting the second clause when present.
  const parts = title.match(/^(.+)(与|和)([^与和。！？]+)([。！？]?)$/u);
  if (!parts) return <span className="wormhole-emphasis">{title}</span>;
  return (
    <>
      {parts[1]}
      <br />
      {parts[2]}
      <span className="wormhole-emphasis">{parts[3]}</span>
      <span className="text-status-limited">{parts[4]}</span>
    </>
  );
}

const FALLBACK_ORBIT_MILESTONES: [BootstrapMilestone, BootstrapMilestone] = [
  {
    id: 'fallback-latest',
    date: '2026-12-25',
    title: '上线实验室工作台与全站隐藏终端',
    level: 'milestone',
  },
  {
    id: 'fallback-prev',
    date: '2026-12-24',
    title: '时空虫洞液态玻璃深度重构',
    level: 'milestone',
  },
];

function WormholeOrbit({ milestones }: { milestones?: BootstrapMilestone[] }) {
  const { wormholeMode, setWormholeMode, setWormholePaused } = useTheme();
  const { reduced, playing } = useWormholeMotion();
  const label = reduced ? '已遵循系统减少动态效果设置' : playing ? '暂停星空动效' : '播放星空动效';
  const latest = milestones?.[0] ?? FALLBACK_ORBIT_MILESTONES[0];
  const previous = milestones?.[1] ?? FALLBACK_ORBIT_MILESTONES[1];

  const toggle = () => {
    if (wormholeMode === 'reading') setWormholeMode('immersive');
    else setWormholePaused(playing);
  };

  return (
    <>
      <div className="wormhole-reticle" aria-hidden="true" />
      <div className="wormhole-orbit" data-still={!playing}>
        <span data-wormhole-focus />
        <svg
          className="path-map"
          viewBox="0 0 1200 500"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="trail" x1="0" y1="1" x2="1" y2="0">
              <stop stopColor="#84e9ff" stopOpacity="0" />
              <stop offset=".30" stopColor="#84e9ff" stopOpacity=".7" />
              <stop offset=".62" stopColor="#baf5ff" />
              <stop offset=".93" stopColor="#93eaff" />
              <stop offset="1" stopColor="#d8fbff" stopOpacity=".27" />
            </linearGradient>
            <filter id="trailBlur" x="-35%" y="-70%" width="170%" height="240%">
              <feGaussianBlur stdDeviation="4" />
            </filter>
            <filter id="lineGlow" x="-20%" y="-50%" width="140%" height="200%">
              <feGaussianBlur stdDeviation="1.25" />
            </filter>
            <path
              id="trajectory"
              pathLength="100"
              d="M321 514C499 458 600 423 766 395S1006 371 1058 337C1121 295 896 282 871 264C855 252 903 250 921 251"
            />
          </defs>
          <use
            href="#trajectory"
            className="orbit-track"
            stroke="url(#trail)"
            strokeWidth="7"
            opacity=".56"
            filter="url(#trailBlur)"
          />
          <use
            href="#trajectory"
            className="orbit-track"
            stroke="url(#trail)"
            strokeWidth="3"
            opacity=".85"
            filter="url(#lineGlow)"
          />
          <use href="#trajectory" className="orbit-track" stroke="url(#trail)" strokeWidth="1.15" />
          <use
            href="#trajectory"
            className="orbit-track flow"
            stroke="#ffffff"
            strokeWidth="2.4"
            opacity=".86"
            filter="url(#lineGlow)"
          />
          <use href="#trajectory" className="orbit-track flow" stroke="#e0fcff" strokeWidth="1.6" />
          <path
            id="leaderGold"
            d="M766 395 715 353"
            className="orbit-track"
            stroke="#ffdb8b"
            strokeWidth="1"
            opacity=".9"
          />
          <path
            id="leaderCyan"
            d="M1058 337 1114 212"
            className="orbit-track"
            stroke="#9beaff"
            strokeWidth="1"
            opacity=".85"
          />
          <circle cx="885" cy="264" r="2" fill="white" opacity=".9" />
          <circle cx="992" cy="286" r="1.9" fill="white" />
          <circle cx="922" cy="374" r="2.1" fill="#c3faff" />
          <circle cx="559" cy="439" r="1.5" fill="#fff8d5" />
        </svg>
        <span className="beacon one" aria-hidden="true"></span>
        <span className="beacon two" aria-hidden="true"></span>
        <span className="beacon far" aria-hidden="true"></span>
        <Link to="/changelog" {...changelogIntent} title={previous.title} className="log-node gold">
          <time dateTime={previous.date}>{previous.date}</time>
          <span>
            <span className="log-node-title">{previous.title}</span> <ArrowUpRight />
          </span>
        </Link>
        <Link to="/changelog" {...changelogIntent} title={latest.title} className="log-node cyan">
          <time dateTime={latest.date}>{latest.date}</time>
          <span>
            <span className="log-node-title">{latest.title}</span> <ArrowUpRight />
          </span>
        </Link>
      </div>
      <div className="wormhole-hud">
        <span className="font-mono" data-wormhole-z aria-hidden="true">
          Z 00.00
        </span>
        <span className="wormhole-scale" aria-hidden="true" />
        <button type="button" title={label} aria-label={label} disabled={reduced} onClick={toggle}>
          {playing ? <Pause /> : <Play />}
        </button>
        <Link
          to="/changelog"
          {...changelogIntent}
          title="沉浸浏览改动日志"
          aria-label="沉浸浏览改动日志"
        >
          <Expand />
        </Link>
      </div>
    </>
  );
}

function cleanSectionHeading(raw: string | undefined, fallback: string): string {
  const cleaned = (raw?.trim() || fallback).replace(/^\s*0?\d+\s*[/·]\s*/, '').trim();
  return cleaned || fallback;
}

export function HomePage({ bootstrap }: { bootstrap: BootstrapPayload | null }) {
  const { themeId } = useTheme();
  const wormhole = isWormholeTheme(themeId);
  const site = bootstrap?.site ?? null;
  const title = site?.heroTitle || '工程、市场数据与长期笔记。';
  const sections = {
    fundsTitle: cleanSectionHeading(
      site?.homeSections?.fundsTitle,
      DEFAULT_HOME_SECTIONS.fundsTitle
    ),
    fundsSubtitle: site?.homeSections?.fundsSubtitle?.trim() || DEFAULT_HOME_SECTIONS.fundsSubtitle,
    projectsTitle: cleanSectionHeading(
      site?.homeSections?.projectsTitle,
      DEFAULT_HOME_SECTIONS.projectsTitle
    ),
    notesTitle: cleanSectionHeading(
      site?.homeSections?.notesTitle,
      DEFAULT_HOME_SECTIONS.notesTitle
    ),
    profileTitle: cleanSectionHeading(
      site?.homeSections?.profileTitle,
      DEFAULT_HOME_SECTIONS.profileTitle
    ),
  };
  const preview = bootstrap?.intelPreview;
  const summary = bootstrap?.summary ?? null;
  const topPurchasable = bootstrap?.topPurchasable ?? [];
  const notes = bootstrap?.notes ?? [];
  const projects = bootstrap?.projects ?? [];
  const loading = bootstrap === null;

  return (
    <div
      className={wormhole ? 'wormhole-home' : 'mx-auto max-w-[1280px] border-x border-line-subtle'}
    >
      <section className={wormhole ? 'wormhole-hero' : 'grid border-b border-line lg:grid-cols-12'}>
        <div
          className={
            wormhole
              ? 'wormhole-copy'
              : 'flex flex-col justify-between p-6 sm:p-10 lg:col-span-7 lg:border-r lg:border-line lg:p-14'
          }
        >
          <div>
            <div className="animate-fade-up font-mono text-xs uppercase tracking-[0.2em] text-ink-dim">
              {site?.role || '软件工程师 · 独立开发者'}
            </div>

            <h1 className="animate-fade-up mt-6 text-4xl font-semibold leading-[1.08] tracking-[-0.035em] text-ink [animation-delay:70ms] sm:text-5xl lg:text-[3.5rem]">
              {wormhole ? <WormholeTitle title={title} /> : title}
            </h1>

            <p className="animate-fade-up mt-6 max-w-xl text-sm leading-[1.85] text-ink-muted [animation-delay:140ms] sm:text-base">
              {site?.heroDesc ||
                '记录我写的代码、持续追踪的纳斯达克 100 与标普 500 场外基金限购额度，以及一些值得反复翻阅的技术与投资笔记。'}
            </p>
          </div>

          <div className="animate-fade-up mt-10 flex flex-wrap items-center gap-3 pt-6 [animation-delay:210ms]">
            <Link
              to="/funds"
              {...fundsIntent}
              className="group inline-flex items-center gap-2 bg-accent px-5 py-2.5 text-xs font-semibold tracking-wide text-accent-ink transition-opacity hover:opacity-90"
            >
              {wormhole && <Radar className="h-4 w-4" />}
              <span>查看 QDII 限购监控</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              to="/notes"
              {...notesIntent}
              className="inline-flex items-center gap-2 border border-line-strong px-5 py-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-accent hover:text-ink"
            >
              {wormhole && <BookOpen className="h-4 w-4" />}
              阅读笔记归档
            </Link>
            <Link
              to="/projects"
              {...projectsIntent}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs text-ink-muted transition-colors hover:text-ink"
            >
              作品集 ↗
            </Link>
          </div>
        </div>

        {wormhole ? (
          <WormholeOrbit milestones={bootstrap?.milestones} />
        ) : (
          <div className="relative h-[300px] border-t border-line sm:h-[380px] lg:col-span-5 lg:h-auto lg:min-h-[460px] lg:border-t-0">
            <Suspense fallback={<div className="h-full w-full bg-bg" />}>
              <MonochromeField />
            </Suspense>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between border-t border-line-subtle bg-bg-header px-4 py-2 font-mono text-xs tracking-wider text-ink-dim">
              <span>交互等高线画布</span>
              <span>移动鼠标体验</span>
            </div>
          </div>
        )}
      </section>

      {preview?.enabled && preview.totalCount > 0 && (
        <Reveal>
          <Link
            to="/intel"
            {...intelIntent}
            className={
              'group relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 overflow-hidden border-line-subtle px-5 py-4 text-sm text-ink transition-colors sm:px-10 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-6 ' +
              (wormhole
                ? 'rounded-2xl border bg-[var(--glass-content-fill)] backdrop-blur-[var(--glass-content-blur)] hover:border-line-strong'
                : 'border-b bg-surface/40 hover:bg-surface-2')
            }
          >
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-2 font-semibold">
                <Newspaper size={16} />
                今日情报速递
              </span>
              <span className="font-mono text-xs tabular-nums text-ink-dim">
                {preview.date} · {preview.totalCount} 条
              </span>
            </span>
            <span className="col-span-2 line-clamp-2 min-w-0 text-balance leading-6 text-ink-muted [overflow-wrap:anywhere] lg:col-span-1 lg:line-clamp-1">
              {preview.headline || preview.topItemTitle}
            </span>
            <span className="col-start-2 row-start-1 inline-flex items-center gap-1.5 text-xs lg:col-start-3">
              进入每日情报
              <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
            </span>
          </Link>
        </Reveal>
      )}

      {/* LIVE QDII QUOTA STRIP */}
      <Reveal>
        <section className="home-radar border-b border-line">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle px-6 py-3.5 sm:px-10">
            <div className="flex items-center gap-3">
              {wormhole && (
                <svg
                  className="wormhole-radar-emblem"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.25"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9.5" opacity=".85" />
                  <circle cx="12" cy="12" r="5.6" opacity=".55" />
                  <circle cx="12" cy="12" r="1.6" fill="currentColor" />
                  <g className="wormhole-radar-spin">
                    <path
                      d="M12 12V2.5A9.5 9.5 0 0 1 21.5 12Z"
                      fill="#7be8ff"
                      fillOpacity=".18"
                      stroke="none"
                    />
                    <path d="M12 12h9.5" strokeWidth="1.5" />
                  </g>
                  <circle cx="8" cy="17" r="1" fill="currentColor" />
                  <circle cx="16" cy="8" r="1" fill="currentColor" />
                </svg>
              )}
              <span className="font-mono text-xs uppercase tracking-[0.18em] text-ink-dim">
                {sections.fundsTitle}
              </span>
              <span
                className={
                  wormhole ? 'wormhole-live-dot' : 'h-1.5 w-1.5 rounded-full bg-status-open'
                }
              />
              <span className="font-mono text-xs text-ink-muted">{sections.fundsSubtitle}</span>
            </div>
            <Link
              to="/funds"
              {...fundsIntent}
              className="inline-flex items-center gap-1 font-mono text-xs text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:text-accent hover:decoration-accent"
            >
              打开完整筛选终端
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="grid grid-cols-1 divide-y divide-line-subtle sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
            <div className="min-w-0 p-6 sm:px-8">
              <div className="font-mono text-xs text-ink-dim">可申购 / 监控池</div>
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
                  <div className="mt-1.5 font-mono text-xs text-ink-dim">
                    纳指可买 {summary?.nasdaqPurchasable ?? '-'} · 标普可买{' '}
                    {summary?.sp500Purchasable ?? '-'}
                  </div>
                </div>
              )}
            </div>

            <div className="min-w-0 p-6 sm:px-8">
              <div className="font-mono text-xs text-ink-dim">今日理论可买总额</div>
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
                  <div className="mt-1.5 font-mono text-xs text-ink-dim">
                    当前可买基金各买满一次合计
                  </div>
                </div>
              )}
            </div>

            <div className="min-w-0 divide-y divide-line-subtle bg-surface sm:col-span-2">
              {loading ? (
                [0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center justify-between px-6 py-3 sm:px-8">
                    <Skeleton className="h-3.5 w-48" />
                    <Skeleton className="h-3.5 w-16" />
                  </div>
                ))
              ) : topPurchasable.length === 0 ? (
                <div className="flex h-full items-center px-8 py-6 text-xs text-ink-dim">
                  {summary?.pendingCount ? '基金数据等待同步' : '当前监控列表暂无开放申购标的'}
                </div>
              ) : (
                topPurchasable.map((f, idx) => (
                  <Link
                    key={f.code}
                    to="/funds"
                    {...fundsIntent}
                    style={{ animationDelay: `${idx * 45}ms` }}
                    className="animate-fade-up flex items-center justify-between gap-4 px-6 py-3 text-xs transition-colors hover:bg-surface-hover sm:px-8"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="font-mono text-xs text-ink-dim">{f.code}</span>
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
        <section className="home-projects border-b border-line">
          <div className="flex items-center justify-between border-b border-line-subtle px-6 py-4 sm:px-10">
            <span className="font-mono text-xs uppercase tracking-[0.18em] text-ink-dim">
              {sections.projectsTitle}
            </span>
            <Link
              to="/projects"
              {...projectsIntent}
              className="font-mono text-xs text-ink-muted transition-colors hover:text-ink"
            >
              全部作品 ({projects.length}) ↗
            </Link>
          </div>

          <div className="divide-y divide-line-subtle">
            {loading
              ? [0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="grid grid-cols-1 items-center gap-4 px-6 py-6 sm:px-10 md:grid-cols-12"
                  >
                    <div className="space-y-2 md:col-span-6">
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
                    {...projectDetailIntent(p.slug)}
                    style={{ animationDelay: `${idx * 55}ms` }}
                    className="animate-fade-up group grid grid-cols-1 items-center gap-4 px-6 py-6 transition-colors hover:bg-surface-hover sm:px-10 md:grid-cols-12"
                  >
                    <div className="md:col-span-6">
                      <div className="text-lg font-medium tracking-tight text-ink transition-transform duration-200 group-hover:translate-x-1">
                        {p.title}
                      </div>
                      {p.subtitle && <div className="mt-1 text-xs text-ink-dim">{p.subtitle}</div>}
                    </div>
                    <div className="hidden text-xs leading-relaxed text-ink-muted md:col-span-4 md:block">
                      <p className="line-clamp-2">{p.summary}</p>
                    </div>
                    <div className="flex items-center justify-between gap-3 md:col-span-2 md:justify-end">
                      <span className="font-mono text-xs text-ink-dim">{p.date}</span>
                      <ArrowUpRight className="h-4 w-4 text-ink-faint transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent" />
                    </div>
                  </Link>
                ))}
          </div>
        </section>
      </Reveal>

      {/* WRITING & PROFILE */}
      <Reveal delay={80}>
        <section className="home-writing grid grid-cols-1 divide-y divide-line lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          <div className="min-w-0 lg:col-span-7">
            <div className="flex items-center justify-between border-b border-line-subtle px-6 py-4 sm:px-10">
              <span className="font-mono text-xs uppercase tracking-[0.18em] text-ink-dim">
                {sections.notesTitle}
              </span>
              <Link
                to="/notes"
                {...notesIntent}
                className="font-mono text-xs text-ink-muted transition-colors hover:text-ink"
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
                      {...noteDetailIntent(note.slug)}
                      style={{ animationDelay: `${idx * 45}ms` }}
                      className="animate-fade-up group block px-6 py-5 transition-colors hover:bg-surface-hover sm:px-10"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-xs text-ink-dim">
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

          <div className="min-w-0 lg:col-span-5">
            <div className="border-b border-line-subtle px-6 py-4 sm:px-10">
              <span className="font-mono text-xs uppercase tracking-[0.18em] text-ink-dim">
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
                        className="border border-line px-2.5 py-1 font-mono text-xs text-ink-body"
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
                          <span className="text-xs font-medium text-ink-muted">{item.period}</span>
                        </div>
                        <p className="text-xs leading-relaxed text-ink-dim">{item.description}</p>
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
