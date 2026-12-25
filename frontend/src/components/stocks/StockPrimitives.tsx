import { Search } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { stockXRayIntent } from '../../lib/routePrefetch';

export function StockHeading({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="min-w-0">
      <div className="font-mono text-xs tracking-[0.18em] text-ink-dim">{eyebrow}</div>
      <h2 className="mt-1.5 text-xl font-semibold tracking-[-0.02em] text-ink sm:text-2xl">
        {title}
      </h2>
    </div>
  );
}

export function StockSearchInput(props: ComponentProps<'input'>) {
  return (
    <>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-dim"
      />
      <input
        {...props}
        type="search"
        className="w-full rounded-full border border-line bg-surface/80 py-2 pl-9 pr-14 text-xs text-ink placeholder:text-ink-dim transition-colors focus:border-accent focus:outline-none"
      />
    </>
  );
}

export const stockLink =
  'pill-accent-soft inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors hover:underline';

export function StockXRayLink({
  symbol,
  className = stockLink,
  title,
  children,
}: {
  symbol: string;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  const href = `/stocks?tab=xray&symbol=${encodeURIComponent(symbol)}`;
  const intent = stockXRayIntent(symbol);
  const inRouter = typeof useInRouterContext === 'function' && useInRouterContext();
  if (inRouter) {
    return (
      <Link to={href} title={title} className={className} {...intent}>
        {children}
      </Link>
    );
  }
  return (
    <a title={title} className={className} href={href} {...intent}>
      {children}
    </a>
  );
}
