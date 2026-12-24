import type { PetActionId, PetFlameIntensity, PetJetpackVariant, PetPrefs, PetSpeechContext, PetState, PetViewport } from './types';

export const PET_PREFS_STORAGE_KEY = 'yellven_pet_prefs';
export const DEFAULT_PET_CHARACTER_ID = 'astro-bot';
export const DESKTOP_PET_SIZE = { petWidth: 68, petHeight: 78 };
export const MOBILE_PET_SIZE = { petWidth: 56, petHeight: 64 };
export const PET_MARGIN = 16;

type Random = () => number;
type PrefsStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function readPetPrefs(storage?: Pick<PrefsStorage, 'getItem'>): PetPrefs {
  try {
    const raw = (storage ?? localStorage).getItem(PET_PREFS_STORAGE_KEY);
    const saved = JSON.parse(raw || '{}');
    return {
      sleeping: saved?.sleeping === true,
      muted: saved?.muted === true,
      characterId: typeof saved?.characterId === 'string' && saved.characterId.trim()
        ? saved.characterId : DEFAULT_PET_CHARACTER_ID,
    };
  } catch {
    return { sleeping: false, muted: false, characterId: DEFAULT_PET_CHARACTER_ID };
  }
}

export function writePetPrefs(prefs: PetPrefs, storage?: Pick<PrefsStorage, 'setItem'>) {
  try {
    (storage ?? localStorage).setItem(PET_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Keep in-memory controls usable when storage is unavailable.
  }
}

function clampX(x: number, width: number, petWidth: number) {
  return Math.max(PET_MARGIN, Math.min(x, width - petWidth - PET_MARGIN));
}

export function clampPetPosition(
  x: number, y: number, viewportWidth: number, viewportHeight: number, petWidth: number, petHeight: number,
) {
  return {
    x: clampX(x, viewportWidth, petWidth),
    y: Math.max(0, Math.min(y, viewportHeight - petHeight - 80)),
  };
}

export function createInitialPetState(viewportWidth: number, petWidth: number, nowMs: number): PetState {
  const x = clampX(0.8 * (viewportWidth - petWidth), viewportWidth, petWidth);
  return {
    x, y: 0, direction: 'left', action: 'idle',
    actionStartedAt: nowMs, actionEndsAt: nowMs + 3600,
    startX: x, targetX: x, peakHeight: 0,
    vx: 0, vy: 0, tilt: 0, bounces: 0, flameIntensity: 'none',
    isDragging: false, falling: false, fallSpeed: 0, thrusterActive: false,
    speech: null, speechEndsAt: 0,
  };
}

export function pickNextAutonomousAction(prevAction: PetActionId, rng: Random = Math.random): PetActionId {
  const roll = rng() * (prevAction === 'jetpack' ? 0.88 : 1);
  if (roll < 0.45) return 'walk';
  if (roll < 0.70) return 'idle';
  if (roll < 0.88 || prevAction === 'jetpack') return 'wave';
  return 'jetpack';
}

const variants: PetJetpackVariant[] = ['misfire', 'cruise', 'overdrive'];

export function pickJetpackVariant(lastVariant?: PetJetpackVariant, rng: Random = Math.random): PetJetpackVariant {
  const choices = variants.filter(variant => variant !== lastVariant);
  return choices[Math.floor(rng() * choices.length)] ?? choices[0];
}

const routes: Record<string, string[]> = {
  '/': ['欢迎回到靠谱档案！', '首页巡逻中，想先逛哪里？', '已抵达主页，信号良好。'],
  '/funds': ['限购雷达上线，留意更新时间哦。', '陪你看看今天的基金限额。', 'QDII 观测站，收到！'],
  '/notes': ['这页笔记，值得慢慢读。', '笔记翻到哪儿了？我来当书签。', '把灵感收进笔记里吧。'],
  '/projects': ['项目舱已开启，来看看新作品。', '一起拆解这些小项目吧！'],
  '/changelog': ['日志里藏着好多小改动。', '更新记录已展开，看看新鲜事！'],
  '/admin': ['后台值班中，记得保存修改。', '管理舱就绪，我在旁边待命。'],
};
const themes: Record<string, string[]> = {
  wormhole: ['穿过虫洞，星光落在面罩上了。', '星云航线已校准。'],
  paper: ['宣纸上的朱砂，像我的信号灯。', '纸张暖暖的，适合写字。'],
  terminal: ['琥珀终端在线，等待指令。', '滴，终端自检通过！'],
  blueprint: ['蓝图铺好了，下一笔画哪里？', '深海坐标已标记。'],
  pine: ['松林里好安静，听见风了吗？', '翠绿护目模式开启。'],
  porcelain: ['青瓷晨雾，像刚擦亮的舷窗。', '这抹钴蓝真清爽。'],
  obsidian: ['曜石黑里，我的小灯更亮了。', '黑白世界也有星光。'],
};
const actions: Record<PetActionId, string[]> = {
  idle: ['小憩一下，顺便充个电。', '我就在这里，随时待命。'],
  walk: ['开始巡逻，左、右、左！', '去屏幕那头看看。'],
  wave: ['嗨，收到你的信号啦！', '你好呀，击个掌！', '看见我挥手了吗？'],
  jetpack: ['三、二、一，点火！', '双引擎启动，起飞！', '借一点星光，飞喽！'],
  dizzy: ['天旋地转…好多小星星…', '推力开太猛了，让我坐着缓一缓…', '陀螺仪彻底晕菜了…'],
  dragged: ['哇，失重了！', '轻一点，我的天线怕痒。', '抓稳啦，要去哪儿？'],
  sleep: ['进入休眠舱，晚安。', '低功耗模式开启。'],
};
const flightLines: Record<PetJetpackVariant, string[]> = {
  misfire: ['咳咳，引擎哑火了…', '燃料好像不太够，刚才那下不算！', '推进器打了个喷嚏…'],
  cruise: ['巡航开始，带你兜个风！', '看我沿着星轨滑翔～', '航线已锁定，出发！'],
  overdrive: ['糟糕，油门卡住啦！', '推力超限！刹车在哪儿？', '啊啊啊，快让开！'],
};
const wake = ['伸个懒腰，满电归队！', '早安，休眠舱已解锁！', '我醒啦，继续陪你逛。'];

type SpeechCue = 'wake' | 'route' | 'action';

export function resolvePetSpeech(
  context: PetSpeechContext, lastSpeech?: string, rng: Random = Math.random, cue?: SpeechCue,
): string {
  const { pathname, themeId, hour, action } = context;
  const route = routes['/' + pathname.split('/')[1]] ?? routes['/'];
  const time = hour < 5 || hour >= 23 ? ['夜深了，记得休息哦。', '深夜巡航，我把灯调暗一点。']
    : hour < 12 ? ['早上好，新的一天开始了！', '早安，先喝一口水吧。']
    : hour < 18 ? ['午后好，起来活动一下吧。', '下午茶时间，给自己充点电。']
    : ['晚上好，今天辛苦啦。', '夜幕降临，导航灯亮起来了。'];
  const theme = Array.isArray(themes[themeId]) ? themes[themeId] : [];
  const pool = cue === 'wake' ? wake : cue === 'route' ? route
    : action === 'jetpack' && context.jetpackVariant ? flightLines[context.jetpackVariant]
    : cue === 'action' || action === 'jetpack' || action === 'dragged' || action === 'dizzy' ? actions[action]
    : [...actions[action], ...route, ...time, ...theme];
  const choices = pool.filter(line => line !== lastSpeech);
  return choices[Math.floor(rng() * choices.length)] ?? choices[0];
}

export function speak(
  state: PetState, context: PetSpeechContext, nowMs: number, rng: Random = Math.random, cue?: SpeechCue,
): PetState {
  // Keep the surprise until a failed launch has actually hit the floor.
  const jetpackVariant = state.jetpackVariant === 'misfire' && actionProgress(state, nowMs) < MISFIRE_LANDING
    ? undefined : state.jetpackVariant;
  const speech = resolvePetSpeech({ ...context, action: state.action, jetpackVariant }, state.lastSpeech, rng, cue);
  const speechEndsAt = state.action === 'dizzy' ? state.actionEndsAt : nowMs + 3200;
  return { ...state, speech, lastSpeech: speech, speechEndsAt };
}

const MISFIRE_LANDING = 0.46;
const OVERDRIVE_LAUNCH = 0.1;

function cruiseX(x: number, width: number, petWidth: number) {
  const space = width - petWidth;
  const margin = Math.min(40, space / 2);
  return clampX(Math.max(margin, Math.min(x, space - margin)), width, petWidth);
}

export function startPetAction(
  state: PetState, action: PetActionId, viewportWidth: number, petWidth: number,
  nowMs: number, rng: Random = Math.random, options: { release?: boolean; variant?: PetJetpackVariant } = {},
): PetState {
  const jetpackVariant = action === 'jetpack'
    ? options.variant ?? pickJetpackVariant(state.lastJetpackVariant, rng) : undefined;
  const x = jetpackVariant === 'cruise' ? cruiseX(state.x, viewportWidth, petWidth)
    : clampX(state.x, viewportWidth, petWidth);
  const release = action === 'idle' && (options.release || state.action === 'dragged');
  const y = action === 'dragged' || release ? state.y : 0;
  let targetX = x;
  let duration = Infinity;
  let peakHeight = 0;
  let vx = 0;
  if (action === 'walk') {
    const left = x - PET_MARGIN;
    const right = clampX(viewportWidth, viewportWidth, petWidth) - x;
    const min = Math.min(90, Math.max(left, right));
    const sign = left < min ? 1 : right < min ? -1 : rng() < 0.5 ? -1 : 1;
    const distance = min + rng() * ((sign < 0 ? left : right) - min);
    targetX = x + sign * distance;
    duration = Math.max(250, distance * 1000 / (65 + 30 * rng()));
  } else if (jetpackVariant === 'misfire') {
    duration = 2200 + rng() * 400;
    peakHeight = 26 + rng() * 22;
  } else if (jetpackVariant === 'cruise') {
    const sign = x > (viewportWidth - petWidth) / 2 ? -1 : 1;
    targetX = cruiseX(x + sign * (180 + rng() * 180), viewportWidth, petWidth);
    peakHeight = 110 + rng() * 90;
    duration = 3400 + rng() * 800;
  } else if (jetpackVariant === 'overdrive') {
    // actionEndsAt marks engine cutout. The final free fall runs until contact.
    duration = 2700 + rng() * 600;
    const right = clampX(viewportWidth, viewportWidth, petWidth);
    targetX = x > (viewportWidth - petWidth) / 2 ? PET_MARGIN : right;
    const sideHits = 1 + Math.min(2, Math.floor(rng() * 3));
    // Vary where the last ricochet stalls, leaving room for the seated pose.
    const finalLeg = 0.2 + 0.6 * rng();
    const distance = Math.abs(targetX - x) + (sideHits - 1 + finalLeg) * (right - PET_MARGIN);
    vx = Math.sign(targetX - x) * distance * 1000 / (duration * (1 - OVERDRIVE_LAUNCH));
  } else if (action === 'dizzy') {
    duration = 2800 + rng() * 800;
  } else if (action === 'wave') {
    duration = 2200 + rng() * 800;
  } else if (action === 'idle') {
    duration = 2600 + rng() * 2600;
  }
  return {
    ...state, x, y, action, startX: x, targetX, peakHeight,
    jetpackVariant, lastJetpackVariant: jetpackVariant ?? state.lastJetpackVariant,
    vx, vy: 0, tilt: 0, flameIntensity: 'none', bounces: action === 'dizzy' ? state.bounces : 0,
    direction: targetX === x ? state.direction : targetX < x ? 'left' : 'right',
    actionStartedAt: nowMs, actionEndsAt: nowMs + duration,
    isDragging: action === 'dragged', falling: release && y > 0,
    fallSpeed: 0, thrusterActive: false,
    ...((action === 'sleep' || action === 'dizzy') && { speech: null, speechEndsAt: 0 }),
  };
}

export function actionProgress(state: PetState, nowMs: number) {
  return Math.min(1, Math.max(0, (nowMs - state.actionStartedAt) / (state.actionEndsAt - state.actionStartedAt)));
}

function smooth(t: number) {
  return t * t * (3 - 2 * t);
}

function thrust(flameIntensity: PetFlameIntensity) {
  return { flameIntensity, thrusterActive: flameIntensity !== 'none' };
}

function stepMisfire(state: PetState, p: number, view: PetViewport): PetState {
  const rise = Math.max(0, Math.min(1, (p - 0.16) / 0.16));
  const drop = Math.max(0, Math.min(1, (p - 0.32) / (MISFIRE_LANDING - 0.32)));
  const lift = smooth(rise) * (1 - drop * drop);
  const wobble = lift > 0 ? Math.sin(40 * p) * lift : 0;
  const position = clampPetPosition(state.startX + 5 * wobble, state.peakHeight * lift,
    view.width, view.height, view.petWidth, view.petHeight);
  return {
    ...state, ...position, tilt: 9 * wobble,
    ...thrust(p >= 0.16 && p < 0.32 ? 'sputter' : 'none'),
  };
}

function stepCruise(state: PetState, p: number, view: PetViewport): PetState {
  const t = Math.max(0, (p - 0.15) / 0.85);
  const travel = smooth(t);
  const start = cruiseX(state.startX, view.width, view.petWidth);
  const span = cruiseX(state.targetX, view.width, view.petWidth) - start;
  const peak = Math.min(state.peakHeight, Math.max(0, view.height - view.petHeight - 96));
  // One eased parameter drives the arc and its derivative drives the bank.
  const speed = 6 * t * (1 - t) * 1000 / (0.85 * (state.actionEndsAt - state.actionStartedAt));
  const vx = span * speed;
  const y = p === 1 ? 0 : peak * Math.sin(Math.PI * travel);
  return {
    ...state, x: start + span * travel, y, vx,
    vy: peak * Math.PI * Math.cos(Math.PI * travel) * speed,
    tilt: y > 0 ? Math.sign(vx) * 20 * 4 * t * (1 - t) * Math.min(1, y / 15) : 0,
    ...thrust(p >= 0.12 && p < 1 ? 'normal' : 'none'),
  };
}

function stepOverdrive(state: PetState, dtMs: number, nowMs: number, view: PetViewport): PetState {
  const { actionStartedAt, actionEndsAt } = state;
  const launch = actionStartedAt + (actionEndsAt - actionStartedAt) * OVERDRIVE_LAUNCH;
  if (nowMs < launch) return state;
  const right = clampX(view.width, view.width, view.petWidth);
  const top = Math.max(0, view.height - view.petHeight - 80);
  let { x, y, vx, vy, tilt, bounces } = state;
  // Cross the vertical span 2.6 times: ceiling, floor, then stall well above ground.
  if (!state.thrusterActive && !state.falling) vy = top * 2600 / (actionEndsAt - launch);
  const poweredMs = Math.min(nowMs, actionEndsAt) - Math.max(nowMs - dtMs, launch);
  for (let remaining = poweredMs; remaining > 0; remaining -= 8) {
    const dt = Math.min(remaining, 8) / 1000;
    x += vx * dt;
    y += vy * dt;
    // Reflect the distance past the wall too, so a slow frame does not lose speed.
    if (right > PET_MARGIN && (x < PET_MARGIN || x > right)) {
      x = 2 * (x < PET_MARGIN ? PET_MARGIN : right) - x;
      vx = -vx;
      bounces++;
    }
    if (top > 0 && (y < 0 || y > top)) {
      y = 2 * (y < 0 ? 0 : top) - y;
      vy = -vy;
      bounces++;
    }
    const heading = Math.atan2(vx, vy) * 180 / Math.PI;
    const turn = ((heading - tilt + 540) % 360) - 180;
    tilt += turn * Math.min(1, dt * 14);
    tilt = ((tilt + 540) % 360) - 180;
  }
  const falling = nowMs >= actionEndsAt;
  const direction = vx === 0 ? state.direction : vx < 0 ? 'left' : 'right';
  if (falling) {
    const dt = Math.min(dtMs, nowMs - actionEndsAt) / 1000;
    vx = 0;
    if (!state.falling) vy = 0;
    const gravity = 2200;
    y += vy * dt - gravity * dt * dt / 2;
    vy -= gravity * dt;
    tilt *= Math.exp(-dt * 7);
  }
  return {
    ...state, ...clampPetPosition(x, y, view.width, view.height, view.petWidth, view.petHeight),
    vx, vy, tilt, direction, bounces, falling, ...thrust(falling ? 'none' : 'overdrive'),
  };
}

export function stepPetState(
  state: PetState, dtMs: number, nowMs: number, viewport: PetViewport,
  speechContext: PetSpeechContext, muted: boolean, rng: Random = Math.random,
): PetState {
  const { width, height, petWidth, petHeight } = viewport;
  if (state.speech && (muted || nowMs >= state.speechEndsAt)) {
    state = { ...state, speech: null, speechEndsAt: 0 };
  }
  if (state.isDragging || state.action === 'sleep') return state;
  if (state.action === 'dragged') {
    state = startPetAction(state, 'idle', width, petWidth, nowMs, rng, { release: true });
  }

  if (state.y > 0 && state.action !== 'jetpack') {
    // Short substeps keep a dropped frame from skipping the braking zone.
    let { y, fallSpeed } = state;
    for (let remaining = dtMs; remaining > 0 && y > 0; remaining -= 16) {
      const dt = Math.min(16, remaining) / 1000;
      fallSpeed += 1050 * dt;
      if (y <= 44) fallSpeed = Math.min(fallSpeed, 28 + 6 * y);
      y = Math.max(0, y - fallSpeed * dt);
    }
    return {
      ...state, y, falling: y > 0, fallSpeed: y ? fallSpeed : 0,
      ...thrust(y > 0 && y <= 44 ? 'normal' : 'none'),
    };
  }

  const p = actionProgress(state, nowMs);
  if (state.action === 'walk') {
    const x = state.startX + (state.targetX - state.startX) * p;
    state = { ...state, x: clampX(x, width, petWidth) };
  } else if (state.jetpackVariant === 'misfire') {
    const touchdown = state.actionStartedAt + MISFIRE_LANDING * (state.actionEndsAt - state.actionStartedAt);
    const landed = nowMs >= touchdown && (nowMs - dtMs < touchdown || state.y > 0);
    state = stepMisfire(state, p, viewport);
    if (landed && !muted) state = speak(state, speechContext, nowMs, rng);
  } else if (state.jetpackVariant === 'cruise') {
    state = stepCruise(state, p, viewport);
  } else if (state.jetpackVariant === 'overdrive') {
    const flight = stepOverdrive(state, dtMs, nowMs, viewport);
    if (!flight.falling || flight.y > 0) return flight;
    const dizzy = startPetAction(flight, 'dizzy', width, petWidth, nowMs, rng);
    return muted ? dizzy : speak(dizzy, speechContext, nowMs, rng);
  }
  if (nowMs < state.actionEndsAt) return state;
  const action = state.action === 'dizzy' ? 'idle' : pickNextAutonomousAction(state.action, rng);
  const next = startPetAction(state, action, width, petWidth, nowMs, rng);
  return !muted && !next.speech && action !== 'idle' && rng() < 0.25
    ? speak(next, speechContext, nowMs, rng) : next;
}
