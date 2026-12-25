import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useWormholeMotion } from '../../lib/theme';
import { createLights, type Scene } from './wormholeScene';
import { createNebulaReveal, REVEAL_DURATION_MS } from './wormholeReveal';

const NEBULA_CACHE_NAME = 'yellven-wormhole-nebula-v1';
const MAX_CACHED_NEBULAS = 3;

function nebulaCacheUrl(sceneKey: string): string {
  return `${window.location.origin}/__wormhole-nebula-cache/v1/${encodeURIComponent(sceneKey)}`;
}

async function readCachedNebula(sceneKey: string): Promise<Blob | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await window.caches.open(NEBULA_CACHE_NAME);
    const hit = await cache.match(nebulaCacheUrl(sceneKey));
    return hit ? await hit.blob() : null;
  } catch {
    return null;
  }
}

async function writeCachedNebula(sceneKey: string, blob: Blob | null): Promise<void> {
  if (!blob || typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await window.caches.open(NEBULA_CACHE_NAME);
    const url = nebulaCacheUrl(sceneKey);
    await cache.put(
      url,
      new Response(blob, {
        headers: { 'Content-Type': blob.type || 'image/webp' },
      })
    );
    const keys = await cache.keys();
    if (keys.length > MAX_CACHED_NEBULAS) {
      await Promise.all(
        keys
          .filter((req) => req.url !== url)
          .slice(0, keys.length - MAX_CACHED_NEBULAS)
          .map((req) => cache.delete(req))
      );
    }
  } catch {
    // Ignore storage quota or private browsing cache restrictions.
  }
}

function measureScene(bounds: DOMRect): Scene {
  const width = Math.round(bounds.width);
  const height = Math.round(bounds.height);
  const vw = window.innerWidth;
  const mobile = vw <= 670;
  const wrapWidth = mobile
    ? vw * 0.905
    : vw <= 1050
      ? vw * 0.92
      : Math.min(vw * 0.874, 1240);
  const wrapLeft = (vw - wrapWidth) * 0.5;
  const heroTop = vw <= 860 ? 69 : 82;
  const heroHeight = vw <= 860 ? 442 : Math.min(540, Math.max(456, vw * 0.365));
  const orbitHeight = Math.min(335, Math.max(245, vw * 0.65));
  const unit = mobile
    ? Math.min(vw * 0.48, 215)
    : vw < 900
      ? vw * 0.27
      : Math.min(vw * 0.25, heroHeight * 0.715);

  return {
    width, height, mobile, unit,
    cx: wrapLeft + wrapWidth * (mobile ? 0.56 : 0.765) - bounds.left,
    cy: heroTop + (mobile ? orbitHeight * 0.43 : heroHeight * 0.445) - bounds.top,
    ratio: Math.min(window.devicePixelRatio || 1, 1.65, Math.sqrt(2_400_000 / (width * height))),
  };
}

// AppShell unmounts the entire scene on admin and changelog routes.
export default function WormholeBackdrop({ showNebula = true }: { showNebula?: boolean }) {
  const { pathname } = useLocation();
  const home = pathname === '/';
  const { playing } = useWormholeMotion();
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const cosmosRef = useRef<HTMLDivElement>(null);
  const universeRef = useRef<HTMLDivElement>(null);
  const shadeRef = useRef<HTMLDivElement>(null);
  const nebulaRef = useRef<HTMLCanvasElement>(null);
  const lightsRef = useRef<HTMLCanvasElement>(null);
  const hudRef = useRef<{ telemetryText: Text | null; scale: HTMLElement | null }>({
    telemetryText: null,
    scale: null,
  });
  const playback = useRef<((enabled: boolean) => void) | null>(null);

  useEffect(() => {
    if (!home) {
      hudRef.current = { telemetryText: null, scale: null };
      return;
    }
    const hero = document.querySelector<HTMLElement>('.wormhole-hero');
    const telemetry = hero?.querySelector<HTMLElement>('[data-wormhole-z]') ?? null;
    let telemetryText: Text | null = null;
    if (telemetry) {
      if (telemetry.firstChild instanceof Text && telemetry.childNodes.length === 1) {
        telemetryText = telemetry.firstChild;
      } else {
        telemetryText = document.createTextNode(telemetry.textContent || '');
        telemetry.replaceChildren(telemetryText);
      }
    }
    hudRef.current = {
      telemetryText,
      scale: hero?.querySelector<HTMLElement>('.wormhole-scale') ?? null,
    };
  }, [home]);

  useEffect(() => {
    const cosmos = cosmosRef.current!;
    const universe = universeRef.current!;
    const shade = shadeRef.current!;
    const nebula = showNebula ? nebulaRef.current : null;
    const lights = lightsRef.current!;
    const backdrop = nebula?.getContext('2d') ?? null;
    const fx = lights.getContext('2d');
    if (!fx || (showNebula && !backdrop)) return;

    let drawLights: ReturnType<typeof createLights>;
    let worker: Worker | undefined;
    let resizeTimer: number | undefined;
    let cacheSaveTimer: number | undefined;
    let frameId = 0;
    let revealRaf = 0;
    let revealActive = false;
    let hasRevealed = false;
    let latestFinalBitmap: ImageBitmap | null = null;
    let pendingCacheKey: string | undefined;
    let renderToken = 0;
    let disposed = false;
    let enabled = playingRef.current;
    let previous = 0;
    let time = 0;
    let mouseX = 0, mouseY = 0, parallaxX = 0, parallaxY = 0;
    let flight = 0, lastScroll = window.scrollY;
    let lastSceneKey = '';

    const releaseFinalBitmap = () => {
      latestFinalBitmap?.close();
      latestFinalBitmap = null;
    };

    const cancelReveal = () => {
      cancelAnimationFrame(revealRaf);
      revealRaf = 0;
      revealActive = false;
    };

    const schedulePersistCache = (key: string, token: number) => {
      if (!nebula) return;
      window.clearTimeout(cacheSaveTimer);
      cacheSaveTimer = window.setTimeout(() => {
        if (disposed || token !== renderToken || revealActive) return;
        nebula.toBlob((blob) => { void writeCachedNebula(key, blob); }, 'image/webp', 0.92);
      }, 280);
    };

    const startGenerativeReveal = (
      bitmap: ImageBitmap,
      scene: Scene,
      fullW: number,
      fullH: number,
      token: number
    ) => {
      if (!nebula || !backdrop || disposed || token !== renderToken) return;
      const animScale = Math.min(1, Math.sqrt(180_000 / Math.max(1, fullW * fullH)));
      const animW = Math.max(1, Math.round(fullW * animScale));
      const animH = Math.max(1, Math.round(fullH * animScale));
      const animCanvas = document.createElement('canvas');
      animCanvas.width = animW;
      animCanvas.height = animH;
      const animCtx = animCanvas.getContext('2d', { willReadFrequently: true });
      if (!animCtx) {
        if (nebula.width !== fullW) nebula.width = fullW;
        if (nebula.height !== fullH) nebula.height = fullH;
        backdrop.drawImage(bitmap, 0, 0, fullW, fullH);
        hasRevealed = true;
        releaseFinalBitmap();
        if (pendingCacheKey) {
          const key = pendingCacheKey;
          pendingCacheKey = undefined;
          schedulePersistCache(key, token);
        }
        return;
      }

      animCtx.drawImage(bitmap, 0, 0, animW, animH);
      const src = animCtx.getImageData(0, 0, animW, animH).data;
      const animCx = (scene.cx / Math.max(1, scene.width)) * animW;
      const animCy = (scene.cy / Math.max(1, scene.height)) * animH;
      const controller = createNebulaReveal(src, animW, animH, animCx, animCy);
      const frameImage = new ImageData(
        new Uint8ClampedArray(controller.output.buffer) as Uint8ClampedArray<ArrayBuffer>,
        animW,
        animH
      );

      if (nebula.width !== fullW) nebula.width = fullW;
      if (nebula.height !== fullH) nebula.height = fullH;

      cancelReveal();
      revealActive = true;
      let startAt = 0;

      const step = (now: number) => {
        if (disposed || token !== renderToken) {
          cancelReveal();
          return;
        }
        if (!startAt) startAt = now;
        const norm = Math.min(1, (now - startAt) / REVEAL_DURATION_MS);
        controller.renderFrame(norm);
        frameImage.data.set(controller.output);
        animCtx.putImageData(frameImage, 0, 0);

        backdrop.globalAlpha = 1;
        backdrop.clearRect(0, 0, fullW, fullH);
        backdrop.imageSmoothingEnabled = true;
        backdrop.imageSmoothingQuality = 'high';
        backdrop.drawImage(animCanvas, 0, 0, fullW, fullH);

        if (norm > 0.86 && latestFinalBitmap) {
          const blend = (norm - 0.86) / 0.14;
          backdrop.globalAlpha = blend * blend * (3 - 2 * blend);
          backdrop.drawImage(latestFinalBitmap, 0, 0, fullW, fullH);
          backdrop.globalAlpha = 1;
        }

        if (norm < 1) {
          revealRaf = requestAnimationFrame(step);
          return;
        }

        if (latestFinalBitmap) {
          backdrop.globalAlpha = 1;
          backdrop.drawImage(latestFinalBitmap, 0, 0, fullW, fullH);
        }
        revealActive = false;
        revealRaf = 0;
        hasRevealed = true;
        releaseFinalBitmap();
        if (pendingCacheKey) {
          const key = pendingCacheKey;
          pendingCacheKey = undefined;
          schedulePersistCache(key, token);
        }
      };

      revealRaf = requestAnimationFrame(step);
    };

    const paintNebula = async (
      source: ImageData | Blob,
      scene: Scene,
      fullW: number,
      fullH: number,
      token: number,
      persistKey?: string
    ): Promise<boolean> => {
      if (!nebula || !backdrop || disposed || token !== renderToken) return false;
      const syncSize = (w: number, h: number) => {
        if (nebula.width !== w) nebula.width = w;
        if (nebula.height !== h) nebula.height = h;
      };

      if (typeof createImageBitmap === 'function') {
        try {
          const bitmap = await createImageBitmap(source);
          if (disposed || token !== renderToken) {
            bitmap.close();
            return false;
          }
          if (persistKey) pendingCacheKey = persistKey;

          const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (!hasRevealed && !reducedMotion) {
            releaseFinalBitmap();
            latestFinalBitmap = bitmap;
            if (!revealActive) {
              startGenerativeReveal(bitmap, scene, fullW, fullH, token);
            }
            return true;
          }

          cancelReveal();
          releaseFinalBitmap();
          syncSize(fullW, fullH);
          backdrop.globalAlpha = 1;
          backdrop.imageSmoothingEnabled = true;
          backdrop.imageSmoothingQuality = 'high';
          backdrop.drawImage(bitmap, 0, 0, fullW, fullH);
          bitmap.close();
          hasRevealed = true;
          if (pendingCacheKey) {
            const key = pendingCacheKey;
            pendingCacheKey = undefined;
            schedulePersistCache(key, token);
          }
          return true;
        } catch {
          // Fall back to direct ImageData paint below.
        }
      }

      if (source instanceof ImageData && !disposed && token === renderToken) {
        syncSize(source.width, source.height);
        backdrop.putImageData(source, 0, 0);
        hasRevealed = true;
        return true;
      }
      return false;
    };

    const resize = () => {
      const scene = measureScene(cosmos.getBoundingClientRect());
      const { width, height, cx, cy, unit, ratio, mobile } = scene;
      const sceneKey = `${width}x${height}:${cx.toFixed(2)},${cy.toFixed(2)}:${unit.toFixed(2)}:${ratio.toFixed(4)}:${mobile ? 1 : 0}`;
      if (sceneKey === lastSceneKey) return;
      lastSceneKey = sceneKey;
      const token = ++renderToken;
      universe.style.transformOrigin = `${cx}px ${cy}px`;
      lights.width = Math.round(width * ratio);
      lights.height = Math.round(height * ratio);
      drawLights = createLights(fx, scene);
      drawLights(time, parallaxX, parallaxY, flight);

      if (showNebula && nebula && backdrop) {
        const fullScale = Math.min(ratio, Math.sqrt(1_940_000 / Math.max(1, width * height)));
        const fullW = Math.max(1, Math.round(width * fullScale));
        const fullH = Math.max(1, Math.round(height * fullScale));

        worker?.terminate();
        worker = undefined;
        cancelReveal();
        releaseFinalBitmap();
        pendingCacheKey = undefined;
        window.clearTimeout(cacheSaveTimer);

        void (async () => {
          const cached = await readCachedNebula(sceneKey);
          if (disposed || token !== renderToken) return;
          if (cached && await paintNebula(cached, scene, fullW, fullH, token)) {
            return;
          }
          if (disposed || token !== renderToken) return;
          worker = new Worker(new URL('./wormholeField.worker.ts', import.meta.url), { type: 'module' });
          worker.onmessage = ({ data }: MessageEvent<ImageData>) => {
            if (disposed || token !== renderToken) return;
            const isFull = data.width >= fullW - 1 && data.height >= fullH - 1;
            void paintNebula(data, scene, fullW, fullH, token, isFull ? sceneKey : undefined);
          };
          worker.postMessage(scene);
        })();
      }
    };

    const frame = (now: number) => {
      frameId = requestAnimationFrame(frame);
      if (previous && now - previous < 14) return;
      const dt = previous ? Math.min(0.055, (now - previous) / 1000) : 0.016;
      previous = now;
      time += dt;
      parallaxX += (mouseX - parallaxX) * (1 - Math.exp(-dt * 3));
      parallaxY += (mouseY - parallaxY) * (1 - Math.exp(-dt * 3));
      flight *= Math.exp(-dt * 2.6);
      const x = parallaxX + Math.sin(time * 0.126) * 2.2;
      const y = parallaxY + Math.cos(time * 0.16) * 1.8;
      const zoom = 1.006 + Math.sin(time * 0.115) * 0.004 + flight * 0.027;
      universe.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${zoom})`;
      drawLights(time, parallaxX, parallaxY, flight);
      const { telemetryText, scale } = hudRef.current;
      if (telemetryText) {
        const value = 'Z ' + (time * 0.018 % 100).toFixed(2).padStart(5, '0');
        if (telemetryText.nodeValue !== value) telemetryText.nodeValue = value;
        scale?.style.setProperty('--progress', (11 + (time * 0.009 % 1) * 78) + '%');
      }
    };

    const syncPlayback = () => {
      cancelAnimationFrame(frameId);
      previous = 0;
      if (enabled && !document.hidden) frameId = requestAnimationFrame(frame);
    };
    playback.current = (value) => {
      enabled = value;
      syncPlayback();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!enabled || event.pointerType === 'touch') return;
      mouseX = (event.clientX / window.innerWidth - 0.5) * 15;
      mouseY = (event.clientY / window.innerHeight - 0.5) * 12;
    };
    const onPointerLeave = () => { mouseX = mouseY = 0; };
    const onScroll = () => {
      const y = window.scrollY;
      shade.style.setProperty('--dim', String(Math.min(1, Math.max(0, y / 570))));
      if (enabled) flight = Math.min(1.6, flight + Math.abs(y - lastScroll) * 0.0013);
      lastScroll = y;
    };
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 170);
    };

    resize();
    onScroll();
    syncPlayback();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    document.addEventListener('visibilitychange', syncPlayback);
    return () => {
      disposed = true;
      renderToken++;
      playback.current = null;
      cancelAnimationFrame(frameId);
      cancelReveal();
      releaseFinalBitmap();
      window.clearTimeout(resizeTimer);
      window.clearTimeout(cacheSaveTimer);
      worker?.terminate();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', syncPlayback);
    };
  }, [showNebula]);

  useEffect(() => { playback.current?.(playing); }, [playing]);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div ref={cosmosRef} className="wormhole-cosmos">
        <div ref={universeRef} className="absolute inset-0">
          {showNebula && <canvas ref={nebulaRef} className="wormhole-nebula" />}
          <canvas ref={lightsRef} className="wormhole-lights mix-blend-screen" />
        </div>
      </div>
      <div ref={shadeRef} className="wormhole-shade" />
    </div>
  );
}
