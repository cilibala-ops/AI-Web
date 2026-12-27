import { Link, useInRouterContext } from 'react-router-dom';
import { isSafeInternalPath, type SiteConfig, sanitizeExternalUrl } from '../../lib/api';
import { changelogIntent } from '../../lib/routePrefetch';
import { useTheme } from '../../lib/theme';

export function Footer({ site }: { site: SiteConfig | null }) {
  const { theme, themes, setTheme } = useTheme();
  const inRouter = useInRouterContext();

  return (
    <footer className="site-footer border-t border-line bg-bg">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-4 px-4 py-8 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-ink-dim">
          <span className="text-ink">{site?.brand || 'YELLVEN'}</span>
          <button
            type="button"
            aria-label="打开终端"
            title="Observatory Terminal (`)"
            onClick={() => window.dispatchEvent(new Event('observatory:toggle-terminal'))}
            className="rounded border border-line px-2 py-1 hover:text-accent"
          >
            &gt;_
          </button>
          {inRouter && (
            <Link
              to="/changelog"
              {...changelogIntent}
              className="text-ink-muted transition-colors hover:text-ink"
            >
              改动日志
            </Link>
          )}
          <span>© {new Date().getFullYear()}</span>
          <span>{site?.footerNote || 'React + WebGL + Go + SQLite'}</span>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          <div className="flex items-center gap-2 sm:gap-1.5" aria-label="快捷切换皮肤">
            {themes.map((item) => {
              const active = item.id === theme.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTheme(item.id)}
                  title={`${item.name} · ${item.tagline}`}
                  aria-label={`切换到${item.name}`}
                  className={`flex h-6 w-6 items-center justify-center border transition-transform hover:scale-110 sm:h-4 sm:w-4 ${
                    active
                      ? 'border-accent ring-1 ring-accent'
                      : 'border-line-strong opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: item.swatches[0] }}
                >
                  <span
                    className="h-2 w-2 sm:h-1.5 sm:w-1.5"
                    style={{ backgroundColor: item.swatches[2] }}
                  />
                </button>
              );
            })}
          </div>

          {(site?.socials || []).map((s, index) => {
            const href = isSafeInternalPath(s.url) ? s.url : sanitizeExternalUrl(s.url);
            if (!href) return null;
            const external = /^https?:/i.test(href);
            return (
              <a
                key={`${s.label}-${index}`}
                href={href}
                target={external ? '_blank' : undefined}
                rel={external ? 'noreferrer' : undefined}
                className="font-mono text-xs text-ink-muted transition-colors hover:text-ink"
              >
                {s.label} ↗
              </a>
            );
          })}
        </div>
      </div>
    </footer>
  );
}
