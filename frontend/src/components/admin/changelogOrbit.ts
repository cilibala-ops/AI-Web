import type { ChangelogEntry } from '../../lib/api';

const tau = Math.PI * 2;
const clamp = (x: number, min = 0, max = 1) => Math.max(min, Math.min(max, x));
const bend = (t: number) => Math.sin(t * 0.89 - 0.62);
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
  const stars = Array.from({ length: 420 }, () => {
    const angle = Math.random() * tau;
    const radius = 0.77 + 0.32 * Math.random();
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, z: Math.random() * 10, size: Math.random() };
  });
  let colors = palette();
  let entries: ChangelogEntry[] = [];
  let tags: HTMLElement[] = [];
  let widths: number[] = [];
  let w = 0, h = 0, frame = 0, lastTime = 0, time = 0;
  let focus = 0, position = 0, velocity = 0, expansion = 0;
  let inspecting = false, paused = false, visible = true;
  let pointer: { id: number; x: number; y: number; time: number; speed: number } | null = null;
  // Keep this set through the click browsers can dispatch after pointerup.
  let dragged = false;
  let cx = 0, horizon = 0, span = 0, bank = 0, cameraX = 0, cameraZ = 0;

  // Each section is a camera-facing ellipse. The track snakes along its lower wall.
  function section(t: number): Point {
    const scale = 1 / (1 + (t - cameraZ) * 0.36);
    const curve = Math.min(1, scale * 1.8);
    const dx = span * (bend(t) * curve - cameraX) * scale;
    const dy = h * (0.095 + 0.045 * curve * Math.sin(t * 0.82)) * scale;
    return { x: cx + dx - bank * dy, y: horizon + dy + bank * dx, scale };
  }

  function project(t: number): Point {
    const p = section(t);
    const dx = span * 1.55 * (-Math.cos(t * 1.92 + 0.53) + 0.09 * Math.sin(t * 3)) * p.scale;
    const dy = h * (0.43 - 0.036 * Math.sin(t * 0.82) + 0.012 * Math.sin(t * 2.7)) * p.scale;
    return { x: p.x + dx - bank * dy, y: p.y + dy + bank * dx, scale: p.scale };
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
    g.addColorStop(1, color + '00');
    ctx.fillStyle = g;
    ctx.globalAlpha = alpha;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    ctx.restore();
  }

  const meridians = Array.from({ length: 8 }, (_, k) => {
    const angle = (k + 0.5) * tau / 8;
    return { x: Math.cos(angle), y: Math.sin(angle) };
  });

  function atmosphere() {
    const { ink, beam, light, milestone } = colors;
    const rx = w * 0.49, ry = h * 0.575;
    const flare = light ? 0.12 : 0.28;
    glow(cx, horizon, w * 0.66, h / w * 0.85, beam, flare * 0.65);
    glow(cx, horizon, w * 0.25, h / w * 0.62, beam, flare);
    glow(cx, horizon, w * 0.24, 0.045, beam, flare);
    glow(cx, horizon, 24, 0.7, ink, flare);

    // Stroke all eight meridians in short depth bands so they fade into the flare.
    let p = section(cameraZ - 1.5);
    ctx.strokeStyle = beam;
    for (let band = 0; band < 16; band++) {
      ctx.beginPath();
      for (let j = 1; j <= 8; j++) {
        const q = section(cameraZ - 1.5 + band + j / 8);
        for (const m of meridians) {
          const dx = m.x * rx - bank * m.y * ry, dy = m.y * ry + bank * m.x * rx;
          ctx.moveTo(p.x + dx * p.scale, p.y + dy * p.scale);
          ctx.lineTo(q.x + dx * q.scale, q.y + dy * q.scale);
        }
        p = q;
      }
      const alpha = clamp((p.scale - 0.15) * 1.8);
      ctx.lineWidth = 5;
      ctx.globalAlpha = 0.045 * alpha;
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.globalAlpha = (light ? 0.24 : 0.35) * alpha;
      ctx.stroke();
    }
    // Ribs stay fixed in world space as the camera passes through them.
    const near = Math.floor(cameraZ * 2) / 2 - 1.5;
    for (let t = near; t <= cameraZ + 16; t += 0.5) {
      const { x, y, scale } = section(t);
      const gate = Number.isInteger(t) && entries[t]?.level === 'milestone';
      const color = gate ? milestone : beam;
      const r = rx * scale;
      const alpha = clamp((scale - 0.15) * 1.65) * (light ? 0.86 : 1);
      ring(x, y, r, ry / rx, color, alpha * (gate ? 0.85 : Number.isInteger(t) ? 0.35 : 0.21), gate ? 1.6 : 1);
      ring(x, y, r, ry / rx, color, alpha * (gate ? 0.14 : 0.035), gate ? 14 : 6);
      if (gate) {
        ring(x, y, r * 0.955, ry / rx, color, alpha * 0.52);
        ctx.setLineDash([32 * scale, 11 * scale, 4 * scale, 10 * scale]);
        ctx.lineDashOffset = -time * 19 * scale;
        ring(x, y, r * 0.98, ry / rx, color, alpha * 0.92, 3 * scale);
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      }
    }
    // Radial trails hug the walls and grow longer during a flight or flick.
    for (const star of stars) {
      const depth = ((star.z - cameraZ - time * 0.12) % 10 + 10) % 10;
      const p = section(cameraZ + depth - 1.5);
      const dx = star.x * rx * p.scale, dy = star.y * ry * p.scale;
      const x = p.x + dx - bank * dy, y = p.y + dy + bank * dx;
      if (x < 0 || x > w || y < 0 || y > h) continue;
      const size = 0.5 + star.size * 1.4 * p.scale;
      const alpha = (0.24 + 0.63 * star.size) * clamp(1.35 - depth / 7.4);
      const color = star.size > 0.72 ? beam : ink;
      const streak = Math.min(0.13, (0.013 + Math.abs(velocity) * 0.012) * p.scale * star.size);
      line(x, y, x - dx * streak, y - dy * streak, color, alpha * 0.65, size * 0.65);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, size, size);
      if (star.size > 0.96) glow(x, y, size * 5, 1, color, alpha * 0.5);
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
      const width = Math.min(14, span * 0.105) * p.scale / Math.hypot(dx, dy);
      const nx = dy * width, ny = -dx * width * 0.58;
      spine.lineTo(p.x, p.y);
      left.lineTo(p.x + nx, p.y + ny);
      ribbon.lineTo(p.x + nx, p.y + ny);
      right.lineTo(p.x - nx, p.y - ny);
      edge.push({ x: p.x - nx, y: p.y - ny });
    }
    for (let i = count; i >= 0; i--) ribbon.lineTo(edge[i].x, edge[i].y);
    const fade = ctx.createLinearGradient(0, horizon, 0, horizon + h * 0.54);
    fade.addColorStop(0, beam + '00');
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
      column.addColorStop(0, color + '00');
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

  type Offset = { x: number; y: number };
  let visibleTags = new Map<number, Offset>();
  const activeGap = 40;
  let compactHeight = 0, detailWidth = 0, detailHeight = 0;
  let origin: Offset | undefined;

  function measure() {
    const buttons = Array.from(stage.querySelectorAll<HTMLElement>('.log-tag'));
    widths = buttons.map(button => button.offsetWidth);
    compactHeight = buttons[0]?.offsetHeight ?? 0;
    const detail = stage.querySelector<HTMLElement>('.log-detail');
    if (detail) {
      detailWidth = detail.offsetWidth;
      const body = detail.querySelector<HTMLElement>('.log-body')!;
      detailHeight = body.scrollHeight + detail.querySelector('header')!.offsetHeight
        + detail.querySelector('footer')!.offsetHeight + 2;
    }
  }

  function placeTags(start: number, end: number) {
    const boxes: { left: number; right: number; top: number; bottom: number }[] = [];
    const shown = new Map<number, Offset>();
    function place(i: number) {
      const p = project(i);
      const selected = i === focus;
      const amount = selected ? expansion * expansion * (3 - 2 * expansion) : 0;
      if (p.scale < 0.38 || p.y > h - 4 || p.x < 5 || p.x > w - 5) return;
      const width = Math.min(w - 32, widths[i] + (detailWidth - widths[i]) * amount);
      const gap = selected || entries[i].level === 'milestone' ? activeGap : 26;
      // Keep the bottom edge above the beacon even while flying in from the distance.
      const maxHeight = Math.max(compactHeight, p.y - gap - 56);
      const height = compactHeight + (Math.min(detailHeight, maxHeight) - compactHeight) * amount;
      const side = p.x < cx ? -1 : 1;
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
          const next = project(i + 1);
          if (next.x > left - 12 && next.x < right + 12 && next.y > top - 12 && next.y < top + height + 12) {
            // On narrow stages lift the nearer tag rather than skipping straight to distant nodes.
            if (w >= 480) continue;
            top = Math.max(56, next.y - height - 16);
          }
        }
        const bottom = top + height;
        if (boxes.some(b => bottom + 8 > b.top && top - 8 < b.bottom && right + 9 > b.left && left - 9 < b.right)) continue;
        boxes.push({ left, right, top, bottom });
        const tag = tags[i];
        tag.style.transform = `translate3d(${left.toFixed(2)}px,${top.toFixed(2)}px,0)`;
        tag.style.width = width + 'px';
        tag.style.height = height + 'px';
        tag.style.opacity = String(selected ? 1 : clamp(p.scale * 2.1, 0.83) * (inspecting ? 0.74 : 1));
        tag.style.visibility = 'visible';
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
    for (const i of visibleTags.keys()) if (!shown.has(i)) tags[i].style.visibility = 'hidden';
    visibleTags = shown;
  }

  function draw() {
    if (!entries.length || !w || !h) return;
    const last = entries.length - 1;
    cx = w / 2;
    horizon = h * 0.29;
    span = w * 0.117;
    // Keep the penultimate node in view when arriving at the destination.
    const approach = Math.min(2, last);
    cameraZ = position - Math.max(0, position - (last - approach)) * 0.55;
    cameraX = bend(position) * 0.7;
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
      expansion = Number(inspecting);
      velocity = 0;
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
    w = stage.clientWidth;
    h = stage.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    measure();
    draw();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  const themes = new MutationObserver(() => { colors = palette(); measure(); schedule(); });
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
        for (const i of visibleTags.keys()) tags[i].style.visibility = 'hidden';
        visibleTags.clear();
        entries = data;
        tags = Array.from(stage.querySelectorAll<HTMLElement>('.log-node'));
      }
      if (index !== focus) expansion = 0;
      if (open && (!inspecting || focus !== index)) {
        stage.querySelector<HTMLElement>('.log-detail header button')?.focus({ preventScroll: true });
        origin = visibleTags.get(index);
      }
      if (inspecting && !open && focus === index && !dragged) {
        tags[index].querySelector<HTMLElement>('.log-tag')?.focus({ preventScroll: true });
      }
      measure();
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
