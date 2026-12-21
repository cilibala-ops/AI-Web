import { useEffect, useRef, useState, type ReactNode } from 'react';
import { subscribeLoading } from '../../lib/api';

/**
 * Whisper-thin 1px ivory progress beam sitting seamlessly along the navbar bottom border
 * whenever route chunks or API requests are in flight.
 */
export function TopProgressBar() {
  const [active, setActive] = useState(false);

  useEffect(() => {
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    return subscribeLoading((pendingCount) => {
      if (pendingCount > 0) {
        if (hideTimer) clearTimeout(hideTimer);
        setActive(true);
      } else {
        hideTimer = setTimeout(() => setActive(false), 180);
      }
    });
  }, []);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-x-0 top-14 z-50 h-[1px] overflow-hidden transition-opacity duration-300 ${
        active ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div className="apple-progress-bar h-full w-1/3 bg-gradient-to-r from-transparent via-[#F3F3EF] to-transparent" />
    </div>
  );
}

/**
 * Apple-style IntersectionObserver progressive reveal with gentle rise,
 * micro blur-to-sharp, and customizable stagger delay.
 */
export function Reveal({
  children,
  delay = 0,
  className = '',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.06, rootMargin: '0px 0px -24px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delay}ms` }}
      className={`${visible ? 'reveal-visible' : 'reveal-hidden'} ${className}`}
    >
      {children}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`apple-shimmer ${className}`} aria-hidden="true" />;
}

export function PageSkeleton() {
  return (
    <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C]">
      <div className="space-y-4 border-b border-[#232323] px-6 py-10 sm:px-10">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-3.5 w-96 max-w-full" />
      </div>
      <div className="grid divide-y divide-[#232323] border-b border-[#232323] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-3 p-6 sm:px-8">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="divide-y divide-[#1B1B1B]">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
            <div className="space-y-2">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-3 w-32" />
            </div>
            <Skeleton className="h-4 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}
