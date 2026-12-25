import { useEffect, useRef } from 'react';
import { type ThemeShaderPalette, useTheme } from '../../lib/theme';

const VERTEX_SHADER = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Adaptive topographic interference field with interactive cursor ripple, fine film grain,
// and real-time smooth color morphing across all skins (dark & light).
const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform float u_hover;
uniform vec3 u_bg;
uniform vec3 u_shade;
uniform vec3 u_line;
uniform vec3 u_accent;
uniform float u_isLight;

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

  // Crisp topographic contour isolines
  float levels = 15.0;
  float contourPhase = fract(field * levels);
  float line = 1.0 - smoothstep(0.0, 0.048, min(contourPhase, 1.0 - contourPhase));

  // Secondary finer elevation line
  float finePhase = fract(field * levels * 2.0);
  float fineLine = 1.0 - smoothstep(0.0, 0.028, min(finePhase, 1.0 - finePhase));

  // Terrain shading from elevation field
  float slopeMix = smoothstep(0.28, 0.82, field) * mix(0.46, 0.58, u_isLight);
  vec3 baseCol = mix(u_bg, u_shade, slopeMix);

  // Pointer highlight ring smoothly infuses accent color
  float cursorHighlight = exp(-dMouse * 3.2) * 0.36 * u_hover;
  vec3 contourCol = mix(u_line, u_accent, clamp(cursorHighlight * 2.4 + 0.18, 0.0, 1.0));

  float lineAlpha = line * (mix(0.32, 0.36, u_isLight) + cursorHighlight * 1.15)
                  + fineLine * mix(0.06, 0.095, u_isLight);
  vec3 col = mix(baseCol, contourCol, clamp(lineAlpha, 0.0, 0.92));

  // Soft radial pointer bloom
  col = mix(col, u_accent, exp(-dMouse * 3.8) * 0.08 * u_hover);

  // Vignette to blend cleanly into current theme background
  float vig = smoothstep(1.55, 0.35, length(p * vec2(0.75, 0.95)));
  col = mix(u_bg, col, mix(0.28, 1.0, vig));

  // Tactile photographic film grain
  float grain = (hash(gl_FragCoord.xy + fract(u_time)) - 0.5) * mix(0.03, 0.02, u_isLight);
  col = clamp(col + grain, 0.0, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

function clonePalette(p: ThemeShaderPalette): ThemeShaderPalette {
  return {
    bg: [...p.bg],
    shade: [...p.shade],
    line: [...p.line],
    accent: [...p.accent],
    isLight: p.isLight,
  };
}

function lerpVec3(cur: [number, number, number], target: [number, number, number], t: number) {
  cur[0] += (target[0] - cur[0]) * t;
  cur[1] += (target[1] - cur[1]) * t;
  cur[2] += (target[2] - cur[2]) * t;
}

export function MonochromeField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { theme } = useTheme();
  const targetPaletteRef = useRef<ThemeShaderPalette>(clonePalette(theme.shader));

  useEffect(() => {
    targetPaletteRef.current = clonePalette(theme.shader);
  }, [theme]);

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
    const uBg = gl.getUniformLocation(prog, 'u_bg');
    const uShade = gl.getUniformLocation(prog, 'u_shade');
    const uLine = gl.getUniformLocation(prog, 'u_line');
    const uAccent = gl.getUniformLocation(prog, 'u_accent');
    const uIsLight = gl.getUniformLocation(prog, 'u_isLight');

    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const resize = () => {
      const w = Math.floor((canvas.clientWidth || 600) * dpr);
      const h = Math.floor((canvas.clientHeight || 400) * dpr);
      if (canvas.width === w && canvas.height === h) return;
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    };
    resize();

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const targetMouse = { x: 0.5, y: 0.5 };
    const currentMouse = { x: 0.5, y: 0.5 };
    let targetHover = 0;
    let currentHover = 0;

    const currentPalette = clonePalette(targetPaletteRef.current);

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
    let inViewport = true;
    let disposed = false;
    const start = performance.now();

    const render = (now: number) => {
      rafId = 0;
      if (disposed) return;
      const elapsed = ((now - start) / 1000) * (reducedMotion ? 0.15 : 1);
      currentMouse.x += (targetMouse.x - currentMouse.x) * 0.08;
      currentMouse.y += (targetMouse.y - currentMouse.y) * 0.08;
      currentHover += (targetHover - currentHover) * 0.07;

      const target = targetPaletteRef.current;
      const colorLerp = reducedMotion ? 1 : 0.1;
      lerpVec3(currentPalette.bg, target.bg, colorLerp);
      lerpVec3(currentPalette.shade, target.shade, colorLerp);
      lerpVec3(currentPalette.line, target.line, colorLerp);
      lerpVec3(currentPalette.accent, target.accent, colorLerp);
      currentPalette.isLight += (target.isLight - currentPalette.isLight) * colorLerp;

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
      gl.uniform2f(uMouse, currentMouse.x, currentMouse.y);
      gl.uniform1f(uHover, currentHover);
      gl.uniform3f(uBg, currentPalette.bg[0], currentPalette.bg[1], currentPalette.bg[2]);
      gl.uniform3f(
        uShade,
        currentPalette.shade[0],
        currentPalette.shade[1],
        currentPalette.shade[2]
      );
      gl.uniform3f(uLine, currentPalette.line[0], currentPalette.line[1], currentPalette.line[2]);
      gl.uniform3f(
        uAccent,
        currentPalette.accent[0],
        currentPalette.accent[1],
        currentPalette.accent[2]
      );
      gl.uniform1f(uIsLight, currentPalette.isLight);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (!disposed && inViewport && !document.hidden) {
        rafId = requestAnimationFrame(render);
      }
    };

    const syncLoop = () => {
      if (disposed) return;
      if (inViewport && !document.hidden) {
        if (!rafId) rafId = requestAnimationFrame(render);
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            if (disposed || entries.length === 0) return;
            inViewport = entries[entries.length - 1].isIntersecting;
            syncLoop();
          })
        : null;
    io?.observe(canvas);
    document.addEventListener('visibilitychange', syncLoop);
    syncLoop();

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      io?.disconnect();
      document.removeEventListener('visibilitychange', syncLoop);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', resize);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return <canvas ref={canvasRef} className="block h-full w-full cursor-crosshair bg-bg" />;
}
