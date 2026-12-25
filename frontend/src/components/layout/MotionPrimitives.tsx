import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { subscribeLoading } from '../../lib/api';

type ProgressMode = 'idle' | 'running' | 'finishing';

let readingProgressValue: number | null = null;
const readingProgressListeners = new Set<(value: number | null) => void>();

export function setReadingProgress(value: number | null) {
  readingProgressValue = value;
  readingProgressListeners.forEach((fn) => fn(value));
}

function NavbarReadingGlow() {
  const containerRef = useRef<HTMLDivElement>(null);
  const beamRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const apply = (value: number | null) => {
      const container = containerRef.current;
      const beam = beamRef.current;
      if (!container || !beam) return;
      if (value === null || value <= 0.2) {
        container.style.opacity = '0';
        beam.style.transform = 'translate3d(-100%, 0, 0)';
        return;
      }
      const clamped = Math.min(100, Math.max(0, value));
      container.style.opacity = '1';
      beam.style.transform = `translate3d(${(clamped - 100).toFixed(3)}%, 0, 0)`;
    };

    apply(readingProgressValue);
    readingProgressListeners.add(apply);
    return () => {
      readingProgressListeners.delete(apply);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="nav-reading-glow pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
      style={{ opacity: 0 }}
    >
      <div
        ref={beamRef}
        className="nav-reading-beam"
        style={{ transform: 'translate3d(-100%, 0, 0)' }}
      >
        <span className="nav-reading-bloom" />
        <span className="nav-reading-edge" />
        <span className="nav-reading-spark" />
      </div>
    </div>
  );
}

/**
 * Compact luminous white light segment gliding smoothly from left to right
 * along the bottom rim of the navbar on every tab switch and API load.
 */
export function TopProgressBar({ variant = 'fixed' }: { variant?: 'navbar' | 'fixed' }) {
  const { key: locationKey } = useLocation();
  const containerRef = useRef<HTMLDivElement>(null);
  const beamRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<{ triggerRouteSweep: () => void } | null>(null);
  const lastKeyRef = useRef(locationKey);

  useEffect(() => {
    let mode: ProgressMode = 'idle';
    let pending = 0;
    let t = 0;
    let rafId: number | null = null;
    let lastTs = 0;

    const reducedMotion = () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const easeInOut = (u: number) => 0.5 * u + 0.5 * (0.5 - 0.5 * Math.cos(Math.PI * u));

    const paint = () => {
      const container = containerRef.current;
      const beam = beamRef.current;
      if (!container || !beam) return;

      if (mode === 'idle') {
        container.style.opacity = '0';
        beam.style.transform = 'translate3d(-100%, 0, 0)';
        return;
      }

      const trackWidth = container.clientWidth || window.innerWidth;
      const beamWidth = beam.offsetWidth || Math.max(140, trackWidth * 0.24);
      const pos = easeInOut(Math.min(1, Math.max(0, t)));
      const x = pos * (trackWidth + beamWidth) - beamWidth;

      // Softly feather opacity as the segment enters the left rim and exits the right rim.
      const fadeIn = Math.min(1, t / 0.1);
      const fadeOut = Math.min(1, (1 - t) / 0.12);
      const alpha = Math.max(0, Math.min(fadeIn, fadeOut));

      container.style.opacity = alpha > 0.001 ? alpha.toFixed(3) : '0';
      beam.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTs = 0;
    };

    const tick = (now: number) => {
      rafId = null;
      const dt = lastTs ? Math.min(0.05, Math.max(0, (now - lastTs) / 1000)) : 1 / 60;
      lastTs = now;

      const fast = reducedMotion();
      const duration = mode === 'running' ? (fast ? 0.55 : 1.28) : (fast ? 0.45 : 1.05);
      t += dt / duration;

      if (t >= 1) {
        if (pending > 0) {
          t = 0;
          mode = 'running';
        } else {
          t = 0;
          mode = 'idle';
          paint();
          stopLoop();
          return;
        }
      }

      paint();
      rafId = requestAnimationFrame(tick);
    };

    const ensureLoop = () => {
      if (rafId === null) {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    };

    const startFreshSweep = () => {
      t = 0;
      mode = pending > 0 ? 'running' : 'finishing';
      paint();
      ensureLoop();
    };

    controllerRef.current = {
      triggerRouteSweep: startFreshSweep,
    };

    const unsubscribe = subscribeLoading((pendingCount) => {
      pending = pendingCount;
      if (pendingCount > 0) {
        if (mode === 'idle') {
          t = 0;
          mode = 'running';
          paint();
          ensureLoop();
        } else {
          // Keep current segment gliding forward monotonically without jumping.
          mode = 'running';
          ensureLoop();
        }
      } else if (mode === 'running') {
        mode = 'finishing';
        ensureLoop();
      }
    });

    paint();
    return () => {
      controllerRef.current = null;
      stopLoop();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (lastKeyRef.current === locationKey) return;
    lastKeyRef.current = locationKey;
    if (variant === 'navbar') {
      controllerRef.current?.triggerRouteSweep();
    }
  }, [locationKey, variant]);

  const containerClass =
    variant === 'navbar'
      ? 'nav-loading-glow pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]'
      : 'nav-loading-glow nav-loading-glow--fixed pointer-events-none fixed inset-x-0 top-0 z-50 h-3 overflow-hidden';

  return (
    <>
      {variant === 'navbar' && <NavbarReadingGlow />}
      <div
        ref={containerRef}
        aria-hidden="true"
        className={containerClass}
        style={{ opacity: 0 }}
      >
        <div
          ref={beamRef}
          className="nav-loading-beam"
          style={{ transform: 'translate3d(-100%, 0, 0)' }}
        >
          <span className="nav-loading-bloom" />
          <span className="nav-loading-edge" />
          <span className="nav-loading-spark" />
        </div>
      </div>
    </>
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
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      <div className="space-y-4 border-b border-line px-6 py-10 sm:px-10">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-3.5 w-96 max-w-full" />
      </div>
      <div className="grid divide-y divide-line border-b border-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-3 p-6 sm:px-8">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="divide-y divide-line-subtle">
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
