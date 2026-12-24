import { useEffect, useState } from 'react';

const SURFACES = [
  { id: 'nav', selector: '.site-navbar' },
  { id: 'admin-nav', selector: '.wormhole-admin > header, .wormhole-admin > div > header' },
  { id: 'popover', selector: '.theme-switcher-popover' },
  { id: 'subscription', selector: 'dialog[aria-labelledby="subscription-title"]' },
  { id: 'sidebar', selector: '.wormhole-admin > aside' },
  { id: 'login', selector: '.wormhole-admin .max-w-md.bg-surface' },
];
const SURFACE_SELECTOR = SURFACES.map(({ selector }) => selector).join(', ');
const SHEEN_SELECTOR = [
  '.site-navbar',
  '.wormhole-copy a',
  '.wormhole-orbit .log-node',
  '.theme-switcher-popover',
  'dialog[aria-labelledby="subscription-title"]',
  '.wormhole-admin > header',
  '.wormhole-admin > div > header',
  '.wormhole-admin > aside',
  '.wormhole-admin .max-w-md.bg-surface',
].join(', ');
const MAX_SHIFT = 6;
const BEVEL = 16;

function buildLiquidDisplacementMap(w: number, h: number, radius: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(w, h);
  const { data } = img;
  const bx = w / 2 - radius;
  const by = h / 2 - radius;

  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - h / 2;
    const qy = Math.max(Math.abs(py) - by, 0);
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2;
      const qx = Math.max(Math.abs(px) - bx, 0);
      const idx = (y * w + x) * 4;
      data[idx] = data[idx + 1] = 128;
      data[idx + 3] = 255;
      if (!qx && !qy) continue;

      // Distance and outward normal of the rounded box. Extend the edge
      // slope through the clipped corners to avoid a seam at the mask.
      const length = Math.hypot(qx, qy);
      const depth = radius - length;
      if (depth >= BEVEL) continue;

      // Smoothstep eases the inward bend to zero at the flat center.
      // Peak slope = 1.5 * 6 / 16 < 1, so samples never reverse direction.
      const t = Math.max(0, depth) / BEVEL;
      const slope = 1 - t * t * (3 - 2 * t);
      const offset = 127 * slope / length;
      data[idx] = 128 - Math.sign(px) * qx * offset;
      data[idx + 1] = 128 - Math.sign(py) * qy * offset;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function detectChromiumOpticalBackdrop() {
  const ua = navigator.userAgent;
  return /(?:Chrome|Chromium|Edg)\//i.test(ua)
    && !/Firefox|FxiOS|iPhone|iPad|iPod|CriOS|EdgiOS/i.test(ua)
    && typeof ResizeObserver !== 'undefined'
    && CSS.supports('backdrop-filter', 'blur(1px) url(#glass)');
}

// Fragment URLs must resolve against the document after Vite extracts the CSS.
// The shared glass filter diffuses the page before the final lens bend.
function opticalInlineCSS(id: string, selector: string) {
  return `
    [data-theme="wormhole"] :is(${selector}) {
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
      const radius = Math.min(parseFloat(getComputedStyle(element).borderTopLeftRadius), w / 2, h / 2);
      if (!Number.isFinite(radius) || radius < BEVEL) return;
      const key = `${w}x${h}:${radius}`;
      if (sizes.get(id) === key) return;

      const map = buildLiquidDisplacementMap(w, h, radius);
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
          pending.set(target, window.setTimeout(() => measure(target, surface.id), 90));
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

    // Routes, lazy admin panels and portals can mount after the filter host.
    document.querySelectorAll(SURFACE_SELECTOR).forEach(observe);
    const mounts = new MutationObserver((records) => {
      for (const element of observed) {
        if (element.isConnected) continue;
        window.clearTimeout(pending.get(element));
        pending.delete(element);
        resize.unobserve(element);
        observed.delete(element);
      }
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.matches(SURFACE_SELECTOR)) observe(node);
          node.querySelectorAll(SURFACE_SELECTOR).forEach(observe);
        }
      }
    });
    mounts.observe(document.body, { childList: true, subtree: true });
    return () => {
      mounts.disconnect();
      resize.disconnect();
      pending.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  const ready = SURFACES.filter(({ id }) => maps[id]);
  if (!ready.length) return null;
  return (
    <>
      <style>{ready.map(({ id, selector }) => opticalInlineCSS(id, selector)).join('\n')}</style>
      <svg width="0" height="0" style={{ position: 'fixed', pointerEvents: 'none' }} aria-hidden="true">
        <defs>
          {ready.map(({ id }) => (
            <filter key={id} id={`wormhole-lg-${id}`} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feImage href={maps[id]} result="dispMap" preserveAspectRatio="none" />
              {/* SVG shifts by scale * (channel - 0.5). */}
              <feDisplacementMap in="SourceGraphic" in2="dispMap" scale={2 * MAX_SHIFT} xChannelSelector="R" yChannelSelector="G" />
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
    let frame = 0;

    const clear = () => {
      cancelAnimationFrame(frame);
      if (active) {
        active.style.removeProperty('--lg-sheen');
        active = null;
      }
    };

    const onMove = (event: PointerEvent) => {
      if (reduced.matches || event.pointerType === 'touch') return;
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(SHEEN_SELECTOR) : null;
      if (active && active !== target) {
        active.style.removeProperty('--lg-sheen');
      }
      active = target;
      if (!target) return;

      cancelAnimationFrame(frame);
      const { clientX, clientY } = event;
      frame = requestAnimationFrame(() => {
        if (!target.isConnected) return;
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
