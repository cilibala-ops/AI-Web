import type { SiteConfig } from '../../lib/api';

export function Footer({ site }: { site: SiteConfig | null }) {
  return (
    <footer className="border-t border-[#232323] bg-[#080808]">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-4 px-4 py-8 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[#6E6E6A]">
          <span className="text-[#F3F3EF]">{site?.brand || 'YELLVEN'}</span>
          <span>© {new Date().getFullYear()}</span>
          <span>{site?.footerNote || 'React + WebGL + Go + SQLite'}</span>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          {(site?.socials || []).map((s) => (
            <a
              key={s.label}
              href={s.url}
              target={s.url.startsWith('http') ? '_blank' : undefined}
              rel={s.url.startsWith('http') ? 'noreferrer' : undefined}
              className="font-mono text-xs text-[#8A8A85] transition-colors hover:text-[#F3F3EF]"
            >
              {s.label} ↗
            </a>
          ))}
        </div>
      </div>
    </footer>
  );
}
