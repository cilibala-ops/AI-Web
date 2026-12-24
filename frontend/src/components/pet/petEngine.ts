import type { PetActionId, PetPrefs, PetSpeechContext, PetState, PetViewport } from './types';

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
  dragged: ['哇，失重了！', '轻一点，我的天线怕痒。', '抓稳啦，要去哪儿？'],
  sleep: ['进入休眠舱，晚安。', '低功耗模式开启。'],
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
    : cue === 'action' || action === 'jetpack' || action === 'dragged' ? actions[action]
    : [...actions[action], ...route, ...time, ...theme];
  const choices = pool.filter(line => line !== lastSpeech);
  return choices[Math.floor(rng() * choices.length)] ?? choices[0];
}

export function speak(
  state: PetState, context: PetSpeechContext, nowMs: number, rng: Random = Math.random, cue?: SpeechCue,
): PetState {
  const speech = resolvePetSpeech({ ...context, action: state.action }, state.lastSpeech, rng, cue);
  return { ...state, speech, lastSpeech: speech, speechEndsAt: nowMs + 3200 };
}

export function startPetAction(
  state: PetState, action: PetActionId, viewportWidth: number, petWidth: number,
  nowMs: number, rng: Random = Math.random, options: { release?: boolean } = {},
): PetState {
  const x = clampX(state.x, viewportWidth, petWidth);
  const release = action === 'idle' && (options.release || state.action === 'dragged');
  const y = action === 'dragged' || release ? state.y : 0;
  let targetX = x;
  let duration = Infinity;
  let peakHeight = 0;
  if (action === 'walk') {
    const left = x - PET_MARGIN;
    const right = clampX(viewportWidth, viewportWidth, petWidth) - x;
    const min = Math.min(90, Math.max(left, right));
    const sign = left < min ? 1 : right < min ? -1 : rng() < 0.5 ? -1 : 1;
    const distance = min + rng() * ((sign < 0 ? left : right) - min);
    targetX = x + sign * distance;
    duration = Math.max(250, distance * 1000 / (65 + 30 * rng()));
  } else if (action === 'jetpack') {
    peakHeight = 120 + rng() * 60;
    const sign = x > viewportWidth / 2 ? -1 : 1;
    targetX = clampX(x + sign * (36 + rng() * 60), viewportWidth, petWidth);
    duration = 3400 + rng() * 800;
  } else if (action === 'wave') {
    duration = 2200 + rng() * 800;
  } else if (action === 'idle') {
    duration = 2600 + rng() * 2600;
  }
  return {
    ...state, x, y, action, startX: x, targetX, peakHeight,
    direction: targetX === x ? state.direction : targetX < x ? 'left' : 'right',
    actionStartedAt: nowMs, actionEndsAt: nowMs + duration,
    isDragging: action === 'dragged', falling: release && y > 0,
    fallSpeed: 0, thrusterActive: false,
    ...(action === 'sleep' && { speech: null, speechEndsAt: 0 }),
  };
}

export function actionProgress(state: PetState, nowMs: number) {
  return Math.min(1, Math.max(0, (nowMs - state.actionStartedAt) / (state.actionEndsAt - state.actionStartedAt)));
}

function smooth(t: number) {
  return t * t * (3 - 2 * t);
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
      thrusterActive: y > 0 && y <= 44,
    };
  }

  if (state.action === 'walk' || state.action === 'jetpack') {
    const p = actionProgress(state, nowMs);
    const flying = state.action === 'jetpack';
    const lift = Math.max(0, (p - 0.15) / 0.4);
    const drift = flying ? smooth(Math.max(0, (p - 0.15) / 0.85)) : p;
    const x = state.startX + (state.targetX - state.startX) * drift;
    // Rise to the apex, hover down to 72%, then ease into touchdown.
    const y = !flying ? 0 : state.peakHeight * (
      p < 0.55 ? smooth(lift)
        : p < 0.75 ? 1 - 0.28 * smooth((p - 0.55) / 0.2)
        : 0.72 * (1 - smooth((p - 0.75) / 0.25))
    );
    state = {
      ...state, ...clampPetPosition(x, y, width, height, petWidth, petHeight),
      thrusterActive: flying && p >= 0.12 && p < 1,
    };
  }
  if (nowMs < state.actionEndsAt) return state;
  const action = pickNextAutonomousAction(state.action, rng);
  const next = startPetAction(state, action, width, petWidth, nowMs, rng);
  return !muted && !next.speech && action !== 'idle' && rng() < 0.25
    ? speak(next, speechContext, nowMs, rng) : next;
}
