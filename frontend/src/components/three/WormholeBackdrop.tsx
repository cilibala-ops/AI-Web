import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useWormholeMotion } from '../../lib/theme';
import { createLights, type Scene } from './wormholeScene';

function measureScene(bounds: DOMRect, hero: HTMLElement | null): Scene {
  const width = Math.round(bounds.width);
  const height = Math.round(bounds.height);
  const mobile = window.innerWidth <= 670;
  const focus = hero?.querySelector('[data-wormhole-focus]')?.getBoundingClientRect();
  const heroHeight = hero?.offsetHeight ?? 500;
  const unit = mobile
    ? Math.min(window.innerWidth * 0.48, 215)
    : window.innerWidth < 900
      ? window.innerWidth * 0.27
      : Math.min(window.innerWidth * 0.25, heroHeight * 0.715);

  return {
    width, height, mobile, unit,
    cx: focus ? focus.left - bounds.left : width * 0.76,
    cy: focus ? focus.top - bounds.top + window.scrollY : height * 0.37,
    ratio: Math.min(window.devicePixelRatio || 1, 1.65, Math.sqrt(2_400_000 / (width * height))),
  };
}

// AppShell unmounts the entire scene on admin and changelog routes.
export default function WormholeBackdrop() {
  const { pathname } = useLocation();
  const home = pathname === '/';
  const { playing } = useWormholeMotion();
  const cosmosRef = useRef<HTMLDivElement>(null);
  const shadeRef = useRef<HTMLDivElement>(null);
  const nebulaRef = useRef<HTMLCanvasElement>(null);
  const lightsRef = useRef<HTMLCanvasElement>(null);
  const playback = useRef<((enabled: boolean) => void) | null>(null);

  useEffect(() => {
    const cosmos = cosmosRef.current!;
    const shade = shadeRef.current!;
    const nebula = nebulaRef.current!;
    const lights = lightsRef.current!;
    const universe = nebula.parentElement!;
    const backdrop = nebula.getContext('2d', { alpha: false });
    const fx = lights.getContext('2d');
    if (!backdrop || !fx) return;

    const hero = home ? document.querySelector<HTMLElement>('.wormhole-hero') : null;
    const telemetry = hero?.querySelector<HTMLElement>('[data-wormhole-z]');
    const scale = hero?.querySelector<HTMLElement>('.wormhole-scale');
    let drawLights: ReturnType<typeof createLights>;
    let worker: Worker | undefined;
    let resizeTimer: number | undefined;
    let frameId = 0;
    let enabled = false;
    let previous = 0;
    let time = 0;
    let mouseX = 0, mouseY = 0, parallaxX = 0, parallaxY = 0;
    let flight = 0, lastScroll = window.scrollY;

    const resize = () => {
      const scene = measureScene(cosmos.getBoundingClientRect(), hero);
      const { width, height, cx, cy, ratio } = scene;
      universe.style.transformOrigin = `${cx}px ${cy}px`;
      lights.width = Math.round(width * ratio);
      lights.height = Math.round(height * ratio);
      drawLights = createLights(fx, scene);
      drawLights(time, parallaxX, parallaxY, flight);

      worker?.terminate();
      worker = new Worker(new URL('./wormholeField.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<ImageData>) => {
        nebula.width = data.width;
        nebula.height = data.height;
        backdrop.putImageData(data, 0, 0);
      };
      worker.postMessage(scene);
    };

    const frame = (now: number) => {
      frameId = requestAnimationFrame(frame);
      if (previous && now - previous < 30) return;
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
      if (telemetry) {
        const value = 'Z ' + (time * 0.018 % 100).toFixed(2).padStart(5, '0');
        if (telemetry.textContent !== value) telemetry.textContent = value;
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
    // Live bootstrap copy can change the hero height after the first paint.
    let heroHeight = hero?.clientHeight;
    const observer = new ResizeObserver(() => {
      if (hero?.clientHeight === heroHeight) return;
      heroHeight = hero?.clientHeight;
      onResize();
    });
    if (hero) observer.observe(hero);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    document.addEventListener('visibilitychange', syncPlayback);
    return () => {
      playback.current = null;
      cancelAnimationFrame(frameId);
      window.clearTimeout(resizeTimer);
      observer.disconnect();
      worker?.terminate();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', syncPlayback);
    };
  }, [home]);

  useEffect(() => { playback.current?.(playing); }, [home, playing]);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div ref={cosmosRef} className="wormhole-cosmos">
        <div className="absolute inset-0">
          <canvas ref={nebulaRef} />
          <canvas ref={lightsRef} className="mix-blend-screen" />
        </div>
      </div>
      <div ref={shadeRef} className="wormhole-shade" />
    </div>
  );
}
