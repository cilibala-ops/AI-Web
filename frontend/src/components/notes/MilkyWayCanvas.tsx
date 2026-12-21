import { useEffect, useRef } from 'react';

const VERT = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Real-time astrophotography Milky Way shader:
// Deep Prussian-blue sky -> cerulean mid-sky -> subtle golden twilight horizon,
// diagonal fBm luminous star clouds carved by dark Great Rift dust lanes,
// subtle rose/cyan emission nebulae, and multi-layer procedural twinkling stars.
const FRAG = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  float n = hash21(p);
  return vec2(n, hash21(p + n + 19.19));
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 6; i++) {
    v += a * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

vec3 starLayer(vec2 uv, float scale, float density, float t, float mwBoost) {
  vec2 gv = fract(uv * scale) - 0.5;
  vec2 id = floor(uv * scale);
  vec2 rnd = hash22(id);

  float threshold = mix(density, density * 0.62, mwBoost);
  if (rnd.x < threshold) return vec3(0.0);

  vec2 offset = (rnd - 0.5) * 0.72;
  float d = length(gv - offset);

  float twinkle = 0.62 + 0.38 * sin(t * (1.2 + rnd.y * 3.0) + rnd.x * 62.8);
  float size = (0.018 + pow(rnd.y, 4.0) * 0.045);
  float core = smoothstep(size, 0.0, d);
  float halo = exp(-d * 18.0) * pow(rnd.y, 3.0) * 0.45;

  // Spectral color distribution: sapphire blue-white, diamond white, pale gold, faint rose
  vec3 tint = vec3(0.84, 0.91, 1.0);
  float cPick = fract(rnd.x * 17.3);
  if (cPick < 0.22) tint = vec3(0.68, 0.84, 1.0);
  else if (cPick < 0.42) tint = vec3(1.0, 0.92, 0.78);
  else if (cPick < 0.49) tint = vec3(1.0, 0.74, 0.76);

  return tint * (core + halo) * twinkle;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  float aspect = u_res.x / max(u_res.y, 1.0);

  // Subtle telescope parallax with cursor
  vec2 par = (u_mouse - 0.5) * 0.035;
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) + par;
  float t = u_time * 0.045;

  // 1. Rich astrophotography night sky vertical gradient
  // Top deep Prussian navy -> cerulean mid-sky -> subtle golden twilight kiss along bottom edge
  vec3 zenithCol  = vec3(0.016, 0.045, 0.095);
  vec3 midSkyCol  = vec3(0.035, 0.115, 0.205);
  vec3 lowTealCol = vec3(0.075, 0.225, 0.315);
  vec3 horizonCol = vec3(0.56, 0.36, 0.16);

  vec3 sky = mix(midSkyCol, zenithCol, smoothstep(0.28, 0.95, uv.y));
  sky = mix(sky, lowTealCol, exp(-uv.y * 5.2) * 0.65);

  // Warm golden twilight glow softly hugging the very bottom-left horizon
  float horizDist = length(vec2((uv.x - 0.26) * 0.85, uv.y * 4.2));
  float twilight = exp(-horizDist * 2.15) * 0.42 + exp(-uv.y * 12.0) * 0.16;
  sky += horizonCol * twilight;

  // 2. Diagonal Milky Way coordinate frame (tilted ~34 deg from lower-left to upper-right)
  float ang = -0.58;
  mat2 rotMW = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  vec2 mw = rotMW * (p - vec2(0.08, -0.02));

  // Domain-warped fBm clouds for luminous galactic core
  vec2 q = vec2(
    fbm(mw * 2.2 + vec2(t * 0.4, -t * 0.2)),
    fbm(mw * 2.2 + vec2(4.2, -2.8) + vec2(-t * 0.2, t * 0.3))
  );
  float cloud = fbm(mw * 2.6 + q * 1.15);
  float fineCloud = fbm(mw * 5.6 - q * 0.85);

  // Band envelope along galactic axis
  float band = exp(-mw.y * mw.y * 7.5);
  float coreBand = exp(-mw.y * mw.y * 22.0);
  float mwEnergy = band * smoothstep(0.28, 0.82, cloud);

  // Dark absorption dust lanes (Great Rift) carving organically across the Milky Way
  float riftNoise = fbm(mw * 4.4 + q * 1.45 + vec2(2.3, 1.1));
  float rift = smoothstep(0.46, 0.72, riftNoise) * exp(-mw.y * mw.y * 14.0);

  // Luminous galactic color palette: silver-blue star clouds, muted lavender-rose & cyan knots
  vec3 mwSilver = vec3(0.55, 0.66, 0.82);
  vec3 mwCyan   = vec3(0.22, 0.56, 0.72);
  vec3 mwRose   = vec3(0.62, 0.36, 0.50);
  vec3 mwWarm   = vec3(0.76, 0.62, 0.50);

  vec3 nebula = mwSilver * mwEnergy * 0.68;
  nebula += mwCyan * band * smoothstep(0.52, 0.86, fineCloud) * 0.36;
  nebula += mwRose * band * smoothstep(0.55, 0.88, fbm(mw * 3.8 + vec2(7.1, 3.4))) * 0.34;
  nebula += mwWarm * coreBand * smoothstep(0.42, 0.84, cloud) * 0.28;

  // Carve dark dust clouds over the glowing band (this creates true photographic depth!)
  vec3 col = sky + nebula;
  col = mix(col, vec3(0.014, 0.025, 0.048), rift * 0.72);

  // 3. Multi-scale procedural twinkling starfield (thousands of crisp micro-stars)
  vec2 starUV = p * 0.9 + vec2(t * 0.05, 0.0);
  float mwStarMask = clamp(band * (1.0 - rift * 0.65), 0.0, 1.0);

  vec3 stars = vec3(0.0);
  stars += starLayer(starUV, 42.0, 0.88, u_time, mwStarMask) * 0.55;
  stars += starLayer(starUV + 11.7, 78.0, 0.90, u_time, mwStarMask) * 0.45;
  stars += starLayer(starUV + 27.3, 22.0, 0.935, u_time, mwStarMask) * 0.95;

  // Dense fine diamond dust sprinkled exclusively inside the Milky Way star clouds
  float microDust = pow(hash21(floor((starUV + 3.1) * 210.0)), 18.0);
  stars += vec3(0.78, 0.86, 1.0) * microDust * mwEnergy * (1.0 - rift * 0.8) * 1.1;

  // 4. Signature bright celestial stars / subtle emission knots (like the photo's jewel stars)
  vec2 jewel1 = p - vec2(-0.18, -0.18);
  vec2 jewel2 = p - vec2(0.32, 0.04);
  vec2 jewel3 = p - vec2(-0.34, -0.06);
  vec2 jewel4 = p - vec2(0.52, 0.24);

  col += vec3(0.50, 0.82, 1.0) * exp(-length(jewel1) * 28.0) * 0.85; // bright sapphire star
  col += vec3(1.0, 0.42, 0.46) * exp(-length(jewel2) * 34.0) * 0.55; // rose nebula knot
  col += vec3(1.0, 0.80, 0.68) * exp(-length(jewel3) * 32.0) * 0.60; // warm pearl star
  col += vec3(0.45, 0.78, 0.96) * exp(-length(jewel4) * 24.0) * 0.45; // blue star knot

  col += stars;

  // Gentle vignette & slight darkening so foreground knowledge graph stays razor-legible
  float vig = smoothstep(1.55, 0.32, length(p * vec2(0.68, 0.92)));
  col *= mix(0.62, 0.96, vig);

  // Subtle photographic tone mapping
  col = col / (col + vec3(0.85)) * 1.18;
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
    const gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'high-performance' });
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

    // Cap DPR at 1.35 for silky 60fps across all laptops & phones
    const dpr = Math.min(window.devicePixelRatio || 1, 1.35);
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
