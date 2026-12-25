// World XY is measured in uniform stage units (aspect-independent), Z in timeline intervals.
// Generate the shader's centerline from the same coefficients as the CPU projection.
const amplitude = [0.29, 0.086];
const frequency = [0.46, 0.58];
const phase = [-0.92, 0.35];
const horizon = 0.355,
  perspective = 0.39;
const radius = [0.7, 0.59];

export function stageUnit(w: number, h: number) {
  return Math.min(w * 0.85, h);
}

export function bend(t: number) {
  return {
    x: amplitude[0] * Math.sin(frequency[0] * t + phase[0]),
    y: amplitude[1] * Math.sin(frequency[1] * t + phase[1]),
  };
}

export type Camera = { x: number; y: number; z: number; bank: number };

export function projectPoint(
  camera: Camera,
  w: number,
  h: number,
  t: number,
  x: number,
  y: number
) {
  const center = bend(t);
  const unit = stageUnit(w, h);
  const scale = 1 / (1 + (t - camera.z) * perspective);
  const dx = (center.x + x - camera.x) * scale * unit;
  const dy = (center.y + y - camera.y) * scale * unit;
  const c = Math.cos(camera.bank),
    s = Math.sin(camera.bank);
  return { x: w * 0.5 + c * dx - s * dy, y: h * horizon + s * dx + c * dy, scale };
}

const vertex = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0., 1.); }
`;

const fragment = `
precision highp float;
uniform vec2 uResolution;
uniform float uCameraX, uCameraY, uCameraZ, uTime, uVelocity, uBank, uReducedMotion;
uniform vec4 uMilestones;
uniform sampler2D uNoise;
const float TAU = 6.28318530718;
const vec3 ice = vec3(0.27, 0.81, 1.0);
const vec3 frost = vec3(0.80, 0.95, 1.0);
const vec3 blue = vec3(0.085, 0.32, 1.0);
const vec3 gold = vec3(1.0, 0.43, 0.065);
const vec3 night = vec3(0.012, 0.0235, 0.067);
const vec2 radius = vec2(${radius});

vec2 bend(float t) {
  return vec2(${amplitude}) * sin(vec2(${frequency}) * t + vec2(${phase}));
}

// Inverse of projectPoint. A ray through the screen intersects each z-plane
// at ray * (1 + perspective * depth) relative to the camera.
vec2 section(vec2 ray, float depth) {
  return (vec2(uCameraX, uCameraY) + ray * (1.0 + ${perspective} * depth)
    - bend(uCameraZ + depth)) / radius;
}
float glow(float d, float width) {
  float x = d / width;
  return 1.0 / (1.0 + x*x);
}
float loopDist(float x) { return abs(fract(x + 0.5) - 0.5); }

// The noise tile repeats. Integer turns on the angular axis keep all octaves
// continuous, even where atan jumps from +pi to -pi.
float fbm(vec2 uv) {
  float value = 0.0, weight = 0.52;
  for (int i = 0; i < 6; ++i) {
    value += weight * texture2D(uNoise, uv).r;
    uv = 2.0 * uv + vec2(0.37, 0.13);
    weight *= 0.52;
  }
  return value;
}

float stars(vec2 uv, vec2 grid, float time) {
  vec2 cell = floor(uv * grid);
  // Shift the fine star grid so its four tiles have distinct constellations.
  cell.y += 37.0 * mod(floor(cell.x / 256.0), 4.0);
  vec4 seed = texture2D(uNoise, (cell + 0.5) / 256.0);
  vec2 delta = fract(uv * grid) - 0.18 - 0.64 * seed.xy;
  float d = dot(delta, delta);
  float brightness = smoothstep(0.72, 1.0, seed.z);
  return brightness * (0.8 + 0.2 * sin(time * 1.7 + seed.w * TAU))
    * (exp(-d * 580.0) + 0.12 * exp(-d * 65.0));
}

vec3 ribbons(float angle, float z, float time, float turbulence) {
  // A twisted sheet of plasma, split into filaments by turbulent shear.
  float a = angle + 0.043 * z + 0.032 * sin(1.15 * z + angle * TAU);
  float field = a * 3.0 + 0.06 * sin(z * 1.5 - time * 0.32) + turbulence * 0.07;
  float d = loopDist(field);
  float wisp = fbm(vec2(field, (z - time * 0.42) * 0.007));
  float wave = 0.52 + 0.48 * sin(1.8 * z - time * 0.85 + TAU * angle);
  float fibers = glow(d + (wisp - 0.5) * 0.067, 0.008);
  vec3 light = blue * glow(d, 0.13) * (0.18 + wisp * 0.85)
             + ice * (glow(d, 0.032) * 0.67 + fibers * 0.86)
             + frost * glow(d, 0.005) * 1.85;
  float companion = loopDist(field - 0.11 - 0.065 * sin(z * 0.95));
  light += ice * (0.55 * glow(companion, 0.004) + 0.24 * glow(companion, 0.02));
  return light * (0.38 + wave * 0.92);
}

vec3 streaks(float angle, float z, float time, float speed, float lanes) {
  float lane = angle * lanes;
  vec4 seed = texture2D(uNoise, vec2((floor(lane) + 0.5) / 256.0, lanes / 256.0));
  float d = abs(fract(lane) - 0.18 - seed.x * 0.64);
  // Each head travels in increasing world Z, with its tail behind it.
  float tail = fract(seed.y + (time * (0.42 + 0.6 * seed.z) - z) * 0.32);
  float beam = exp(-tail / (0.028 + speed * 0.095 + 0.057 * seed.w));
  float power = smoothstep(0.2, 0.98, seed.w) * beam * smoothstep(0.0, 0.006, tail);
  vec3 tint = seed.z < 0.26 ? gold : ice;
  return power * (tint * (2.6 * glow(d, 0.052) + 0.56 * glow(d, 0.21))
                  + vec3(1.0, 0.86, 0.68) * glow(d, 0.018));
}

void main() {
  vec2 screenPx = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  vec2 screen = screenPx / uResolution;
  float unit = min(uResolution.x * 0.85, uResolution.y);
  float c = cos(uBank), s = sin(uBank);
  vec2 ray = (mat2(c,-s,s,c) * (screenPx - vec2(uResolution.x * 0.5, uResolution.y * ${horizon}))) / unit;
  float time = uTime * (1.0 - uReducedMotion);
  float speed = min(1.0, abs(uVelocity) * 0.22) * (1.0 - uReducedMotion);

  // March a skewed cylinder. Bracket the first wall crossing, then refine
  // the hit so the starfield and fine filaments stay locked during flights.
  float lo = -2.5, hi = lo;
  for (int i = 0; i < 30; ++i) {
    hi += 0.5;
    vec2 p = section(ray, hi);
    if (dot(p,p) >= 1.0) break;
    lo = hi;
  }
  for (int i = 0; i < 8; ++i) {
    float mid = (lo + hi) * 0.5;
    vec2 p = section(ray, mid);
    if (dot(p,p) < 1.0) lo = mid;
    else hi = mid;
  }
  float r0 = length(section(ray, lo));
  float r1 = length(section(ray, hi));
  float depth = mix(lo, hi, clamp((1.0 - r0) / max(r1 - r0, 0.00001), 0.0, 1.0));
  float z = uCameraZ + depth;
  vec2 hit = section(ray, depth);
  float angle = atan(hit.y, hit.x + 0.000001) / TAU;
  vec2 uv = vec2(fract(angle), z);
  float theta = TAU * (angle + 0.047 * z);
  vec2 cloud = vec2(cos(theta), sin(theta)) * 0.16 + vec2(z * 0.063, z * 0.095);
  float distortion = fbm(cloud * 0.0625);
  float gas = fbm(cloud * 0.125 + distortion * 0.044);
  float dust = fbm(cloud * 0.5 - gas * 0.055);
  vec3 nebula = mix(vec3(0.065,0.18,0.56), vec3(0.31,0.22,0.79), distortion);
  vec3 wall = vec3(0.013,0.033,0.083) + nebula * pow(gas, 3.5) * (1.2 + dust * 2.05);
  wall += frost * (stars(uv, vec2(256.0, 26.0), time) * 2.2
                 + stars(uv, vec2(1024.0, 86.0), time) * 0.8);
  wall += ribbons(angle, z, time, distortion);
  wall += streaks(angle, z, time, speed, 128.0) + streaks(angle, z, time, speed, 256.0);

  // Integrate luminous cross-sections through the hollow interior. The halo
  // is wider than its core and broken up by the surrounding ionised gas.
  float fog = smoothstep(3.0, 12.5, depth);
  vec3 rings = vec3(0.0);
  for (int i = 0; i < 13; ++i) {
    float t = floor(uCameraZ) - 1.0 + float(i);
    float dz = t - uCameraZ;
    vec2 p = section(ray, dz);
    float d = length(p) - 0.92;
    vec4 dist = abs(uMilestones - t);
    bool gate = min(min(dist.x, dist.y), min(dist.z, dist.w)) < 0.5;
    vec3 tint = gate ? gold : blue;
    float arc = 0.5 + 0.5 * sin(5.0*p.x + 3.0*p.y + t*2.1);
    float scatter = (0.3 + 0.7 * arc) * (0.4 + mix(gas, 0.48, fog));
    float fade = smoothstep(-2.0, -1.0, dz) * (1.0 - smoothstep(5.0, 11.0, dz))
               * (1.0 - smoothstep(depth, depth + 0.8, dz));
    vec3 halo = tint * (glow(d, 0.14) * 0.24 + glow(d, 0.036) * 0.54);
    vec3 core = (gate ? vec3(1.0,0.76,0.38) : ice) * glow(d, 0.007) * 0.96;
    rings += fade * scatter * (halo + core) * (gate ? 1.45 : 0.57);
  }
  vec3 space = night + frost * 0.48 * stars(ray, vec2(128.0, 64.0), time);
  vec3 color = mix(wall, space, fog) + rings;
  color += blue * glow(depth - 6.5, 2.1) * 0.38;
  vec2 edge = abs(screen - 0.5) * 2.0;
  float vignette = 1.0 - 0.74 * smoothstep(0.63, 1.36, length(edge));
  color *= vignette;
  gl_FragColor = vec4(1.0 - exp(-color * 1.24), 1.0);
}
`;

type Frame = {
  camera: Camera;
  time: number;
  velocity: number;
  reduced: boolean;
  milestones: Float32Array;
};

let noisePixels: Uint8Array | undefined;
function getNoisePixels() {
  if (noisePixels) return noisePixels;
  // Seeded, repeating noise. Hardware bilinear filtering supplies value noise
  // without evaluating a hash per octave per fragment.
  const pixels = new Uint8Array(256 * 256 * 4);
  let seed = 42;
  for (let i = 0; i < pixels.length; ++i) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  noisePixels = pixels;
  return pixels;
}

function initGL(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  if (!program) return;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) {
      gl.deleteProgram(program);
      return;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  // Upload independent resources before waiting for the linker.
  const triangle = gl.createBuffer();
  const noise = gl.createTexture();
  function destroy() {
    gl.deleteBuffer(triangle);
    gl.deleteTexture(noise);
    gl.useProgram(null);
    gl.deleteProgram(program);
  }
  if (!triangle || !noise) {
    destroy();
    return;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.bindTexture(gl.TEXTURE_2D, noise);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    256,
    256,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    getNoisePixels()
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Wormhole shader unavailable', gl.getProgramInfoLog(program));
    destroy();
    return;
  }
  gl.useProgram(program);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const resolution = uniform('uResolution'),
    clock = uniform('uTime'),
    speed = uniform('uVelocity');
  const x = uniform('uCameraX'),
    y = uniform('uCameraY'),
    z = uniform('uCameraZ'),
    bank = uniform('uBank');
  const gates = uniform('uMilestones'),
    reduce = uniform('uReducedMotion');
  function draw({ camera, time, velocity, milestones, reduced }: Frame) {
    const w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(resolution, w, h);
    gl.uniform1f(clock, time);
    gl.uniform1f(speed, velocity);
    gl.uniform1f(x, camera.x);
    gl.uniform1f(y, camera.y);
    gl.uniform1f(z, camera.z);
    gl.uniform1f(bank, camera.bank);
    gl.uniform4fv(gates, milestones);
    gl.uniform1f(reduce, Number(reduced));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  return { draw, destroy };
}

function initFallback(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const stars = Array.from({ length: 1300 }, (_, i) => {
    const angle = i * 2.39996,
      r = 0.77 + Math.random() * 0.32;
    return {
      x: Math.cos(angle) * r * radius[0],
      y: Math.sin(angle) * r * radius[1],
      z: Math.random() * 12,
      size: Math.random(),
    };
  });
  return ({ camera, time, milestones, velocity }: Frame) => {
    const w = canvas.width,
      h = canvas.height;
    const unit = stageUnit(w, h);
    const sky = ctx.createRadialGradient(
      w / 2,
      h * horizon,
      0,
      w / 2,
      h * horizon,
      Math.max(w, h) * 0.62
    );
    sky.addColorStop(0, '#030611');
    sky.addColorStop(0.4, '#102753');
    sky.addColorStop(1, '#030611');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = Math.floor(camera.z) - 1; i < camera.z + 10; i++) {
      const p = projectPoint(camera, w, h, i, 0, 0);
      const gate = milestones.includes(i);
      ctx.beginPath();
      ctx.ellipse(
        p.x,
        p.y,
        radius[0] * unit * p.scale * 0.92,
        radius[1] * unit * p.scale * 0.92,
        camera.bank,
        0,
        Math.PI * 2
      );
      ctx.strokeStyle = gate ? '#ffb347' : '#4c75ff';
      for (const width of [62, 21, 4]) {
        ctx.globalAlpha = Math.min(1, p.scale) * (gate ? 1 : 0.6) * (width === 4 ? 0.84 : 0.14);
        ctx.lineWidth = width * p.scale;
        ctx.stroke();
      }
    }
    for (const star of stars) {
      const t = camera.z - 1.5 + ((((star.z + time * 0.45 - camera.z) % 12) + 12) % 12);
      const p = projectPoint(camera, w, h, t, star.x, star.y);
      const length = 0.009 + star.size ** 8 * (0.25 + Math.min(0.55, Math.abs(velocity) * 0.09));
      const q = projectPoint(camera, w, h, t - length, star.x, star.y);
      ctx.globalAlpha = Math.min(1, star.size * p.scale * 1.4);
      ctx.lineWidth = 0.7 + star.size * 1.6;
      ctx.strokeStyle = star.size > 0.975 ? '#ffb347' : '#7be8ff';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
    }
    ctx.restore();
  };
}

export function createWormhole(canvas: HTMLCanvasElement, schedule: () => void) {
  const gl = canvas.getContext('webgl', { alpha: false, depth: false, antialias: false });
  let renderer = gl && initGL(gl);
  // A canvas already bound to WebGL cannot be rebound to 2D after context loss.
  const backup = document.createElement('canvas');
  backup.className = 'log-webgl';
  backup.setAttribute('aria-hidden', 'true');
  let fallback: ReturnType<typeof initFallback> | undefined;
  function lost(e: Event) {
    e.preventDefault();
    renderer = null;
    schedule();
  }
  function restored() {
    renderer = gl && initGL(gl);
    if (renderer) {
      backup.remove();
      fallback = undefined;
    }
    schedule();
  }
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  return {
    resize(w: number, h: number, dpr: number) {
      const ratio = Math.min(dpr, Math.sqrt(1600000 / Math.max(1, w * h)));
      const width = Math.round(w * ratio),
        height = Math.round(h * ratio);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
    },
    draw(frame: Frame) {
      if (renderer) return renderer.draw(frame);
      if (!fallback) {
        canvas.after(backup);
        fallback = initFallback(backup);
      }
      if (backup.width !== canvas.width) backup.width = canvas.width;
      if (backup.height !== canvas.height) backup.height = canvas.height;
      fallback(frame);
    },
    destroy() {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      backup.remove();
      renderer?.destroy();
    },
  };
}
