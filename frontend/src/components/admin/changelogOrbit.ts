import type { ChangelogEntry } from '../../lib/api';

const tau = Math.PI * 2;
const clamp = (x: number, min = 0, max = 1) => Math.max(min, Math.min(max, x));
const bend = (t: number) => -Math.cos(t * 1.92 + 0.53) + 0.09 * Math.sin(t * 3);
type Point = { x: number; y: number; scale: number };

function palette() {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue('--' + name).trim();
  const light = style.colorScheme === 'light';
  return {
    light, ink: token('ink'), accent: token('accent'), major: token('status-open'),
    milestone: token('status-limited'), minor: token('ink-2'),
    beam: light ? '#00798b' : '#62e6ff',
  };
}

// All depth coordinates (including the camera position) are measured in node intervals.
export function createOrbit(stage: HTMLElement, navigate: (index: number) => void) {
  const canvas = stage.querySelector('canvas')!;
  const ctx = canvas.getContext('2d')!;
  const hud = stage.querySelector<HTMLElement>('.log-position')!;
  const ruler = stage.querySelector<HTMLElement>('.log-scale')!;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const stars = Array.from({ length: 360 }, () => ({
    x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random() * 4, size: Math.random(),
  }));
  let colors = palette();
  let entries: ChangelogEntry[] = [];
  let tags: HTMLButtonElement[] = [];
  let widths: number[] = [];
  let w = 0, h = 0, frame = 0, lastTime = 0, time = 0;
  let focus = 0, position = 0, velocity = 0, framing = 0;
  let inspecting = false, paused = false, visible = true;
  let pointer: { id: number; x: number; y: number; time: number; speed: number } | null = null;
  // Keep this set through the click browsers can dispatch after pointerup.
  let dragged = false;
  let cx = 0, horizon = 0, span = 0, height = 0, bank = 0, cameraX = 0, cameraZ = 0;

  function project(t: number): Point {
    const scale = 1 / (1 + (t - cameraZ) * 0.36);
    const dx = span * (bend(t) - cameraX) * scale;
    const dy = height * (0.656 + 0.016 * Math.sin(t * 2.7)) * scale;
    return { x: cx + dx - bank * dy, y: horizon + dy + bank * dx, scale };
  }

  function line(x: number, y: number, x2: number, y2: number, color: string, alpha: number, width = 1) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function ring(x: number, y: number, radius: number, ratio: number, color: string, alpha: number, width = 1) {
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * ratio, bank, 0, tau);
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
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.globalAlpha = alpha;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    ctx.restore();
  }

  function atmosphere() {
    const { ink, accent, beam, light } = colors;
    const flare = light ? 0.12 : 0.24;
    glow(cx, horizon, w * 0.65, height / w * 0.8, accent, flare * 0.48);
    glow(cx, horizon, w * 0.55, height / w * 0.32, beam, flare);
    glow(cx, horizon, w * 0.42, 0.035, beam, flare);
    line(0, horizon, w, horizon, beam, 0.18);
    // Concentric range marks, with perspective spacing on the ground plane.
    ctx.save();
    ctx.translate(cx, horizon);
    ctx.rotate(bank);
    for (let i = -18; i <= 18; i++) {
      const x = (i / 8 - cameraX * 0.36) * w;
      line(0, 0, x, h, beam, i % 4 === 0 ? 0.12 : 0.053);
    }
    for (let i = 0; i < 30; i++) {
      const y = height / (1 + (i - cameraZ % 1) * 0.24);
      line(-w, y, w, y, beam, 0.025 + y / h * 0.09);
    }
    ctx.setLineDash([2, 6]);
    for (let r = 1; r <= 6; r++) ring(-cameraX * span * 0.4, height * 0.46, r * span * 0.44, 0.31, ink, 0.11);
    ctx.setLineDash([]);
    const radius = Math.min(w * 0.31, height * 0.39);
    for (let i = 0; i < 100; i++) {
      const a = (i / 100) * tau + position * 0.05;
      const outer = radius + (i % 5 ? 3 : 9);
      line(Math.cos(a) * radius, Math.sin(a) * radius, Math.cos(a) * outer, Math.sin(a) * outer, ink, 0.18);
    }
    ctx.restore();

    // Wrap distant motes behind the near plane. Their streaks lengthen with camera speed.
    for (const star of stars) {
      const z = 0.38 + ((star.z - cameraZ * 0.24 - time * 0.022) % 4 + 4) % 4;
      const dx = (star.x * w - cameraX * span * 0.15) / z;
      const dy = star.y * h / z;
      const x = cx + dx, y = horizon + dy;
      if (x < 0 || x > w || y < 0 || y > h) continue;
      const size = 0.45 + star.size * 1.35 / Math.sqrt(z);
      const alpha = (0.2 + 0.6 * star.size) * clamp(1.35 - z / 4);
      const color = star.size > 0.72 ? beam : ink;
      const streak = Math.min(0.08, Math.abs(velocity) * 0.006 / z);
      if (streak > 0.002) line(x, y, x - dx * streak, y - dy * streak, color, alpha * 0.6, size);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, size, size);
      if (star.size > 0.96) glow(x, y, size * 5, 1, color, alpha * 0.45);
    }
  }

  function highway(start: number, end: number) {
    if (end <= start) return;
    const { beam, accent, ink } = colors;
    const spine = new Path2D(), left = new Path2D(), right = new Path2D();
    const ribbon = new Path2D();
    const edge: { x: number; y: number }[] = [];
    // Offset along the projected normal. This keeps both rails separate even at hairpins.
    const count = Math.ceil((end - start) * 44);
    for (let i = 0; i <= count; i++) {
      const t = start + (end - start) * i / count;
      const p = project(t);
      const q = project(t + 0.001);
      const dx = q.x - p.x, dy = q.y - p.y;
      const width = Math.min(16, span * 0.053) * p.scale / Math.hypot(dx, dy);
      const nx = dy * width, ny = -dx * width * 0.58;
      spine.lineTo(p.x, p.y);
      left.lineTo(p.x + nx, p.y + ny);
      ribbon.lineTo(p.x + nx, p.y + ny);
      right.lineTo(p.x - nx, p.y - ny);
      edge.push({ x: p.x - nx, y: p.y - ny });
    }
    for (let i = count; i >= 0; i--) ribbon.lineTo(edge[i].x, edge[i].y);
    const fade = ctx.createLinearGradient(0, horizon, 0, horizon + height * 0.66);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(0.6, beam);
    fade.addColorStop(1, colors.light ? accent : colors.major);
    ctx.fillStyle = fade;
    ctx.globalAlpha = 0.16;
    ctx.fill(ribbon);
    function stroke(path: Path2D, color: string | CanvasGradient, width: number, opacity: number) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = opacity;
      ctx.lineWidth = width;
      ctx.stroke(path);
    }
    ctx.lineJoin = 'round';
    stroke(spine, fade, 38, 0.06);
    stroke(spine, fade, 18, 0.115);
    stroke(spine, fade, 5, 0.32);
    stroke(spine, fade, 1.35, 0.87);
    stroke(left, fade, 1.2, 0.92);
    stroke(right, fade, 1.2, 0.92);
    ctx.setLineDash([1, 8]);
    stroke(right, ink, 3, 0.5);
    ctx.setLineDash([]);

    // Every head advances in increasing world t, independent of flight direction.
    const energy = colors.light ? '#ffffff' : ink;
    const spacing = 1.36;
    const phase = time * 0.53 % spacing;
    for (let head = Math.floor(start / spacing) * spacing + phase; head < end + 0.3; head += spacing) {
      for (let i = 1; i <= 16; i++) {
        const t = head - (16 - i) * 0.016;
        if (t < start || t > end) continue;
        const p = project(Math.max(start, t - 0.017)), q = project(t);
        line(p.x, p.y, q.x, q.y, energy, (i / 16) ** 2, q.scale * i * 0.31);
      }
      if (head >= start && head <= end) {
        const p = project(head);
        glow(p.x, p.y, 32 * p.scale, 0.65, beam, colors.light ? 0.35 : 0.84);
        glow(p.x, p.y, 9 * p.scale, 1, energy, 1);
      }
    }
  }

  function beacon(i: number, p: Point) {
    const { x, y, scale } = p;
    const level = entries[i].level;
    const color = colors[level];
    const alpha = clamp(scale * 1.7, 0.2);
    const pulse = (time * 0.47 + i * 0.3) % 1;
    const size = Math.max(2, scale * (level === 'minor' ? 4 : 7));
    if (level === 'milestone' || i === focus) {
      const r = size * 6 + 9;
      const column = ctx.createLinearGradient(x, y - r * 3, x, y);
      column.addColorStop(0, 'transparent');
      column.addColorStop(1, color);
      ctx.fillStyle = column;
      ctx.globalAlpha = 0.17 * alpha;
      ctx.fillRect(x - r * 0.32, y - r * 3, r * 0.64, r * 3);
      ctx.globalAlpha = 0.7 * alpha;
      ctx.fillRect(x - 0.6, y - r * 3, 1.2, r * 3);
      glow(x, y, 2.4 * r, 0.36, color, alpha * 0.22);
      ring(x, y, r * (1 + pulse), 0.31, color, 0.5 * (1 - pulse) * alpha);
      ring(x, y, r, 0.31, color, 0.66 * alpha);
      ctx.setLineDash([3, 5]);
      ctx.lineDashOffset = -time * 6;
      ring(x, y, r * 1.16, 0.31, color, 0.55 * alpha, 2);
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      ring(x, y, size * (2.4 + pulse), 1, color, 0.62 * (1 - pulse) * alpha);
    }
    glow(x, y, size * 4.8, 1, color, 0.62 * alpha);
    if (level !== 'minor' || i === focus) ring(x, y, size * 1.7, 1, color, alpha, 1.3);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, tau);
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.fill();
    ctx.fillStyle = colors.ink;
    ctx.beginPath();
    ctx.arc(x, y, size * 0.46, 0, tau);
    ctx.fill();
  }

  let visibleTags = new Set<number>();
  function placeTags(start: number, end: number) {
    const boxes: { left: number; right: number; top: number }[] = [];
    const maxX = 2 * cx - 12;
    const shown = new Set<number>();
    // Reserve space for the selected node first, then fit nearer labels before distant ones.
    function place(i: number) {
      const p = project(i);
      const width = widths[i];
      if (p.scale < 0.38 || p.y > height - 4 || p.x < 5 || p.x > maxX + 7) return;
      const top = p.y - (i === focus || entries[i].level === 'milestone' ? 69 : 50);
      if (top < 42) return;
      // Lead labels away from the next bend, leaving the energy spine unobstructed.
      const ahead = project(i + 0.38);
      const outside = ahead.x > p.x ? -width - 18 : 18;
      const center = -width / 2;
      const offsets = i === focus ? [center, outside, -width - outside] : [outside, center, -width - outside];
      for (const offset of offsets) {
        const left = clamp(p.x + offset, 12, maxX - width);
        const right = left + width;
        if (i < end && offset !== offsets[2]) {
          const next = project(i + 1);
          if (next.x > left - 12 && next.x < right + 12 && Math.abs(next.y - top - 16) < 28) continue;
        }
        if (boxes.some(b => Math.abs(top - b.top) < 39 && right + 9 > b.left && left - 9 < b.right)) continue;
        boxes.push({ left, right, top });
        const tag = tags[i];
        tag.style.transform = `translate3d(${left.toFixed(1)}px,${top.toFixed(1)}px,0)`;
        tag.style.opacity = String(clamp(p.scale * 2.1, 0.82));
        tag.style.visibility = 'visible';
        shown.add(i);
        line(p.x, p.y - 8, clamp(p.x, left + 8, right - 8), top + 31, colors[entries[i].level], 0.72);
        return;
      }
    }
    if (focus >= start && focus <= end) place(focus);
    for (let i = Math.ceil(start); i <= Math.floor(end); i++) if (i !== focus) place(i);
    for (const i of visibleTags) if (!shown.has(i)) tags[i].style.visibility = 'hidden';
    visibleTags = shown;
  }

  function draw() {
    if (!entries.length || !w || !h) return;
    const last = entries.length - 1;
    const compact = w < 780;
    const reserved = compact ? 0 : Math.min(390, w * 0.41);
    cx = (w - reserved * framing) / 2;
    height = h * (1 - (compact ? 0.52 * framing : 0));
    horizon = height * 0.124;
    span = cx * (cx < 240 ? 0.57 : 0.71);
    // Ease off on the final approach while still moving forward on every step.
    const approach = Math.min(3, last);
    cameraZ = position - Math.max(0, position - (last - approach)) * 0.58;
    cameraX = bend(position) * 0.48;
    bank = Math.sin(position * 1.92) * clamp(velocity * 0.014, -0.055, 0.055);
    const start = Math.max(0, cameraZ - 1.48);
    const end = Math.min(last, cameraZ + 16);
    ctx.clearRect(0, 0, w, h);
    atmosphere();
    highway(start, end);
    for (let i = Math.floor(end); i >= Math.ceil(start); i--) beacon(i, project(i));
    placeTags(start, end);
    const progress = last ? position / last : 0;
    const reading = `Z ${position.toFixed(2).padStart(5, '0')}　/　${(progress * 100).toFixed(1)}%`;
    if (hud.textContent !== reading) {
      hud.textContent = reading;
      ruler.style.setProperty('--progress', (progress * 100) + '%');
    }
  }

  function pointerDown(e: PointerEvent) {
    if (pointer || !e.isPrimary || e.button !== 0) return;
    dragged = false;
    if (paused || entries.length < 2) return;
    canvas.setPointerCapture(e.pointerId);
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, speed: 0 };
  }

  function pointerMove(e: PointerEvent) {
    if (!pointer || pointer.id !== e.pointerId) return;
    const dy = e.clientY - pointer.y;
    if (!dragged) {
      if (Math.hypot(e.clientX - pointer.x, dy) < 6) return;
      dragged = true;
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
      framing = Number(inspecting);
      velocity = 0;
    } else if (!paused) {
      time += dt;
      const decay = Math.exp(-9 * dt);
      framing += (Number(inspecting) - framing) * (1 - decay);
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
    w = stage.clientWidth;
    h = stage.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    widths = tags.map(tag => tag.offsetWidth);
    schedule();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  const themes = new MutationObserver(() => { colors = palette(); schedule(); });
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const visibility = new IntersectionObserver(([item]) => { visible = item.isIntersecting; schedule(); });
  visibility.observe(stage);
  motion.addEventListener('change', schedule);
  const events = new AbortController();
  const { signal } = events;
  canvas.addEventListener('pointerdown', pointerDown, { signal });
  canvas.addEventListener('pointermove', pointerMove, { signal });
  canvas.addEventListener('pointerup', pointerEnd, { signal });
  canvas.addEventListener('pointercancel', pointerEnd, { signal });
  canvas.addEventListener('lostpointercapture', pointerEnd, { signal });
  canvas.addEventListener('click', () => {
    if (!paused && !dragged) navigate(focus);
  }, { signal });
  return {
    get dragging() { return !!pointer && dragged; },
    setView(data: ChangelogEntry[], index: number, open: boolean, freeze: boolean) {
      if (pointer && (freeze || entries !== data)) {
        releasePointer();
        velocity = 0;
      }
      if (entries !== data) {
        for (const i of visibleTags) tags[i].style.visibility = 'hidden';
        visibleTags.clear();
        entries = data;
        tags = Array.from(stage.querySelectorAll<HTMLButtonElement>('.log-nodes button'));
        widths = tags.map(tag => tag.offsetWidth);
      }
      if (focus !== index) {
        // Minor tags change type size when they become the current step.
        if (tags[focus]) widths[focus] = tags[focus].offsetWidth;
        widths[index] = tags[index].offsetWidth;
      }
      focus = index;
      inspecting = open;
      paused = freeze;
      schedule();
    },
    destroy() {
      events.abort();
      releasePointer();
      cancelAnimationFrame(frame);
      motion.removeEventListener('change', schedule);
      themes.disconnect();
      resizeObserver.disconnect();
      visibility.disconnect();
    },
  };
}
