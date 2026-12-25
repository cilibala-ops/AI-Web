import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useWormholeMotion } from '../../lib/theme';
import { createGenesisRenderer, type GenesisRenderer, REVEAL_DURATION_MS } from './wormholeReveal';
import { createLights, type Scene } from './wormholeScene';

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
  const wrapWidth = mobile ? vw * 0.905 : vw <= 1050 ? vw * 0.92 : Math.min(vw * 0.874, 1240);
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
    width,
    height,
    mobile,
    unit,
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
    let genesisRaf = 0;
    let genesisActive = false;
    let genesisProgress = showNebula ? 0 : 1;
    let hasRevealed = false;
    let latestFinalBitmap: ImageBitmap | null = null;
    let activeGenesisRenderer: GenesisRenderer | null = null;
    let pendingCacheKey: string | undefined;
    let activeGenesisStep: ((now: number) => void) | null = null;
    let renderToken = 0;
    let acceptedPixels = 0;
    let disposed = false;
    let enabled = playingRef.current;
    let previous = 0;
    let time = 0;
    let mouseX = 0,
      mouseY = 0,
      parallaxX = 0,
      parallaxY = 0;
    let flight = 0,
      lastScroll = window.scrollY;
    let lastSceneKey = '';

    const releaseFinalBitmap = () => {
      latestFinalBitmap?.close();
      latestFinalBitmap = null;
    };

    const cancelGenesis = () => {
      cancelAnimationFrame(genesisRaf);
      genesisRaf = 0;
      genesisActive = false;
      activeGenesisStep = null;
      activeGenesisRenderer = null;
    };

    const schedulePersistCache = (key: string, token: number) => {
      if (!nebula) return;
      window.clearTimeout(cacheSaveTimer);
      cacheSaveTimer = window.setTimeout(() => {
        if (disposed || token !== renderToken || genesisActive) return;
        nebula.toBlob(
          (blob) => {
            void writeCachedNebula(key, blob);
          },
          'image/webp',
          0.92
        );
      }, 280);
    };

    const startOpticalGenesis = (
      bitmap: ImageBitmap,
      scene: Scene,
      fullW: number,
      fullH: number,
      token: number
    ) => {
      if (!nebula || !backdrop || disposed || token !== renderToken) return;
      const renderer = createGenesisRenderer(
        bitmap,
        fullW,
        fullH,
        scene.cx / Math.max(1, scene.width),
        scene.cy / Math.max(1, scene.height)
      );
      if (!renderer) {
        if (nebula.width !== fullW) nebula.width = fullW;
        if (nebula.height !== fullH) nebula.height = fullH;
        backdrop.drawImage(bitmap, 0, 0, fullW, fullH);
        genesisProgress = 1;
        hasRevealed = true;
        releaseFinalBitmap();
        if (pendingCacheKey) {
          const key = pendingCacheKey;
          pendingCacheKey = undefined;
          schedulePersistCache(key, token);
        }
        return;
      }

      // Render the 3.2s motion at ~320K px (CSS upscales cleanly on GPU), then swap synchronously
      // to the full 1.94M px buffer on the final frame for razor-sharp resting detail.
      if (nebula.width !== renderer.animW) nebula.width = renderer.animW;
      if (nebula.height !== renderer.animH) nebula.height = renderer.animH;

      cancelGenesis();
      genesisActive = true;
      genesisProgress = 0;
      activeGenesisRenderer = renderer;
      let startAt = 0;

      const step = (now: number) => {
        if (disposed || token !== renderToken) {
          cancelGenesis();
          return;
        }
        if (!startAt) startAt = now;
        const norm = Math.min(1, (now - startAt) / REVEAL_DURATION_MS);
        genesisProgress = norm;

        if (norm < 1) {
          renderer.renderFrame(backdrop, norm);
          return;
        }

        const sharpSource = latestFinalBitmap ?? bitmap;
        if (nebula.width !== fullW) nebula.width = fullW;
        if (nebula.height !== fullH) nebula.height = fullH;
        backdrop.setTransform(1, 0, 0, 1, 0, 0);
        backdrop.globalCompositeOperation = 'source-over';
        backdrop.globalAlpha = 1;
        backdrop.imageSmoothingEnabled = true;
        backdrop.imageSmoothingQuality = 'high';
        backdrop.drawImage(sharpSource, 0, 0, fullW, fullH);
        genesisProgress = 1;
        genesisActive = false;
        activeGenesisStep = null;
        activeGenesisRenderer = null;
        hasRevealed = true;
        releaseFinalBitmap();
        if (pendingCacheKey) {
          const key = pendingCacheKey;
          pendingCacheKey = undefined;
          schedulePersistCache(key, token);
        }
      };

      activeGenesisStep = step;
      syncPlayback();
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
      // Preview and full-size decodes can complete in either order within one scene.
      const acceptResolution = (image: ImageBitmap | ImageData) => {
        const pixels = image.width * image.height;
        if (disposed || token !== renderToken || pixels < acceptedPixels) return false;
        acceptedPixels = pixels;
        return true;
      };
      const syncSize = (w: number, h: number) => {
        if (nebula.width !== w) nebula.width = w;
        if (nebula.height !== h) nebula.height = h;
      };

      if (typeof createImageBitmap === 'function') {
        try {
          const bitmap = await createImageBitmap(source);
          if (!acceptResolution(bitmap)) {
            bitmap.close();
            return false;
          }
          if (persistKey) pendingCacheKey = persistKey;

          const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (!hasRevealed && !reducedMotion) {
            releaseFinalBitmap();
            latestFinalBitmap = bitmap;
            if (!genesisActive) {
              startOpticalGenesis(bitmap, scene, fullW, fullH, token);
            } else {
              activeGenesisRenderer?.updateSharpSource(bitmap);
            }
            return true;
          }

          cancelGenesis();
          releaseFinalBitmap();
          genesisProgress = 1;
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

      if (source instanceof ImageData && acceptResolution(source)) {
        cancelGenesis();
        releaseFinalBitmap();
        genesisProgress = 1;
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
      acceptedPixels = 0;
      universe.style.transformOrigin = `${cx}px ${cy}px`;
      lights.width = Math.round(width * ratio);
      lights.height = Math.round(height * ratio);
      drawLights = createLights(fx, scene);
      drawLights(time, parallaxX, parallaxY, flight, showNebula ? genesisProgress : 1);

      if (showNebula && nebula && backdrop) {
        const fullScale = Math.min(ratio, Math.sqrt(1_940_000 / Math.max(1, width * height)));
        const fullW = Math.max(1, Math.round(width * fullScale));
        const fullH = Math.max(1, Math.round(height * fullScale));

        worker?.terminate();
        worker = undefined;
        cancelGenesis();
        releaseFinalBitmap();
        pendingCacheKey = undefined;
        window.clearTimeout(cacheSaveTimer);

        void (async () => {
          const cached = await readCachedNebula(sceneKey);
          if (disposed || token !== renderToken) return;
          if (cached && (await paintNebula(cached, scene, fullW, fullH, token))) {
            return;
          }
          if (disposed || token !== renderToken) return;
          worker = new Worker(new URL('./wormholeField.worker.ts', import.meta.url), {
            type: 'module',
          });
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
      // Unthrottled during the 3.2s genesis intro for butter-smooth 60/120Hz playback;
      // 11ms cap in steady state avoids false 60Hz frame drops while keeping 120Hz displays at 60fps.
      if (!genesisActive && previous && now - previous < 11) return;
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
      if (genesisActive && activeGenesisStep) {
        activeGenesisStep(now);
      }
      drawLights(time, parallaxX, parallaxY, flight, showNebula ? genesisProgress : 1);
      const { telemetryText, scale } = hudRef.current;
      if (telemetryText) {
        const value = 'Z ' + ((time * 0.018) % 100).toFixed(2).padStart(5, '0');
        if (telemetryText.nodeValue !== value) telemetryText.nodeValue = value;
        scale?.style.setProperty('--progress', 11 + ((time * 0.009) % 1) * 78 + '%');
      }
    };

    const driveStandaloneGenesis = (now: number) => {
      if (!genesisActive || !activeGenesisStep || disposed || (enabled && !document.hidden)) {
        genesisRaf = 0;
        return;
      }
      activeGenesisStep(now);
      drawLights(time, parallaxX, parallaxY, flight, showNebula ? genesisProgress : 1);
      if (genesisActive && !document.hidden) {
        genesisRaf = requestAnimationFrame(driveStandaloneGenesis);
      } else {
        genesisRaf = 0;
      }
    };

    const syncPlayback = () => {
      cancelAnimationFrame(frameId);
      cancelAnimationFrame(genesisRaf);
      genesisRaf = 0;
      previous = 0;
      if (document.hidden) return;
      if (enabled) {
        frameId = requestAnimationFrame(frame);
      } else if (genesisActive && activeGenesisStep) {
        genesisRaf = requestAnimationFrame(driveStandaloneGenesis);
      }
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
    const onPointerLeave = () => {
      mouseX = mouseY = 0;
    };
    const onScroll = () => {
      const y = window.scrollY;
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
      cancelGenesis();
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

  useEffect(() => {
    playback.current?.(playing);
  }, [playing]);

  return (
    <div
      aria-hidden="true"
      className="wormhole-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <div ref={cosmosRef} className="wormhole-cosmos">
        <div ref={universeRef} className="wormhole-universe absolute inset-0">
          {showNebula && <canvas ref={nebulaRef} className="wormhole-nebula" />}
          <canvas
            ref={lightsRef}
            className={`wormhole-lights${showNebula ? ' mix-blend-screen' : ''}`}
          />
        </div>
      </div>
      <div className="wormhole-shade" />
    </div>
  );
}
