import { useEffect, useRef } from 'react';

const VERT = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Buttery-smooth Retina 2x astrophotography Milky Way shader:
// True 2D Simplex noise (zero grid/mosaic artifacts) + sub-pixel circular Gaussian stars.
const FRAG = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;

// True 2D Simplex Noise (Ashima / Gustavson) — completely free of square grid artifacts
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

float snoise(vec2 v) {
  const vec4 C = vec4(
    0.211324865405187,
    0.366025403784439,
    -0.577350269189626,
    0.024390243902439
  );
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x  = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 0.5 + 0.5 * (130.0 * dot(m, g));
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 6; i++) {
    v += a * snoise(p);
    p = rot * p * 2.03 + vec2(3.1, 7.4);
    a *= 0.5;
  }
  return v;
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  float n = hash21(p);
  return vec2(n, hash21(p + n + 19.19));
}

// Smooth circular sub-pixel Gaussian starfield (zero square blocks)
vec3 starLayer(vec2 uv, float scale, float density, float t, float mwBoost, float brightness) {
  vec2 gv = fract(uv * scale) - 0.5;
  vec2 id = floor(uv * scale);
  vec2 rnd = hash22(id);

  float threshold = mix(density, density * 0.58, mwBoost);
  if (rnd.x < threshold) return vec3(0.0);

  vec2 offset = (rnd - 0.5) * 0.76;
  float d = length(gv - offset);

  float twinkle = 0.65 + 0.35 * sin(t * (1.1 + rnd.y * 2.8) + rnd.x * 62.8);
  float r = 0.022 + pow(rnd.y, 4.0) * 0.045;
  float core = exp(-(d * d) / (r * r));
  float halo = exp(-d * 14.0) * pow(rnd.y, 3.0) * 0.38;

  vec3 tint = vec3(0.88, 0.93, 1.0);
  float cPick = fract(rnd.x * 19.7);
  if (cPick < 0.24) tint = vec3(0.70, 0.86, 1.0);
  else if (cPick < 0.44) tint = vec3(1.0, 0.92, 0.78);
  else if (cPick < 0.50) tint = vec3(1.0, 0.76, 0.78);

  return tint * (core + halo) * twinkle * brightness;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  float aspect = u_res.x / max(u_res.y, 1.0);

  vec2 par = (u_mouse - 0.5) * 0.032;
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) + par;
  float t = u_time * 0.038;

  // 1. Deep photographic night-sky gradient (Prussian navy -> cerulean -> subtle twilight rim)
  vec3 zenithCol  = vec3(0.015, 0.044, 0.098);
  vec3 midSkyCol  = vec3(0.032, 0.112, 0.208);
  vec3 lowTealCol = vec3(0.068, 0.218, 0.312);
  vec3 horizonCol = vec3(0.58, 0.37, 0.16);

  vec3 sky = mix(midSkyCol, zenithCol, smoothstep(0.28, 0.96, uv.y));
  sky = mix(sky, lowTealCol, exp(-uv.y * 5.0) * 0.62);

  float horizDist = length(vec2((uv.x - 0.25) * 0.85, uv.y * 4.2));
  float twilight = exp(-horizDist * 2.2) * 0.38 + exp(-uv.y * 13.0) * 0.14;
  sky += horizonCol * twilight;

  // 2. Diagonal Milky Way with smooth Simplex fBm clouds + dark Great Rift dust lanes
  float ang = -0.56;
  mat2 rotMW = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  vec2 mw = rotMW * (p - vec2(0.08, -0.02));

  vec2 q = vec2(
    fbm(mw * 1.9 + vec2(t * 0.35, -t * 0.2)),
    fbm(mw * 1.9 + vec2(5.2, -3.1) + vec2(-t * 0.2, t * 0.28))
  );
  float cloud = fbm(mw * 2.3 + q * 1.25);
  float fineCloud = fbm(mw * 4.8 - q * 0.85);

  float band = exp(-mw.y * mw.y * 7.0);
  float coreBand = exp(-mw.y * mw.y * 20.0);
  float mwEnergy = band * smoothstep(0.30, 0.82, cloud);

  float riftNoise = fbm(mw * 3.8 + q * 1.45 + vec2(2.3, 1.1));
  float rift = smoothstep(0.47, 0.73, riftNoise) * exp(-mw.y * mw.y * 13.0);

  vec3 mwSilver = vec3(0.56, 0.68, 0.85);
  vec3 mwCyan   = vec3(0.22, 0.56, 0.74);
  vec3 mwRose   = vec3(0.64, 0.38, 0.52);
  vec3 mwWarm   = vec3(0.78, 0.64, 0.50);

  vec3 nebula = mwSilver * mwEnergy * 0.66;
  nebula += mwCyan * band * smoothstep(0.50, 0.86, fineCloud) * 0.34;
  nebula += mwRose * band * smoothstep(0.54, 0.88, fbm(mw * 3.4 + vec2(7.1, 3.4))) * 0.32;
  nebula += mwWarm * coreBand * smoothstep(0.42, 0.84, cloud) * 0.26;

  vec3 col = sky + nebula;
  col = mix(col, vec3(0.012, 0.024, 0.048), rift * 0.74);

  // 3. Four silky-smooth circular Gaussian star layers (zero blocky dust!)
  vec2 starUV = p * 0.92 + vec2(t * 0.04, 0.0);
  float mwStarMask = clamp(band * (1.0 - rift * 0.65), 0.0, 1.0);

  vec3 stars = vec3(0.0);
  stars += starLayer(starUV,        24.0, 0.93,  u_time, mwStarMask, 0.95);
  stars += starLayer(starUV + 11.7, 52.0, 0.88,  u_time, mwStarMask, 0.62);
  stars += starLayer(starUV + 27.3, 98.0, 0.87,  u_time, mwStarMask, 0.42);
  stars += starLayer(starUV + 43.9, 155.0, 0.86, u_time, mwStarMask, 0.28 * (0.35 + mwStarMask));

  // 4. Subtle jewel stars & glowing emission knots
  vec2 jewel1 = p - vec2(-0.18, -0.18);
  vec2 jewel2 = p - vec2(0.32, 0.04);
  vec2 jewel3 = p - vec2(-0.34, -0.06);
  vec2 jewel4 = p - vec2(0.52, 0.24);

  col += vec3(0.50, 0.82, 1.0) * exp(-length(jewel1) * 28.0) * 0.82;
  col += vec3(1.0, 0.42, 0.48) * exp(-length(jewel2) * 34.0) * 0.50;
  col += vec3(1.0, 0.82, 0.68) * exp(-length(jewel3) * 32.0) * 0.56;
  col += vec3(0.45, 0.78, 0.96) * exp(-length(jewel4) * 24.0) * 0.42;

  col += stars;

  // Soft edge vignette & filmic tone curve
  float vig = smoothstep(1.58, 0.34, length(p * vec2(0.68, 0.92)));
  col *= mix(0.64, 0.96, vig);
  col = col / (col + vec3(0.84)) * 1.18;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export function MilkyWayCanvas({ mouseNorm }: { mouseNorm: { x: number; y: number } }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mouseRef = useRef(mouseNorm);
  mouseRef.current = mouseNorm;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });
    if (!gl) return;

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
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

    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uMouse = gl.getUniformLocation(prog, 'u_mouse');

    // Full Retina 2x DPR for crisp pinpoint stars and zero mosaic upscaling
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      const w = canvas.clientWidth || 960;
      const h = canvas.clientHeight || 480;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    window.addEventListener('resize', resize);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const smoothMouse = { x: 0.5, y: 0.5 };
    const start = performance.now();
    let rafId = 0;

    const loop = (now: number) => {
      const elapsed = ((now - start) / 1000) * (reducedMotion ? 0.1 : 1);
      smoothMouse.x += (mouseRef.current.x - smoothMouse.x) * 0.05;
      smoothMouse.y += (mouseRef.current.y - smoothMouse.y) * 0.05;

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
      gl.uniform2f(uMouse, smoothMouse.x, smoothMouse.y);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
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
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full block"
    />
  );
}
