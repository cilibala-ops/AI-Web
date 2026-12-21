import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Activity,
  Compass,
  FolderKanban,
  Menu,
  Network,
  Orbit,
  X,
} from 'lucide-react';
import type { SiteConfig } from '../../lib/api';

const navItems = [
  { to: '/', label: '观测台', en: 'HOME', icon: Compass },
  { to: '/funds', label: 'QDII 限购雷达', en: 'RADAR', icon: Activity },
  { to: '/notes', label: '知识星图', en: 'VAULT', icon: Network },
  { to: '/projects', label: '作品展厅', en: 'WORKS', icon: FolderKanban },
];

export function Navbar({ site }: { site: SiteConfig | null }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  const isActive = (to: string) =>
    to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-4 pt-3 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <div className="hud-card flex items-center justify-between rounded-2xl px-4 py-2.5 sm:px-5">
          <Link to="/" className="group flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-400/10 text-cyan-300 shadow-[0_0_20px_rgba(34,211,238,0.2)] transition-transform duration-300 group-hover:rotate-45">
              <Orbit className="h-5 w-5" />
            </span>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5 text-sm font-bold tracking-[0.18em] text-white">
                {site?.brand || 'AETHER'}
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-400" />
              </div>
              <div className="font-mono text-[10px] tracking-widest text-slate-400">
                {site?.brandSub || '星穹观测站'}
              </div>
            </div>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`relative flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-all ${
                    active
                      ? 'bg-cyan-400/15 text-cyan-200 ring-1 ring-cyan-400/40 shadow-[0_0_20px_rgba(34,211,238,0.12)]'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                  <span className="font-mono text-[10px] tracking-wider opacity-45">
                    {item.en}
                  </span>
                </Link>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 font-mono text-[11px] text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              ONLINE · GO+SQLITE
            </span>
          </div>

          <button
            type="button"
            aria-label="切换导航菜单"
            onClick={() => setOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 md:hidden"
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {open && (
          <div className="hud-card mt-2 flex flex-col gap-1 rounded-2xl p-2 md:hidden">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className={`flex items-center justify-between rounded-xl px-4 py-2.5 text-sm font-medium ${
                    active
                      ? 'bg-cyan-400/15 text-cyan-200 ring-1 ring-cyan-400/35'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">{item.en}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </header>
  );
}
