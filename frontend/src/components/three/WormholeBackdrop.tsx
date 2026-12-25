import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useWormholeMotion } from '../../lib/theme';
import { createLights, type Scene } from './wormholeScene';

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
    const backdrop = nebula?.getContext('2d', { alpha: false }) ?? null;
    const fx = lights.getContext('2d');
    if (!fx || (showNebula && !backdrop)) return;

    let drawLights: ReturnType<typeof createLights>;
    let worker: Worker | undefined;
    let resizeTimer: number | undefined;
    let frameId = 0;
    let enabled = playingRef.current;
    let previous = 0;
    let time = 0;
    let mouseX = 0, mouseY = 0, parallaxX = 0, parallaxY = 0;
    let flight = 0, lastScroll = window.scrollY;
    let lastSceneKey = '';

    const resize = () => {
      const scene = measureScene(cosmos.getBoundingClientRect());
      const { width, height, cx, cy, unit, ratio, mobile } = scene;
      const sceneKey = `${width}x${height}:${cx.toFixed(2)},${cy.toFixed(2)}:${unit.toFixed(2)}:${ratio.toFixed(4)}:${mobile ? 1 : 0}`;
      if (sceneKey === lastSceneKey) return;
      lastSceneKey = sceneKey;
      universe.style.transformOrigin = `${cx}px ${cy}px`;
      lights.width = Math.round(width * ratio);
      lights.height = Math.round(height * ratio);
      drawLights = createLights(fx, scene);
      drawLights(time, parallaxX, parallaxY, flight);

      if (showNebula && nebula && backdrop) {
        worker?.terminate();
        worker = new Worker(new URL('./wormholeField.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<ImageData>) => {
          nebula.width = data.width;
          nebula.height = data.height;
          backdrop.putImageData(data, 0, 0);
          if (nebula.dataset.ready !== 'true') {
            requestAnimationFrame(() => {
              if (nebula.isConnected) nebula.dataset.ready = 'true';
            });
          }
        };
        worker.postMessage(scene);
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
      playback.current = null;
      cancelAnimationFrame(frameId);
      window.clearTimeout(resizeTimer);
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
          <canvas ref={lightsRef} className="mix-blend-screen" />
        </div>
      </div>
      <div ref={shadeRef} className="wormhole-shade" />
    </div>
  );
}
