export function pillButton(active = false) {
  return `inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition-all ${
    active
      ? 'bg-accent font-semibold text-accent-ink shadow-xs'
      : 'border border-line bg-bg/70 text-ink-muted hover:border-line-strong hover:text-ink'
  }`;
}
