import { Github, Mail, Twitter, Orbit } from 'lucide-react';
import type { SiteConfig } from '../../lib/api';

function socialIcon(icon: string) {
  switch (icon) {
    case 'github':
      return <Github className="h-4 w-4" />;
    case 'twitter':
      return <Twitter className="h-4 w-4" />;
    default:
      return <Mail className="h-4 w-4" />;
  }
}

export function Footer({ site }: { site: SiteConfig | null }) {
  return (
    <footer className="relative z-10 mt-24 border-t border-white/10 bg-[#04060B]/80">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold tracking-wider text-slate-200">
            <Orbit className="h-4 w-4 text-cyan-400" />
            <span>
              {site?.brand || 'AETHER'} // {site?.brandSub || '星穹观测站'}
            </span>
          </div>
          <p className="font-mono text-xs text-slate-500">
            {site?.footerNote || 'React + Three.js + Go (Zero-CGO) + SQLite · 2vCPU / 2GB Ready'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(site?.socials || []).map((s) => (
            <a
              key={s.label}
              href={s.url}
              target={s.url.startsWith('http') ? '_blank' : undefined}
              rel={s.url.startsWith('http') ? 'noreferrer' : undefined}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200"
            >
              {socialIcon(s.icon)}
              <span>{s.label}</span>
            </a>
          ))}
        </div>
      </div>
    </footer>
  );
}
