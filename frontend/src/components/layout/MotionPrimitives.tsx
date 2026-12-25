import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { subscribeLoading } from '../../lib/api';

type ProgressMode = 'idle' | 'running' | 'finishing' | 'holding' | 'fading';

/**
 * Luminous left-to-right white progress glow along the bottom rim of the navbar
 * (or fixed at the viewport top on admin routes) on every tab switch and API load.
 * Driven by a monotonic requestAnimationFrame loop so mid-flight API arrivals
 * never snap the beam backwards or cause CSS transition kinks.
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
    let progress = 0;
    let opacity = 0;
    let holdElapsed = 0;
    let rafId: number | null = null;
    let lastTs = 0;

    const reducedMotion = () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const paint = () => {
      const container = containerRef.current;
      const beam = beamRef.current;
      if (container) container.style.opacity = opacity > 0.001 ? opacity.toFixed(3) : '0';
      if (beam) beam.style.transform = `translate3d(${((progress - 1) * 100).toFixed(3)}%, 0, 0)`;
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

      if (mode === 'running') {
        opacity = Math.min(1, opacity + dt / 0.12);
        const cap = 0.9;
        if (progress < cap) {
          const step = (cap - progress) * (1 - Math.exp(-(fast ? 12 : 3.2) * dt));
          progress = Math.min(cap, progress + Math.max(0.08 * dt, step));
        }
      } else if (mode === 'finishing') {
        opacity = Math.min(1, opacity + dt / 0.12);
        const step = (1 - progress) * (1 - Math.exp(-(fast ? 18 : 7.5) * dt));
        progress = Math.min(1, progress + Math.max((fast ? 2.4 : 0.72) * dt, step));
        if (progress >= 0.999) {
          progress = 1;
          mode = 'holding';
          holdElapsed = 0;
        }
      } else if (mode === 'holding') {
        holdElapsed += dt;
        if (holdElapsed >= (fast ? 0.04 : 0.09)) {
          mode = 'fading';
        }
      } else if (mode === 'fading') {
        opacity = Math.max(0, opacity - dt / (fast ? 0.14 : 0.34));
        if (opacity <= 0.001) {
          opacity = 0;
          progress = 0;
          mode = 'idle';
          paint();
          stopLoop();
          return;
        }
      }

      paint();
      if (mode !== 'idle') {
        rafId = requestAnimationFrame(tick);
      }
    };

    const ensureLoop = () => {
      if (rafId === null) {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    };

    const startFreshSweep = () => {
      progress = 0;
      opacity = 1;
      holdElapsed = 0;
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
        if (mode === 'idle' || mode === 'fading') {
          progress = 0;
          opacity = 0;
          mode = 'running';
          paint();
          ensureLoop();
        } else if (mode === 'finishing' && progress < 0.88) {
          // Keep advancing monotonically from current progress — never snap backwards.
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
