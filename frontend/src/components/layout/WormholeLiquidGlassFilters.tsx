import { useEffect, useState } from 'react';
import { buildLiquidDisplacementMap } from '../lab/liquidGlassMath';

const SURFACES = [
  { id: 'nav', selector: '.site-navbar' },
  { id: 'admin-nav', selector: '.wormhole-admin > header, .wormhole-admin > div > header' },
  { id: 'popover', selector: '.theme-switcher-popover' },
  { id: 'nav-popover', selector: '.nav-group-popover' },
  { id: 'subscription', selector: 'dialog[aria-labelledby="subscription-title"]' },
  { id: 'sidebar', selector: '.wormhole-admin > aside' },
  { id: 'login', selector: '.wormhole-admin .max-w-md.bg-surface' },
];
const SURFACE_SELECTOR = SURFACES.map(({ selector }) => selector).join(', ');
const SHEEN_SELECTOR = [
  '.site-navbar',
  '.wormhole-copy a',
  '.lab .primary:enabled',
  '.wormhole-orbit .log-node',
  '.theme-switcher-popover',
  '.nav-group-popover',
  'dialog[aria-labelledby="subscription-title"]',
  '.wormhole-admin > header',
  '.wormhole-admin > div > header',
  '.wormhole-admin > aside',
  '.wormhole-admin .max-w-md.bg-surface',
].join(', ');
const MAX_SHIFT = 6;
const BEVEL = 16;

function detectChromiumOpticalBackdrop() {
  const ua = navigator.userAgent;
  return (
    /(?:Chrome|Chromium|Edg)\//i.test(ua) &&
    !/Firefox|FxiOS|iPhone|iPad|iPod|CriOS|EdgiOS/i.test(ua) &&
    typeof ResizeObserver !== 'undefined' &&
    CSS.supports('backdrop-filter', 'blur(1px) url(#glass)')
  );
}

// Fragment URLs must resolve against the document after Vite extracts the CSS.
// The shared glass filter diffuses the page before the final lens bend.
function opticalInlineCSS(id: string, selector: string) {
  return `
    :is([data-theme="wormhole"], [data-theme="wormhole-void"]) :is(${selector}) {
      backdrop-filter: var(--glass-filter) url(#wormhole-lg-${id});
    }`;
}

function OpticalFilters() {
  const [maps, setMaps] = useState<Record<string, string>>({});

  useEffect(() => {
    // One cached geometry per surface, including popovers reopened at the same size.
    const sizes = new Map<string, string>();
    const observed = new Set<Element>();
    const pending = new Map<Element, number>();

    function measure(element: Element, id: string) {
      const { width, height } = element.getBoundingClientRect();
      const w = Math.round(width / 8) * 8;
      const h = Math.round(height / 2) * 2;
      const radius = Math.min(
        parseFloat(getComputedStyle(element).borderTopLeftRadius),
        w / 2,
        h / 2
      );
      if (!Number.isFinite(radius) || radius < BEVEL) return;
      const key = `${w}x${h}:${radius}`;
      if (sizes.get(id) === key) return;

      const map = buildLiquidDisplacementMap(w, h, radius, BEVEL);
      if (!map) return;
      sizes.set(id, key);
      setMaps((prev) => ({ ...prev, [id]: map }));
    }

    const resize = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const surface = SURFACES.find(({ selector }) => target.matches(selector));
        if (!surface || !target.isConnected) continue;
        window.clearTimeout(pending.get(target));
        // Coalesce live window resizes and the sidebar's width transition.
        if (sizes.has(surface.id)) {
          pending.set(
            target,
            window.setTimeout(() => measure(target, surface.id), 90)
          );
        } else {
          measure(target, surface.id);
        }
      }
    });

    function observe(element: Element) {
      if (!element.isConnected || observed.has(element)) return;
      observed.add(element);
      resize.observe(element, { box: 'border-box' });
    }

    // Ignore high-frequency leaf/chart elements that can never host a glass surface.
    const SKIP_TAGS = new Set([
      'SPAN',
      'TD',
      'TR',
      'TH',
      'PATH',
      'RECT',
      'LINE',
      'CIRCLE',
      'ELLIPSE',
      'POLYLINE',
      'POLYGON',
      'G',
      'TEXT',
      'TSPAN',
      'TIME',
      'STRONG',
      'B',
      'BDI',
      'SMALL',
    ]);

    let mutationRaf = 0;
    const pendingAdded = new Set<HTMLElement>();
    let needsPrune = false;

    const flushMutations = () => {
      mutationRaf = 0;
      if (needsPrune) {
        needsPrune = false;
        for (const element of observed) {
          if (element.isConnected) continue;
          window.clearTimeout(pending.get(element));
          pending.delete(element);
          resize.unobserve(element);
          observed.delete(element);
        }
      }
      if (pendingAdded.size) {
        for (const node of pendingAdded) {
          if (!node.isConnected) continue;
          if (node.matches(SURFACE_SELECTOR)) observe(node);
          if (node.childElementCount > 0) {
            node.querySelectorAll(SURFACE_SELECTOR).forEach(observe);
          }
        }
        pendingAdded.clear();
      }
    };

    // Routes, lazy admin panels and portals can mount after the filter host.
    document.querySelectorAll(SURFACE_SELECTOR).forEach(observe);
    const mounts = new MutationObserver((records) => {
      let dirty = false;
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof HTMLElement && !SKIP_TAGS.has(node.tagName)) {
            pendingAdded.add(node);
            dirty = true;
          }
        }
        if (!needsPrune && record.removedNodes.length > 0) {
          for (const node of record.removedNodes) {
            if (node.nodeType === 1) {
              needsPrune = true;
              dirty = true;
              break;
            }
          }
        }
      }
      if (dirty && !mutationRaf) {
        mutationRaf = requestAnimationFrame(flushMutations);
      }
    });
    mounts.observe(document.body, { childList: true, subtree: true });
    return () => {
      if (mutationRaf) cancelAnimationFrame(mutationRaf);
      mounts.disconnect();
      resize.disconnect();
      pending.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  const ready = SURFACES.filter(({ id }) => maps[id]);
  if (!ready.length) return null;
  return (
    <>
      {ready.map(({ id, selector }) => (
        <style key={id} data-wormhole-optical={id}>
          {opticalInlineCSS(id, selector)}
        </style>
      ))}
      <svg
        width="0"
        height="0"
        style={{ position: 'fixed', pointerEvents: 'none' }}
        aria-hidden="true"
      >
        <defs>
          {ready.map(({ id }) => (
            <filter
              key={id}
              id={`wormhole-lg-${id}`}
              x="0%"
              y="0%"
              width="100%"
              height="100%"
              colorInterpolationFilters="sRGB"
            >
              <feImage href={maps[id]} result="dispMap" preserveAspectRatio="none" />
              {/* SVG shifts by scale * (channel - 0.5). */}
              <feDisplacementMap
                in="SourceGraphic"
                in2="dispMap"
                scale={2 * MAX_SHIFT}
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          ))}
        </defs>
      </svg>
    </>
  );
}

export function WormholeLiquidGlassFilters() {
  const [opticalEnabled, setOpticalEnabled] = useState(false);

  useEffect(() => {
    if (!detectChromiumOpticalBackdrop()) return;
    const reduced = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const sync = () => setOpticalEnabled(!reduced.matches);
    sync();
    reduced.addEventListener('change', sync);
    return () => reduced.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let active: HTMLElement | null = null;
    let lastRawTarget: EventTarget | null = null;
    let frame = 0;

    const clear = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      lastRawTarget = null;
      if (active) {
        active.style.removeProperty('--lg-sheen');
        active = null;
      }
    };

    const onMove = (event: PointerEvent) => {
      if (reduced.matches || event.pointerType === 'touch') return;
      let target = active;
      if (event.target !== lastRawTarget) {
        lastRawTarget = event.target;
        target =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>(SHEEN_SELECTOR)
            : null;
        if (active && active !== target) {
          active.style.removeProperty('--lg-sheen');
        }
        active = target;
      }
      if (!target) return;

      cancelAnimationFrame(frame);
      const { clientX, clientY } = event;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!target.isConnected || active !== target) return;
        const { left, top } = target.getBoundingClientRect();
        target.style.setProperty('--lg-mx', `${clientX - left}px`);
        target.style.setProperty('--lg-my', `${clientY - top}px`);
        target.style.setProperty('--lg-sheen', '1');
      });
    };

    const onReducedChange = () => {
      if (reduced.matches) clear();
    };

    document.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', clear);
    window.addEventListener('blur', clear);
    reduced.addEventListener('change', onReducedChange);
    return () => {
      clear();
      document.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', clear);
      window.removeEventListener('blur', clear);
      reduced.removeEventListener('change', onReducedChange);
    };
  }, []);

  return opticalEnabled ? <OpticalFilters /> : null;
}
