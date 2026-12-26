import { type ReactNode, useEffect, useState } from 'react';

export function remainingSeconds(untilMs: number, nowMs = Date.now()): number {
  if (!Number.isFinite(untilMs) || untilMs <= nowMs) return 0;
  return Math.ceil((untilMs - nowMs) / 1000);
}

/**
 * Isolates a 1-second countdown inside a leaf subtree so parent pages with
 * heavy charts and tables never re-render every second during refresh cooldowns.
 */
export function CooldownTicker({
  untilMs,
  children,
}: {
  untilMs: number;
  children: (remaining: number) => ReactNode;
}) {
  const [remaining, setRemaining] = useState(() => remainingSeconds(untilMs));

  useEffect(() => {
    const initial = remainingSeconds(untilMs);
    setRemaining((prev) => (prev === initial ? prev : initial));
    if (initial <= 0) return;
    const timer = window.setInterval(() => {
      const left = remainingSeconds(untilMs);
      setRemaining((prev) => (prev === left ? prev : left));
      if (left <= 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [untilMs]);

  return <>{children(remaining)}</>;
}
