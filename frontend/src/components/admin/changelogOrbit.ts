import type { ChangelogEntry } from '../../lib/api';
import { bend, type Camera, createWormhole, projectPoint } from './changelogWormhole';

const tau = Math.PI * 2;
const clamp = (x: number, min = 0, max = 1) => Math.max(min, Math.min(max, x));
type Point = { x: number; y: number; scale: number };

const colors = { ink: '#ffffff', major: '#7be8ff', milestone: '#ffd27d', minor: '#dff6ff' };

// All depth coordinates (including the camera position) are measured in node intervals.
export function createOrbit(
  stage: HTMLElement,
  navigate: (index: number, inspect?: boolean) => void
) {
  const canvas = stage.querySelector<HTMLCanvasElement>('.log-overlay')!;
  const wormhole = createWormhole(stage.querySelector<HTMLCanvasElement>('.log-webgl')!, schedule);
  const ctx = canvas.getContext('2d')!;
  const hud = stage.querySelector<HTMLElement>('.log-position')!;
  const ruler = stage.querySelector<HTMLElement>('.log-scale')!;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const camera: Camera = { x: 0, y: 0, z: 0, bank: 0 };
  const milestones = new Float32Array(4);
  let entries: ChangelogEntry[] = [];
  let tags: HTMLElement[] = [];
  let buttons: HTMLButtonElement[] = [];
  let widths: number[] = [];
  const projections: Point[] = [];
  let w = 0,
    h = 0,
    dpr = 0,
    frame = 0,
    lastTime = 0,
    time = 0;
  let focus = 0,
    position = 0,
    velocity = 0,
    expansion = 0;
  let inspecting = false,
    paused = false,
    visible = true;
  let pointer: { id: number; x: number; y: number; time: number; speed: number } | null = null;
  // Keep this set through the click browsers can dispatch after pointerup.
  let dragged = false;

  function project(t: number): Point {
    const x = 0.31 * (-Math.cos(t * 1.92 + 0.53) + 0.09 * Math.sin(t * 3));
    const y = 0.455 + 0.012 * Math.sin(t * 2.7);
    return projectPoint(camera, w, h, t, x, y);
  }

  function line(
    x: number,
    y: number,
    x2: number,
    y2: number,
    color: string,
    alpha: number,
    width = 1
  ) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function ring(
    x: number,
    y: number,
    radius: number,
    ratio: number,
    color: string,
    alpha: number,
    width = 1
  ) {
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * ratio, camera.bank, 0, tau);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = alpha;
    ctx.stroke();
  }

  function glow(x: number, y: number, radius: number, ratio: number, color: string, alpha: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ratio);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    g.addColorStop(0, color);
    g.addColorStop(1, color + '00');
    ctx.fillStyle = g;
    ctx.globalAlpha = alpha;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    ctx.restore();
  }

  let track:
    | (Camera & { w: number; h: number; start: number; end: number; path: Path2D })
    | undefined;
  function trajectory(start: number, end: number) {
    if (
      track &&
      track.x === camera.x &&
      track.y === camera.y &&
      track.z === camera.z &&
      track.bank === camera.bank &&
      track.w === w &&
      track.h === h &&
      track.start === start &&
      track.end === end
    )
      return track.path;
    const path = new Path2D();
    const steps = Math.ceil((end - start) * 36);
    for (let i = 0; i <= steps; ++i) {
      const p = project(start + (i * (end - start)) / steps);
      if (i === 0) path.moveTo(p.x, p.y);
      else path.lineTo(p.x, p.y);
    }
    track = { ...camera, w, h, start, end, path };
    return path;
  }

  function pulseTrack(start: number, end: number) {
    if (end <= start) return;
    const path = trajectory(start, end);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Layered additive plasma filament matching the wormhole's native ice-blue/white energy.
    ctx.strokeStyle = '#3898ff';
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 9;
    ctx.stroke(path);
    ctx.strokeStyle = '#7be8ff';
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 3.2;
    ctx.stroke(path);
    ctx.strokeStyle = '#eefaff';
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = 1.15;
    ctx.stroke(path);

    // Subtle luminous plasma pulses flowing forward from origin to destination.
    const spacing = 2.0;
    const phase = (time * 0.54) % spacing;
    for (
      let head = Math.floor(start / spacing) * spacing + phase;
      head < end + 0.25;
      head += spacing
    ) {
      for (let i = 1; i <= 8; ++i) {
        const t = head - (8 - i) * 0.02;
        if (t < start || t > end) continue;
        const p = project(Math.max(start, t - 0.022));
        const q = project(t);
        line(p.x, p.y, q.x, q.y, '#dff6ff', (i / 8) ** 2 * 0.8, Math.max(0.9, q.scale * i * 0.3));
      }
      if (head >= start && head <= end) {
        const p = project(head);
        glow(p.x, p.y, 14 * p.scale, 1, '#7be8ff', 0.65);
        glow(p.x, p.y, 4.2 * p.scale, 1, colors.ink, 0.95);
      }
    }
    ctx.restore();
  }

  function beacon(i: number, p: Point) {
    const { x, y, scale } = p;
    const level = entries[i].level;
    const color = colors[level];
    const alpha = clamp(scale * 1.7, 0.22);
    const pulse = (time * 0.47 + i * 0.3) % 1;
    const size = Math.max(2.2, scale * (level === 'minor' ? 4.2 : 7.2));
    if (level === 'milestone' || i === focus) {
      glow(x, y, size * 8, 0.38, color, alpha * 0.44);
      ring(x, y, size * (2.4 + pulse), 1, color, 0.74 * (1 - pulse) * alpha);
    }
    glow(x, y, size * 5, 1, color, 0.66 * alpha);
    if (level !== 'minor' || i === focus) ring(x, y, size * 1.75, 1, color, alpha, 1.3);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, tau);
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.fill();
    ctx.fillStyle = colors.ink;
    ctx.beginPath();
    ctx.arc(x, y, size * 0.48, 0, tau);
    ctx.fill();
  }

  type Offset = { x: number; y: number };
  let visibleTags = new Map<number, Offset>();
  const activeGap = 40;
  let compactHeight = 0,
    detailWidth = 0,
    detailHeight = 0;
  let origin: Offset | undefined;

  function measureTags() {
    if (!w || !h) return;
    widths = buttons.map((button) => button.offsetWidth);
    compactHeight = buttons[0]?.offsetHeight ?? 0;
  }

  function measureDetail() {
    if (!w || !h || !inspecting) return;
    const detail = stage.querySelector<HTMLElement>('.log-detail');
    if (detail) {
      detailWidth = detail.offsetWidth;
      const body = detail.querySelector<HTMLElement>('.log-body')!;
      detailHeight =
        body.scrollHeight +
        detail.querySelector('header')!.offsetHeight +
        detail.querySelector('footer')!.offsetHeight +
        2;
    }
  }

  type TagStyle = 'transform' | 'width' | 'height' | 'opacity' | 'visibility';
  const lastStyles = new WeakMap<HTMLElement, Partial<Record<TagStyle, string>>>();
  function writeStyle(tag: HTMLElement, key: TagStyle, value: string) {
    let last = lastStyles.get(tag);
    if (!last) {
      last = {};
      lastStyles.set(tag, last);
    }
    if (last[key] === value) return;
    tag.style[key] = value;
    last[key] = value;
  }

  function placeTags(start: number, end: number) {
    const boxes: { left: number; right: number; top: number; bottom: number }[] = [];
    const shown = new Map<number, Offset>();
    function place(i: number) {
      const p = projections[i];
      const selected = i === focus;
      const amount = selected ? expansion * expansion * (3 - 2 * expansion) : 0;
      if (p.scale < 0.38 || p.y > h - 4 || p.x < 5 || p.x > w - 5) return;
      const width = Math.min(w - 32, widths[i] + (detailWidth - widths[i]) * amount);
      const gap = selected || entries[i].level === 'milestone' ? activeGap : 26;
      // Keep the bottom edge above the beacon even while flying in from the distance.
      const maxHeight = Math.max(compactHeight, p.y - gap - 56);
      const height = compactHeight + (Math.min(detailHeight, maxHeight) - compactHeight) * amount;
      const side = p.x < w / 2 ? -1 : 1;
      const outside = side * (width / 2 + 18);
      const offsets = selected ? [0] : [outside, -outside, 0];
      for (const offset of offsets) {
        // Morph from the actual clicked tag, including its offset from the beacon.
        const dx = selected && inspecting && origin ? origin.x * (1 - amount) : offset;
        const dy = selected && inspecting && origin ? origin.y * (1 - amount) : 0;
        const left = clamp(p.x + dx - width / 2, 16, w - width - 16);
        const right = left + width;
        let top = clamp(p.y - gap - height + dy, 56, h - height - 16);
        if (!selected && i + 1 <= end) {
          const next = projections[i + 1];
          if (
            next.x > left - 12 &&
            next.x < right + 12 &&
            next.y > top - 12 &&
            next.y < top + height + 12
          ) {
            // On narrow stages lift the nearer tag rather than skipping straight to distant nodes.
            if (w >= 480) continue;
            top = Math.max(56, next.y - height - 16);
          }
        }
        const bottom = top + height;
        if (
          boxes.some(
            (b) =>
              bottom + 8 > b.top && top - 8 < b.bottom && right + 9 > b.left && left - 9 < b.right
          )
        )
          continue;
        boxes.push({ left, right, top, bottom });
        const tag = tags[i];
        writeStyle(tag, 'transform', `translate3d(${left.toFixed(2)}px,${top.toFixed(2)}px,0)`);
        writeStyle(tag, 'width', width + 'px');
        writeStyle(tag, 'height', height + 'px');
        writeStyle(
          tag,
          'opacity',
          String(selected ? 1 : clamp(p.scale * 2.1, 0.83) * (inspecting ? 0.74 : 1))
        );
        writeStyle(tag, 'visibility', 'visible');
        shown.set(i, { x: left + width / 2 - p.x, y: bottom + activeGap - p.y });
        const x = clamp(p.x, left + 9, right - 9);
        const color = colors[entries[i].level];
        line(p.x, p.y, x, bottom, color, selected ? 0.19 : 0.1, selected ? 6 : 3);
        line(p.x, p.y, x, bottom, color, selected ? 1 : 0.78, selected ? 1.6 : 1);
        if (selected) glow(x, bottom, 11, 1, color, 0.8);
        return;
      }
    }
    if (focus >= start && focus <= end) place(focus);
    for (let i = Math.ceil(start); i <= Math.floor(end); i++) if (i !== focus) place(i);
    for (const i of visibleTags.keys())
      if (!shown.has(i)) writeStyle(tags[i], 'visibility', 'hidden');
    visibleTags = shown;
  }

  function draw() {
    if (!entries.length || !w || !h) return;
    const last = entries.length - 1;
    // Keep the penultimate node in view when arriving at the destination.
    const approach = Math.min(2, last);
    camera.z = position - Math.max(0, position - (last - approach)) * 0.55;
    const center = bend(camera.z);
    camera.x = center.x * 0.78;
    camera.y = center.y * 0.85;
    camera.bank = Math.sin(position * 1.92) * clamp(velocity * 0.014, -0.055, 0.055);
    const start = Math.max(0, camera.z - 1.48);
    const end = Math.min(last, camera.z + 8);
    milestones.fill(-100);
    let gate = 0;
    for (
      let i = Math.max(0, Math.floor(camera.z) - 1);
      i <= Math.min(last, camera.z + 11) && gate < milestones.length;
      i++
    ) {
      if (entries[i].level === 'milestone') milestones[gate++] = i;
    }
    wormhole.draw({ camera, time, velocity, reduced: motion.matches, milestones });
    ctx.clearRect(0, 0, w, h);
    pulseTrack(start, end);
    for (let i = Math.floor(end); i >= Math.ceil(start); i--) {
      projections[i] = project(i);
      beacon(i, projections[i]);
    }
    placeTags(start, end);
    const progress = last ? position / last : 0;
    const reading = `Z ${position.toFixed(2).padStart(5, '0')}　/　${(progress * 100).toFixed(1)}%`;
    if (hud.textContent !== reading) {
      hud.textContent = reading;
      ruler.style.setProperty('--progress', progress * 100 + '%');
    }
  }

  let canvasBounds: DOMRect | null = null;
  let hoverFrame = 0;
  let pendingHover: { clientX: number; clientY: number; touch: boolean } | null = null;

  function refreshCanvasBounds() {
    canvasBounds = canvas.getBoundingClientRect();
  }

  function beaconAtCoords(clientX: number, clientY: number, touch: boolean) {
    const bounds = canvasBounds ?? canvas.getBoundingClientRect();
    canvasBounds = bounds;
    let nearest = -1,
      distance = touch ? 22 : 14;
    for (
      let i = Math.max(0, Math.ceil(camera.z - 1.48));
      i <= Math.min(entries.length - 1, camera.z + 8);
      ++i
    ) {
      const p = project(i);
      const d = Math.hypot(clientX - bounds.left - p.x, clientY - bounds.top - p.y);
      if (d < distance) {
        distance = d;
        nearest = i;
      }
    }
    return nearest;
  }

  function beaconAt(e: MouseEvent) {
    refreshCanvasBounds();
    return beaconAtCoords(
      e.clientX,
      e.clientY,
      e instanceof PointerEvent && e.pointerType === 'touch'
    );
  }

  function pointerDown(e: PointerEvent) {
    if (pointer || !e.isPrimary || e.button !== 0) return;
    dragged = false;
    if (paused || entries.length < 2) return;
    refreshCanvasBounds();
    canvas.setPointerCapture(e.pointerId);
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, speed: 0 };
  }

  function pointerMove(e: PointerEvent) {
    if (!pointer && !paused && e.pointerType === 'mouse') {
      pendingHover = { clientX: e.clientX, clientY: e.clientY, touch: false };
      if (!hoverFrame) {
        hoverFrame = requestAnimationFrame(() => {
          hoverFrame = 0;
          if (!pendingHover || pointer || paused) return;
          canvas.style.cursor =
            beaconAtCoords(pendingHover.clientX, pendingHover.clientY, pendingHover.touch) >= 0
              ? 'pointer'
              : '';
        });
      }
    }
    if (!pointer || pointer.id !== e.pointerId) return;
    const dy = e.clientY - pointer.y;
    if (!dragged) {
      if (Math.hypot(e.clientX - pointer.x, dy) < 6) return;
      dragged = true;
      canvas.style.cursor = '';
      canvas.dataset.dragging = '';
      if (inspecting) navigate(focus);
    }
    // Measure actual travel so reversing at either end responds immediately.
    const next = clamp(position + dy / clamp(h * 0.2, 100, 160), 0, entries.length - 1);
    const dt = Math.max(0.001, (e.timeStamp - pointer.time) / 1000);
    const speed = (next - position) / dt;
    pointer.speed += (speed - pointer.speed) * (1 - Math.exp(-dt / 0.045));
    pointer.time = e.timeStamp;
    pointer.y = e.clientY;
    position = next;
    schedule();
  }

  function releasePointer() {
    if (!pointer) return;
    const { id } = pointer;
    pointer = null;
    delete canvas.dataset.dragging;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }

  function pointerEnd(e: PointerEvent) {
    if (!pointer || pointer.id !== e.pointerId) return;
    const released = e.type === 'pointerup';
    if (released) pointerMove(e);
    if (dragged) {
      // Project only a short flick and let the existing spring finish the trip.
      velocity = released && !motion.matches ? clamp(pointer.speed, -6, 6) : 0;
      const target = clamp(Math.round(position + velocity * 0.08), 0, entries.length - 1);
      navigate(target);
      schedule();
    }
    releasePointer();
  }

  function tick(now: number) {
    frame = 0;
    const dt = Math.min(0.04, (now - lastTime) / 1000);
    lastTime = now;
    if (motion.matches) {
      if (!pointer || !dragged) position = focus;
      expansion = Number(inspecting);
      velocity = time = 0;
    } else if (!paused) {
      time += dt;
      const decay = Math.exp(-9 * dt);
      expansion = clamp(expansion + (inspecting ? 1 : -1) * dt * 3.5);
      if (pointer && dragged) {
        // Fade streaks and banking when the pointer comes to rest.
        velocity = pointer.speed * Math.exp(-Math.max(0, now - pointer.time) / 45);
      } else {
        // Exact critically damped spring integration, even at variable frame rates.
        const distance = position - focus;
        const impulse = (velocity + 9 * distance) * dt;
        position = clamp(focus + (distance + impulse) * decay, 0, entries.length - 1);
        velocity = (velocity - 9 * impulse) * decay;
        if (Math.abs(position - focus) < 0.0001 && Math.abs(velocity) < 0.001) {
          position = focus;
          velocity = 0;
        }
      }
    }
    draw();
    if (!motion.matches && !paused) schedule();
  }

  function schedule() {
    if (visible && !frame) frame = requestAnimationFrame(tick);
  }

  function resize() {
    const width = stage.clientWidth,
      height = stage.clientHeight;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const sizeChanged = w !== width || h !== height;
    if (!sizeChanged && dpr === ratio) return;
    w = width;
    h = height;
    dpr = ratio;
    if (!w || !h) return;
    wormhole.resize(w, h, dpr);
    const backingWidth = Math.round(w * dpr),
      backingHeight = Math.round(h * dpr);
    if (canvas.width !== backingWidth) canvas.width = backingWidth;
    if (canvas.height !== backingHeight) canvas.height = backingHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (sizeChanged) {
      measureTags();
      measureDetail();
    }
    refreshCanvasBounds();
    draw();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  const visibility = new IntersectionObserver(([item]) => {
    visible = item.isIntersecting;
    schedule();
  });
  visibility.observe(stage);
  motion.addEventListener('change', schedule);
  const events = new AbortController();
  const { signal } = events;
  canvas.addEventListener('pointerenter', refreshCanvasBounds, { signal });
  canvas.addEventListener('pointerdown', pointerDown, { signal });
  canvas.addEventListener('pointermove', pointerMove, { signal });
  canvas.addEventListener('pointerup', pointerEnd, { signal });
  canvas.addEventListener('pointercancel', pointerEnd, { signal });
  canvas.addEventListener('lostpointercapture', pointerEnd, { signal });
  canvas.addEventListener(
    'click',
    (e) => {
      if (paused || dragged) return;
      const index = beaconAt(e);
      if (index >= 0) navigate(index, true);
      else navigate(focus);
    },
    { signal }
  );
  return {
    get hasPointer() {
      return !!pointer;
    },
    get dragging() {
      return !!pointer && dragged;
    },
    setView(data: ChangelogEntry[], index: number, open: boolean, freeze: boolean) {
      if (pointer && (freeze || entries !== data)) {
        releasePointer();
        velocity = 0;
      }
      if (entries !== data) {
        for (const i of visibleTags.keys()) writeStyle(tags[i], 'visibility', 'hidden');
        visibleTags.clear();
        entries = data;
        tags = Array.from(stage.querySelectorAll<HTMLElement>('.log-node'));
        buttons = Array.from(stage.querySelectorAll<HTMLButtonElement>('.log-tag'));
        measureTags();
      }
      if (index !== focus) expansion = 0;
      if (open && (!inspecting || focus !== index)) {
        stage
          .querySelector<HTMLElement>('.log-detail header button')
          ?.focus({ preventScroll: true });
        origin = visibleTags.get(index);
      }
      if (inspecting && !open && focus === index && !dragged) {
        buttons[index]?.focus({ preventScroll: true });
      }
      focus = index;
      inspecting = open;
      measureDetail();
      paused = freeze;
      schedule();
    },
    destroy() {
      events.abort();
      releasePointer();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(hoverFrame);
      motion.removeEventListener('change', schedule);
      wormhole.destroy();
      resizeObserver.disconnect();
      visibility.disconnect();
    },
  };
}
