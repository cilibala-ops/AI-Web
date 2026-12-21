import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import type { SiteConfig } from '../../lib/api';

const navItems = [
  { to: '/', label: '首页', idx: '00' },
  { to: '/funds', label: 'QDII 限购', idx: '01' },
  { to: '/notes', label: '笔记', idx: '02' },
  { to: '/projects', label: '作品', idx: '03' },
];

export function Navbar({ site }: { site: SiteConfig | null }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [clock, setClock] = useState('');

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClock(
        now.toLocaleTimeString('zh-CN', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  const isActive = (to: string) =>
    to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);

  return (
    <header className="sticky top-0 z-50 border-b border-[#232323] bg-[#080808]/95">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between px-4 sm:px-8">
        <Link
          to="/"
          className="group flex items-baseline gap-3 text-sm font-semibold tracking-[0.14em] text-[#F3F3EF]"
        >
          <span>{site?.brand || 'YELLVEN'}</span>
          <span className="hidden font-mono text-[10px] font-normal tracking-widest text-[#6E6E6A] sm:inline">
            {site?.brandSub || 'INDEX & ARCHIVE'}
          </span>
        </Link>

        <nav className="hidden h-full items-center md:flex">
          {navItems.map((item) => {
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`relative flex h-full items-center gap-2 border-l border-[#1C1C1C] px-5 text-xs transition-colors ${
                  active
                    ? 'bg-[#121212] font-medium text-[#F3F3EF]'
                    : 'text-[#8A8A85] hover:bg-[#0E0E0E] hover:text-[#F3F3EF]'
                }`}
              >
                <span className="font-mono text-[10px] text-[#555550]">{item.idx}</span>
                <span>{item.label}</span>
                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#F3F3EF]" />
                )}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-4 border-l border-[#1C1C1C] pl-5 font-mono text-[11px] tabular-nums text-[#777772] lg:flex">
          <span>{site?.location || 'SHANGHAI'}</span>
          <span className="text-[#F3F3EF]">{clock}</span>
        </div>

        <button
          type="button"
          aria-label="打开菜单"
          onClick={() => setOpen((v) => !v)}
          className="flex h-9 w-9 items-center justify-center border border-[#262626] text-[#F3F3EF] md:hidden"
        >
          {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {open && (
        <div className="border-t border-[#232323] bg-[#080808] md:hidden">
          {navItems.map((item) => {
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                className={`flex items-center justify-between border-b border-[#1A1A1A] px-5 py-3.5 text-sm ${
                  active ? 'bg-[#141414] font-medium text-[#F3F3EF]' : 'text-[#8A8A85]'
                }`}
              >
                <span>{item.label}</span>
                <span className="font-mono text-[11px] text-[#555550]">{item.idx}</span>
              </Link>
            );
          })}
        </div>
      )}
    </header>
  );
}
