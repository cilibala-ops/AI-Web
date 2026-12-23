import { useEffect, useRef } from 'react';
import { useTheme } from '../../lib/theme';

/**
 * Generates a convex liquid-glass bevel displacement map (RG channels) for a
 * rounded rectangle. Center pixels stay neutral (128, 128) so text remains
 * razor-sharp, while the perimeter bends background light like a crystal lens.
 */
function buildLiquidDisplacementMap(
  width: number,
  height: number,
  radius: number,
  bevelWidth: number
): string {
  const w = Math.max(64, Math.round(width));
  const h = Math.max(32, Math.round(height));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(w, h);
  const data = img.data;
  const r = Math.min(radius, w / 2, h / 2);
  const bx = w / 2 - r;
  const by = h / 2 - r;

  for (let y = 0; y < h; y++) {
    const py = y - h / 2 + 0.5;
    for (let x = 0; x < w; x++) {
      const px = x - w / 2 + 0.5;
      const qx = Math.abs(px) - bx;
      const qy = Math.abs(py) - by;

      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const inside = Math.min(Math.max(qx, qy), 0);
      const distFromEdge = -(outside + inside - r);

      let dx = 0;
      let dy = 0;

      if (distFromEdge > 0 && distFromEdge < bevelWidth) {
        const t = distFromEdge / bevelWidth;
        const profile = Math.pow(1 - t, 2.1);

        let nx = 0;
        let ny = 0;
        if (qx > 0 && qy > 0) {
          const len = Math.hypot(qx, qy) || 1;
          nx = (qx / len) * Math.sign(px);
          ny = (qy / len) * Math.sign(py);
        } else if (qx > qy) {
          nx = Math.sign(px);
        } else {
          ny = Math.sign(py);
        }

        dx = -nx * profile;
        dy = -ny * profile;
      }

      const idx = (y * w + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(128 + dx * 127)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dy * 127)));
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

const NAV_SCALES = [40, 35, 30] as const;
const CARD_SCALES = [46, 40, 34] as const;
const POPOVER_SCALES = [38, 33, 28] as const;

function detectChromiumOpticalBackdrop(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /Chrome|Chromium|Edg\//i.test(ua) && !/Firefox|FxiOS/i.test(ua);
}

export function WormholeLiquidGlassFilters() {
  const { wormholeGlassTransparency } = useTheme();
  const navMapRef = useRef<SVGFEImageElement>(null);
  const cardMapRef = useRef<SVGFEImageElement>(null);
  const popoverMapRef = useRef<SVGFEImageElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (detectChromiumOpticalBackdrop()) {
      root.dataset.wormholeOptical = '1';
    }
    return () => {
      delete root.dataset.wormholeOptical;
    };
  }, []);

  useEffect(() => {
    const updateMaps = () => {
      const vw = Math.min(window.innerWidth * 0.9, 1240);
      const navUrl = buildLiquidDisplacementMap(Math.min(vw * 0.5, 560), 34, 17, 16);
      const cardUrl = buildLiquidDisplacementMap(Math.min(vw * 0.35, 440), 300, 12, 13);
      const popoverUrl = buildLiquidDisplacementMap(182, 210, 12, 15);

      if (navUrl && navMapRef.current) navMapRef.current.setAttribute('href', navUrl);
      if (cardUrl && cardMapRef.current) cardMapRef.current.setAttribute('href', cardUrl);
      if (popoverUrl && popoverMapRef.current) popoverMapRef.current.setAttribute('href', popoverUrl);
    };

    updateMaps();
    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(updateMaps, 160);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    // Scale optical edge refraction smoothly with transparency (calmer when tinted, vivid when clear)
    const factor = 0.25 + (wormholeGlassTransparency / 100) * 0.95;

    const applyScales = (id: string, bases: readonly number[]) => {
      const nodes = svg.querySelectorAll(`#${id} feDisplacementMap`);
      bases.forEach((base, i) => {
        const el = nodes[i];
        if (el) el.setAttribute('scale', (base * factor).toFixed(1));
      });
    };

    applyScales('wormhole-lg-nav', NAV_SCALES);
    applyScales('wormhole-lg-card', CARD_SCALES);
    applyScales('wormhole-lg-popover', POPOVER_SCALES);
  }, [wormholeGlassTransparency]);

  return (
    <svg
      ref={svgRef}
      width="0"
      height="0"
      style={{ position: 'fixed', pointerEvents: 'none', width: 0, height: 0 }}
      aria-hidden="true"
    >
      <defs>
        <filter id="wormhole-lg-nav" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage ref={navMapRef} result="dispMap" preserveAspectRatio="none" />
          <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="36" xChannelSelector="R" yChannelSelector="G" result="dispR" />
          <feColorMatrix in="dispR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="redCh" />
          <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="32" xChannelSelector="R" yChannelSelector="G" result="dispG" />
          <feColorMatrix in="dispG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="greenCh" />
          <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="28" xChannelSelector="R" yChannelSelector="G" result="dispB" />
          <feColorMatrix in="dispB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blueCh" />
          <feBlend in="redCh" in2="greenCh" mode="screen" result="rg" />
          <feBlend in="rg" in2="blueCh" mode="screen" />
        </filter>

        <filter id="wormhole-lg-card" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage ref={cardMapRef} result="dispMap" preserveAspectRatio="none" />
          <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="42" xChannelSelector="R" yChannelSelector="G" result="dispR" />
          <feColorMatrix in="dispR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="redCh" />
          <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="37" xChannelSelector="R" yChannelSelector="G" result="dispG" />
          <feColorMatrix in="dispG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="greenCh" />
          <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="32" xChannelSelector="R" yChannelSelector="G" result="dispB" />
          <feColorMatrix in="dispB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blueCh" />
          <feBlend in="redCh" in2="greenCh" mode="screen" result="rg" />
          <feBlend in="rg" in2="blueCh" mode="screen" />
        </filter>

        <filter id="wormhole-lg-popover" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage ref={popoverMapRef} result="dispMap" preserveAspectRatio="none" />
          <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="34" xChannelSelector="R" yChannelSelector="G" result="dispR" />
          <feColorMatrix in="dispR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="redCh" />
          <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="30" xChannelSelector="R" yChannelSelector="G" result="dispG" />
          <feColorMatrix in="dispG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="greenCh" />
          <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="26" xChannelSelector="R" yChannelSelector="G" result="dispB" />
          <feColorMatrix in="dispB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blueCh" />
          <feBlend in="redCh" in2="greenCh" mode="screen" result="rg" />
          <feBlend in="rg" in2="blueCh" mode="screen" />
        </filter>
      </defs>
    </svg>
  );
}
