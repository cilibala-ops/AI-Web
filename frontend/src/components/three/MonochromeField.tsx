import { useEffect, useRef } from 'react';

const VERTEX_SHADER = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Bespoke monochrome topographic interference field with interactive cursor ripple & fine film grain.
const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform float u_hover;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.02;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 2.4;

  vec2 m = (u_mouse - 0.5) * vec2(aspect, 1.0) * 2.4;
  float dMouse = length(p - m);

  // Subtle gravitational lens & concentric ripple around pointer
  float lens = exp(-dMouse * 2.2) * u_hover;
  float ripple = sin(dMouse * 14.0 - u_time * 3.2) * exp(-dMouse * 2.6) * 0.14 * u_hover;
  vec2 warped = p + normalize(p - m + 0.0001) * (ripple - lens * 0.18);

  float t = u_time * 0.14;
  vec2 q = vec2(
    fbm(warped + vec2(t, -t * 0.6)),
    fbm(warped + vec2(-t * 0.5, t * 0.8) + 4.2)
  );
  float field = fbm(warped + q * 1.45 + vec2(t * 0.4, 0.0));

  // Crisp topographic contour isolines (pure ivory on matte obsidian)
  float levels = 15.0;
  float contourPhase = fract(field * levels);
  float line = 1.0 - smoothstep(0.0, 0.048, min(contourPhase, 1.0 - contourPhase));

  // Secondary finer elevation line
  float finePhase = fract(field * levels * 2.0);
  float fineLine = 1.0 - smoothstep(0.0, 0.028, min(finePhase, 1.0 - finePhase));

  // Subtle metallic shading from gradient slope
  float shade = smoothstep(0.28, 0.82, field) * 0.16;

  // Pointer highlight ring
  float cursorHighlight = exp(-dMouse * 3.4) * 0.28 * u_hover;

  float lum = 0.032 + shade + line * (0.28 + cursorHighlight) + fineLine * 0.045;

  // Vignette to blend cleanly into #080808 frame
  float vig = smoothstep(1.55, 0.35, length(p * vec2(0.75, 0.95)));
  lum *= mix(0.35, 1.0, vig);

  // Tactile monochrome film grain
  float grain = (hash(gl_FragCoord.xy + fract(u_time)) - 0.5) * 0.032;
  lum = clamp(lum + grain, 0.031, 0.94);

  // Warm ivory tint (#F3F3EF)
  vec3 col = vec3(lum * 1.0, lum * 1.0, lum * 0.985);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function MonochromeField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });
    if (!gl) return;

    const compile = (type: number, source: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uMouse = gl.getUniformLocation(prog, 'u_mouse');
    const uHover = gl.getUniformLocation(prog, 'u_hover');

    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const resize = () => {
      const w = canvas.clientWidth || 600;
      const h = canvas.clientHeight || 400;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const targetMouse = { x: 0.5, y: 0.5 };
    const currentMouse = { x: 0.5, y: 0.5 };
    let targetHover = 0;
    let currentHover = 0;

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      targetMouse.x = (e.clientX - rect.left) / Math.max(rect.width, 1);
      targetMouse.y = 1 - (e.clientY - rect.top) / Math.max(rect.height, 1);
      targetHover = 1;
    };
    const onLeave = () => {
      targetHover = 0;
    };

    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    window.addEventListener('resize', resize);

    let rafId = 0;
    const start = performance.now();

    const render = (now: number) => {
      const elapsed = ((now - start) / 1000) * (reducedMotion ? 0.15 : 1);
      currentMouse.x += (targetMouse.x - currentMouse.x) * 0.08;
      currentMouse.y += (targetMouse.y - currentMouse.y) * 0.08;
      currentHover += (targetHover - currentHover) * 0.07;

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
      gl.uniform2f(uMouse, currentMouse.x, currentMouse.y);
      gl.uniform1f(uHover, currentHover);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', resize);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="h-full w-full cursor-crosshair bg-[#080808] block"
    />
  );
}
