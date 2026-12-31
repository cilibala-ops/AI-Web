import type {
  PetActionId,
  PetBounce,
  PetFlameIntensity,
  PetFormId,
  PetFormMeta,
  PetJetpackVariant,
  PetPrefs,
  PetSkillId,
  PetSkillMeta,
  PetSpeechContext,
  PetState,
  PetViewport,
} from './types';

export const PET_PREFS_STORAGE_KEY = 'yellven_pet_prefs';
export const DEFAULT_PET_CHARACTER_ID = 'astro-bot';
export const LUFFY_CHARACTER_ID = 'luffy';
export const DESKTOP_PET_SIZE = { petWidth: 68, petHeight: 78 };
export const MOBILE_PET_SIZE = { petWidth: 56, petHeight: 64 };
export const PET_MARGIN = 16;
// Distance between successive heel strikes at the desktop render size.
export const LUFFY_WALK_STEP_PX = 31.5;

export const PET_FORM_META: Record<PetFormId, PetFormMeta> = {
  1: {
    id: 1,
    code: 'Astro-01',
    name: '初始形态',
    nextActionLabel: '装甲着装 · 战术高达态',
  },
  2: {
    id: 2,
    code: 'Astro-02',
    name: '战术高达态',
    nextActionLabel: '裂甲展开 · 裂甲星翼态',
  },
  3: {
    id: 3,
    code: 'Astro-03',
    name: '裂甲星翼态',
    nextActionLabel: '翼舱收纳 · 初始形态',
  },
};

export const LUFFY_FORM_META: Record<PetFormId, PetFormMeta> = {
  1: {
    id: 1,
    code: '草帽小子',
    name: '初始形态',
    nextActionLabel: '开启四档 · 弹力人',
  },
  2: {
    id: 2,
    code: '四档·弹力人',
    name: '四档形态',
    nextActionLabel: '觉醒五档 · 尼卡形态',
  },
  3: {
    id: 3,
    code: '五档·尼卡',
    name: '太阳神形态',
    nextActionLabel: '解除五档 · 回归初始',
  },
};

export const LUFFY_SKILLS_BY_FORM: Record<PetFormId, readonly PetSkillMeta[]> = {
  1: [
    {
      id: 'luffy-eat-meat',
      form: 1,
      label: '大口啃肉',
      shortTag: '日常',
      durationMs: 2500,
      lift: 'none',
    },
    {
      id: 'luffy-g2-steam',
      form: 1,
      label: '蒸汽蓄力',
      shortTag: '二档',
      durationMs: 2400,
      lift: 'none',
    },
    {
      id: 'luffy-g2-jet-pistol',
      form: 1,
      label: '橡胶喷气乱打',
      shortTag: '二档',
      durationMs: 2400,
      lift: 'hop',
      directional: true,
    },
    {
      id: 'luffy-g3-gigant-pistol',
      form: 1,
      label: '橡胶象枪',
      shortTag: '三档',
      durationMs: 2500,
      lift: 'hop',
      directional: true,
    },
    {
      id: 'luffy-g3-balloon',
      form: 1,
      label: '橡胶大气球',
      shortTag: '三档',
      durationMs: 2400,
      lift: 'float',
    },
  ],
  2: [
    {
      id: 'luffy-g4-kong-gun',
      form: 2,
      label: '猿王枪',
      shortTag: '四档',
      durationMs: 2400,
      lift: 'hop',
      directional: true,
    },
    {
      id: 'luffy-g4-kong-organ',
      form: 2,
      label: '猿王群鸦炮',
      shortTag: '四档',
      durationMs: 2500,
      lift: 'hop',
      directional: true,
    },
    {
      id: 'luffy-g4-culverin',
      form: 2,
      label: '大蛇炮',
      shortTag: '四档',
      durationMs: 2400,
      lift: 'hop',
      directional: true,
    },
    {
      id: 'luffy-g4-leo-bazooka',
      form: 2,
      label: '狮子火箭炮',
      shortTag: '四档',
      durationMs: 2400,
      lift: 'hop',
      directional: true,
    },
  ],
  3: [
    {
      id: 'luffy-g5-drums',
      form: 3,
      label: '解放之鼓',
      shortTag: '五档',
      durationMs: 2600,
      lift: 'float',
    },
    {
      id: 'luffy-g5-lightning',
      form: 3,
      label: '手抓雷电',
      shortTag: '五档',
      durationMs: 2800,
      lift: 'lightning-leap',
      directional: true,
    },
    {
      id: 'luffy-g5-bajrang',
      form: 3,
      label: '猿神枪',
      shortTag: '五档',
      durationMs: 2800,
      lift: 'float',
      directional: true,
    },
    {
      id: 'luffy-g5-jump-rope',
      form: 3,
      label: '橡胶蹦床',
      shortTag: '五档',
      durationMs: 2500,
      lift: 'trampoline',
    },
    {
      id: 'luffy-g5-toon-pop',
      form: 3,
      label: '卡通惊吓',
      shortTag: '五档',
      durationMs: 2400,
      lift: 'hop',
    },
  ],
};

const ALL_LUFFY_SKILLS: readonly PetSkillMeta[] = [
  ...LUFFY_SKILLS_BY_FORM[1],
  ...LUFFY_SKILLS_BY_FORM[2],
  ...LUFFY_SKILLS_BY_FORM[3],
];

export const LUFFY_LOCOMOTION_LABEL: Record<PetFormId, string> = {
  1: '大步走路',
  2: '弹力跳行',
  3: '风火轮狂奔',
};

export const LUFFY_FLAGSHIP_SKILL: Record<PetFormId, PetSkillId> = {
  1: 'luffy-g3-gigant-pistol',
  2: 'luffy-g4-kong-gun',
  3: 'luffy-g5-lightning',
};

export function getPetFormMeta(characterId: string | undefined, form: PetFormId): PetFormMeta {
  return characterId === LUFFY_CHARACTER_ID ? LUFFY_FORM_META[form] : PET_FORM_META[form];
}

export function getPetSkills(
  characterId: string | undefined,
  form: PetFormId
): readonly PetSkillMeta[] {
  return characterId === LUFFY_CHARACTER_ID ? LUFFY_SKILLS_BY_FORM[form] : [];
}

export function getPetSkillMeta(skillId?: PetSkillId): PetSkillMeta | undefined {
  if (!skillId) return undefined;
  return ALL_LUFFY_SKILLS.find((skill) => skill.id === skillId);
}

export function pickPetSkill(
  characterId: string | undefined,
  form: PetFormId,
  lastSkillId?: PetSkillId,
  rng: Random = Math.random
): PetSkillMeta | undefined {
  const pool = getPetSkills(characterId, form);
  if (!pool.length) return undefined;
  const choices = pool.length > 1 ? pool.filter((item) => item.id !== lastSkillId) : pool;
  return choices[Math.floor(rng() * choices.length)] ?? choices[0];
}

export function nextPetForm(form: PetFormId): PetFormId {
  return form === 1 ? 2 : form === 2 ? 3 : 1;
}

export function transformDuration(from: PetFormId, to: PetFormId): number {
  if (from === 1 && to === 2) return 2200;
  if (from === 2 && to === 3) return 2600;
  return 1900;
}

export function transformCommitProgress(from: PetFormId, to: PetFormId): number {
  return from === 3 && to === 1 ? 0.5 : 0.56;
}

const FORM1_MAX_WAIT_MS = 45_000;

export function scheduleNextFormCheck(
  form: PetFormId,
  nowMs: number,
  rng: Random = Math.random
): number {
  if (form === 1) return nowMs + 22_000 + rng() * 14_000;
  if (form === 2) return nowMs + 30_000 + rng() * 15_000;
  return nowMs + 25_000 + rng() * 15_000;
}

export function shouldTriggerAutoTransform(
  state: PetState,
  nowMs: number,
  rng: Random = Math.random
): boolean {
  if (
    state.action === 'sleep' ||
    state.action === 'transform' ||
    state.action === 'dragged' ||
    state.action === 'dizzy' ||
    state.falling ||
    state.y > 0
  ) {
    return false;
  }
  if (nowMs < state.nextFormCheckAt) return false;
  if (state.form === 1) {
    if (nowMs - state.formChangedAt >= FORM1_MAX_WAIT_MS) return true;
    return rng() < 0.55;
  }
  return true;
}

export function advancePetFormImmediate(
  state: PetState,
  nowMs: number,
  rng: Random = Math.random
): PetState {
  const nextForm = nextPetForm(state.form);
  return {
    ...state,
    form: nextForm,
    formChangedAt: nowMs,
    nextFormCheckAt: scheduleNextFormCheck(nextForm, nowMs, rng),
    transformFrom: undefined,
    transformTo: undefined,
    transformSpoke: undefined,
  };
}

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
      characterId:
        typeof saved?.characterId === 'string' && saved.characterId.trim()
          ? saved.characterId
          : DEFAULT_PET_CHARACTER_ID,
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
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
  petWidth: number,
  petHeight: number
) {
  return {
    x: clampX(x, viewportWidth, petWidth),
    y: Math.max(0, Math.min(y, viewportHeight - petHeight - 80)),
  };
}

export function createInitialPetState(
  viewportWidth: number,
  petWidth: number,
  nowMs: number,
  rng: Random = Math.random
): PetState {
  const x = clampX(0.8 * (viewportWidth - petWidth), viewportWidth, petWidth);
  return {
    x,
    y: 0,
    direction: 'left',
    form: 1,
    formChangedAt: nowMs,
    nextFormCheckAt: scheduleNextFormCheck(1, nowMs, rng),
    action: 'idle',
    actionStartedAt: nowMs,
    actionEndsAt: nowMs + 3600,
    startX: x,
    targetX: x,
    peakHeight: 0,
    vx: 0,
    vy: 0,
    tilt: 0,
    bounces: 0,
    flameIntensity: 'none',
    isDragging: false,
    falling: false,
    fallSpeed: 0,
    thrusterActive: false,
    speech: null,
    speechEndsAt: 0,
  };
}

export function pickNextAutonomousAction(
  prevAction: PetActionId,
  rng: Random = Math.random,
  characterId?: string
): PetActionId {
  if (characterId === LUFFY_CHARACTER_ID) {
    // Luffy exclusively runs his own One Piece action loop (running/bounding/whirlwind,
    // 14 form-specific skills, and anime idle) — never reusing Astro-Bot's wave/jetpack.
    if (prevAction === 'skill') {
      return rng() < 0.56 ? 'walk' : 'idle';
    }
    const roll = rng();
    if (roll < 0.36) return 'walk';
    if (roll < 0.78) return 'skill';
    return 'idle';
  }
  const roll = rng() * (prevAction === 'jetpack' ? 0.88 : 1);
  if (roll < 0.45) return 'walk';
  if (roll < 0.7) return 'idle';
  if (roll < 0.88 || prevAction === 'jetpack') return 'wave';
  return 'jetpack';
}

const variants: PetJetpackVariant[] = ['misfire', 'cruise', 'overdrive'];

export function pickJetpackVariant(
  lastVariant?: PetJetpackVariant,
  rng: Random = Math.random
): PetJetpackVariant {
  const choices = variants.filter((variant) => variant !== lastVariant);
  return choices[Math.floor(rng() * choices.length)] ?? choices[0];
}

const routes: Record<string, string[]> = {
  '/': ['欢迎回到靠谱档案！', '首页巡逻中，想先逛哪里？', '已抵达主页，信号良好。'],
  '/funds': ['限购雷达上线，留意更新时间哦。', '陪你看看今天的基金限额。', 'QDII 观测站，收到！'],
  '/radar': ['跨市场雷达扫描中，看看风向标吧！', '宏观温度计已就绪，留意周期信号哦。'],
  '/etf': ['汪汪队雷达开机，看看今天国家队上班没！', '宽基 ETF 成交额已对齐，盯紧放量倍数哦。'],
  '/stocks': ['个股研报舱已打开，先看机构持仓还是体检？', '财报与产业链图谱已校准，慢慢研究！'],
  '/intel': ['每日情报已精编完毕，两分钟扫完重点！', '去噪模式启动，只看今天的重点情报。'],
  '/notes': ['这页笔记，值得慢慢读。', '笔记翻到哪儿了？我来当书签。', '把灵感收进笔记里吧。'],
  '/projects': ['项目舱已开启，来看看新作品。', '一起拆解这些小项目吧！'],
  '/lab': ['欢迎来到实验室！试试星球或 K 线盲测？', '实验台已通电，动手调调参数吧！'],
  '/changelog': ['日志里藏着好多小改动。', '更新记录已展开，看看新鲜事！'],
  '/admin': ['后台值班中，记得保存修改。', '管理舱就绪，我在旁边待命。'],
};
const themes: Record<string, string[]> = {
  wormhole: ['穿过虫洞，星光落在面罩上了。', '星云航线已校准。'],
  'wormhole-void': ['纯黑虚空里，流光轨迹格外清晰。', '已切入虚空航道，星光全速推进。'],
  porcelain: ['青瓷晨雾，像刚擦亮的舷窗。', '这抹钴蓝真清爽。'],
  obsidian: ['曜石黑里，我的小灯更亮了。', '黑白世界也有星光。'],
};
const actions: Record<PetActionId, string[]> = {
  idle: ['小憩一下，顺便充个电。', '我就在这里，随时待命。'],
  walk: ['开始巡逻，左、右、左！', '去屏幕那头看看。'],
  wave: ['嗨，收到你的信号啦！', '你好呀，击个掌！', '看见我挥手了吗？'],
  jetpack: ['三、二、一，点火！', '双引擎启动，起飞！', '借一点星光，飞喽！'],
  skill: ['核心模组展开，全功率运转！', '星轨能量同步完毕！'],
  transform: ['装甲同步中，准备变形！', '星核能源接入，形态切换！'],
  dizzy: ['天旋地转…好多小星星…', '推力开太猛了，让我坐着缓一缓…', '陀螺仪彻底晕菜了…'],
  dragged: ['哇，失重了！', '轻一点，我的天线怕痒。', '抓稳啦，要去哪儿？'],
  sleep: ['进入休眠舱，晚安。', '低功耗模式开启。'],
};
const form2Actions: Partial<Record<PetActionId, string[]>> = {
  idle: ['战术装甲在线，观测站全境警戒。', '外甲气压正常，随时准备出击。'],
  walk: ['战术高达态高速巡逻中！', '切角装甲校准完成，加快巡航！'],
  wave: ['战术敬礼！收到你的指令啦！', '虽然套了机甲，击掌还是要温柔点～'],
  jetpack: ['战术推进器全开，升空！', '双翼柄点火，高机动起飞！'],
  dizzy: ['护目镜转成圈圈了…让我缓一缓…', '战术陀螺仪过载啦…'],
  dragged: ['喂，别拎我的金色 V 天线！', '战术装甲也不能防空手抓举呀！'],
};
const form3Actions: Partial<Record<PetActionId, string[]>> = {
  idle: ['六片星翼待命，星核输出平稳。', '裂甲光脉充盈，静待下一次巡航。'],
  walk: ['裂甲星翼微悬滑行，巡逻效率拉满！', '全装翼舱展开中，沿视口低空巡航～'],
  wave: ['星翼展开向你致意！酷不酷？', '全武装形态，照样给你挥挥手～'],
  jetpack: ['六翼光刃全开，全速突进！', '星核反应炉满载，起飞！'],
  dizzy: ['六片翅膀都转打结了…先坐下歇会儿…', '星核有点晕头转向，稍等重启…'],
  dragged: ['全装机甲被拎起来了好没面子呀！', '小心翼舱刮到天花板，轻点放我下来！'],
};
const transformLines: Record<PetFormId, string[]> = {
  1: [
    '翼舱逐片折叠收纳，切回节能巡逻态～',
    '装甲回收完毕，轻装上阵更轻松！',
    '呼——裂甲模式冷却完成，回归初始形态。',
  ],
  2: [
    '战术高达装甲逐片锁定，V 字天线展开！',
    '切角外甲着装完毕，进入高机动巡逻态！',
    '检测到星核充能，战术高达态上线！',
  ],
  3: [
    '裂甲星翼全开——六片机械翼舱与双轨炮上线！',
    '星核超限突破！冰青裂甲光脉全面贯通！',
    '全装翼舱展开完毕，进入最高巡航形态！',
  ],
};
const flightLines: Record<PetJetpackVariant, string[]> = {
  misfire: ['咳咳，引擎哑火了…', '燃料好像不太够，刚才那下不算！', '推进器打了个喷嚏…'],
  cruise: ['巡航开始，带你兜个风！', '看我沿着星轨滑翔～', '航线已锁定，出发！'],
  overdrive: ['糟糕，油门卡住啦！', '推力超限！刹车在哪儿？', '啊啊啊，快让开！'],
};
const wake = ['伸个懒腰，满电归队！', '早安，休眠舱已解锁！', '我醒啦，继续陪你逛。'];
const astroSwitch = ['Astro-Bot 归队，星轨观测继续！', '机甲伙伴已上线，随时待命！'];

const luffyRoutes: Record<string, string[]> = {
  '/': ['欢迎登上靠谱号！下一座岛去哪儿？', '我是蒙奇·D·路飞，陪你一起逛主页！'],
  '/funds': ['这里在看基金限额？听起来像娜美管账的宝库！', '限购情报记好啦，别错过补给窗口！'],
  '/radar': ['跨市场风向标？就像记录指针一样靠谱！', '看着宏观雷达，大海的风向一清二楚！'],
  '/etf': ['汪汪队出动了吗？大资金的动静真热闹！', '宽基成交额对齐啦，盯紧放量信号！'],
  '/stocks': ['个股体检舱？比乔巴的听诊器还细呢！', '这么多财报和产业链，慢慢探索吧！'],
  '/intel': [
    '早报送来啦！新闻鸟刚飞过去，快看看大事件！',
    '翻翻早报，今天世界又发生什么好玩的事了？',
  ],
  '/notes': ['这页笔记写得真棒，借我当航海日志！', '罗宾肯定喜欢这些慢慢沉淀的笔记。'],
  '/projects': ['哇！弗兰奇看到这些新作品肯定要喊超厉害！', '快来看看船舱里藏了什么好玩的！'],
  '/lab': ['实验室！乌索普的新发明也放这儿了吗？', '动手调调参数，来场刺激的冒险吧！'],
  '/changelog': ['日志里记满了航程里的每次进化！', '看看一路走来的航海大事件吧！'],
  '/admin': ['船长室值班中，记得保存修改哦！', '后台甲板风平浪静，我在旁边守着！'],
};
const luffyThemes: Record<string, string[]> = {
  wormhole: ['哇，这片星云像空岛上面的星空！', '穿过时空虫洞，去新世界冒险喽！'],
  'wormhole-void': ['纯黑虚空里的流光，酷得让人眼睛发亮！', '虚空航道全速前进，嘻哈哈！'],
  porcelain: ['青瓷晨雾真清爽，像刚起航的晴朗海面！', '这片晴蓝让我好想出海吃烤肉！'],
  obsidian: ['曜石黑夜里，草帽和海贼精神照样耀眼！', '黑夜航行也不怕，出发！'],
};
const luffyActions: Record<PetActionId, string[]> = {
  idle: ['肚子有点饿了，等会儿有大肉吃吗？', '嘻嘻，戴好草帽随时准备冒险！'],
  walk: ['出发喽！去屏幕那头探探路！', '大步向前，草帽一伙从不停下！'],
  wave: ['哟！我是要成为海贼王的男人！', '嘻嘻嘻，一起去伟大航路吧！', '压好草帽，向你打个招呼！'],
  jetpack: ['橡胶橡胶——火箭发射！！', '抓住云朵飞过去啦——嘻哈哈！'],
  skill: ['看我这招橡胶绝技！', '接招吧，嘻嘻嘻！'],
  transform: ['感觉热血沸腾起来了——变档！', '力量涌上来了，准备换形态！'],
  dizzy: ['呜哇…转得眼睛变成蚊香圈了…', '橡胶弹得太猛了，让我坐着缓一缓…'],
  dragged: ['喂喂！别拉我，脖子要拉长啦！', '哇啊，悬在半空啦，小心我的草帽！'],
  sleep: ['呼——鼻涕泡吹起来，先睡一觉…', '吃饱就犯困，晚安喽…'],
};
const luffyForm2Actions: Partial<Record<PetActionId, string[]>> = {
  idle: ['四档弹力人待命，砰砰砰根本停不下来！', '武装色蒸汽全开，弹性拉满！'],
  walk: ['弹力人跳着前进，每一步都自带回弹！', '砰！砰！弹力巡逻速度加倍！'],
  wave: ['四档重拳致意，这身肌肉够霸气吧！', '放心，击掌的时候我会收住霸气的！'],
  jetpack: ['压缩脚底空气——四档喷射升空！！', '靠弹力踩着空气也能在天上飞！'],
  dizzy: ['弹力球撞得晕头转向啦…砰…', '武装色有点过载，先坐下喘口气…'],
  dragged: ['喂！四档弹力人被拎起来太没威严啦！', '别晃别晃，弹性太好会乱弹的！'],
};
const luffyForm3Actions: Partial<Record<PetActionId, string[]>> = {
  idle: ['嘻哈哈哈哈！解放之鼓响个不停！', '五档模式下连空气都软绵绵的好自由！'],
  walk: ['风火轮双腿全速狂奔——嘻哈哈！', '踏着白云在屏幕底边溜达真开心！'],
  wave: ['嘻哈哈！太阳神尼卡向你挥挥手！', '笑起来吧，自由的鼓点就在耳边！'],
  jetpack: ['踏着白雾和雷光起飞喽——嘻哈哈！', '五档腾云，想去哪儿就能飞去哪儿！'],
  dizzy: ['呜哈哈，连头晕都冒出卡通小星星啦！', '转得像陀螺一样，休息三秒继续笑！'],
  dragged: ['嘻哈哈！随便拉，五档想变多长就变多长！', '羽衣都被拎歪啦，轻点放我下来！'],
};
const luffyTransformLines: Record<PetFormId, string[]> = {
  1: [
    '呼哈…五档用完差点变老头，缓口气戴回草帽！',
    '解放之鼓暂歇，回归轻装草帽路飞！',
    '嘿嘿，充完电又精神满满，继续逛站！',
  ],
  2: [
    '四档——弹力人！！武装色肌肉气球展开！',
    '咬臂吹气完成，红黑霸气与蒸汽全面爆发！',
    '砰砰砰！四档弹力形态上线，准备出击！',
  ],
  3: [
    '嘻哈哈哈哈！！这就是我的最高峰——五档！！',
    '咚咚哒哒——解放之鼓敲响，太阳神尼卡觉醒！',
    '白发燃起、羽衣环绕，全凭想象力的五档降临！',
  ],
};
const luffyFlightLines: Record<PetJetpackVariant, string[]> = {
  misfire: ['哎呀，橡胶弹回来了，刚才那下不算！', '手滑没抓稳，噗通摔回地板啦…'],
  cruise: ['橡胶火箭顺风滑翔——风景真好！', '一路飞过屏幕，嘻嘻嘻！'],
  overdrive: ['哇啊，橡胶弹力失控啦！到处乱撞！', '停不下来啦，像弹球一样飞来飞去！'],
};
const luffySkillLines: Record<PetSkillId, string[]> = {
  'luffy-eat-meat': [
    '肉！！大口吃肉才有劲继续冒险！',
    '哇哈哈，香喷喷的带骨大肉最棒啦！',
    '嚼嚼嚼——吃饱喝足，体力瞬间回满！',
  ],
  'luffy-g2-steam': [
    '二档！全身血液加速，跟得上我的速度吗？',
    '噗咻——白色蒸汽升腾，二档蓄力完成！',
  ],
  'luffy-g2-jet-pistol': ['橡胶橡胶——喷气枪乱打！！', '二档全速连击！漫天拳影接招吧！'],
  'luffy-g3-gigant-pistol': ['三档·骨气球——橡胶橡胶·象枪！！', '吹大武装色巨拳，一击轰碎一切！'],
  'luffy-g3-balloon': ['橡胶橡胶——大气球！什么攻击都能弹飞！', '深吸一口气，变得圆滚滚飘起来啦！'],
  'luffy-g4-kong-gun': [
    '橡胶橡胶——猿王枪！！压缩蓄力爆裂出击！',
    '武装色重拳缩回蓄势——接我一记猿王枪！',
  ],
  'luffy-g4-kong-organ': [
    '橡胶橡胶——猿王群鸦炮！！双臂残影连打！',
    '密集的巨大重拳铺天盖地轰过去！',
  ],
  'luffy-g4-culverin': ['橡胶橡胶——大蛇炮！拐弯追踪绝不落空！', '看我武装色铁拳在空中折线追击！'],
  'luffy-g4-leo-bazooka': [
    '橡胶橡胶——狮子火箭炮！！双掌齐发轰飞！',
    '双臂压到底——四档狮子火箭炮全开！',
  ],
  'luffy-g5-drums': [
    '咚咚哒哒！听见解放之鼓的心跳了吗？嘻哈哈！',
    '嘻哈哈哈哈！心里好自由，笑得停不下来！',
  ],
  'luffy-g5-lightning': [
    '橡胶橡胶——雷！！连闪电都能抓在手里扔！',
    '抓到一道亮晶晶的大闪电，看招——嘻哈哈！',
  ],
  'luffy-g5-bajrang': [
    '橡胶橡胶——猿神枪！！霸缠神拳从天而降！',
    '五档超巨大巨拳蓄满雷光——轰然砸下！',
  ],
  'luffy-g5-jump-rope': [
    '连地板也变成橡胶啦！蹦蹦跳跳真好玩！',
    '嘻哈哈，把大地当成蹦床高高弹起！',
  ],
  'luffy-g5-toon-pop': [
    '呜哇——！！眼珠子都弹出来啦！！',
    '吓我一跳！五档模式连吃惊都是卡通特效，嘻哈哈！',
  ],
};
const luffyWake = [
  '哈欠——睡饱啦！今天的冒险从哪里开始？',
  '鼻涕泡破啦！我醒了，快开饭吧！',
  '戴正草帽，元气满满继续启航！',
];
const luffySwitch = [
  '哟！我是蒙奇·D·路飞，接下来换我陪你逛站！',
  '草帽小子报到！试试右键看我的二三四五档招式！',
];

type SpeechCue = 'wake' | 'route' | 'action' | 'transform' | 'switch';

export function resolvePetSpeech(
  context: PetSpeechContext,
  lastSpeech?: string,
  rng: Random = Math.random,
  cue?: SpeechCue
): string {
  const { pathname, themeId, hour, action, form = 1, characterId, skillId } = context;
  const isLuffy = characterId === LUFFY_CHARACTER_ID;
  const routeTable = isLuffy ? luffyRoutes : routes;
  const themeTable = isLuffy ? luffyThemes : themes;
  const route = routeTable['/' + pathname.split('/')[1]] ?? routeTable['/'];
  const time = isLuffy
    ? hour < 5 || hour >= 23
      ? ['夜深了，连海贼也要在甲板上歇一歇哦。', '这么晚还在航行，别熬太久啦！']
      : hour < 12
        ? ['早安！迎着朝阳起航，元气满满！', '早上好，先吃顿丰盛的早饭吧！']
        : hour < 18
          ? ['下午好！伸个橡胶懒腰活动活动吧！', '午后顺风，来点点心和大肉吗？']
          : ['晚上好！今晚的星空和海风真舒服！', '忙了一天辛苦啦，歇会儿开宴会吧！']
    : hour < 5 || hour >= 23
      ? ['夜深了，记得休息哦。', '深夜巡航，我把灯调暗一点。']
      : hour < 12
        ? ['早上好，新的一天开始了！', '早安，先喝一口水吧。']
        : hour < 18
          ? ['午后好，起来活动一下吧。', '下午茶时间，给自己充点电。']
          : ['晚上好，今天辛苦啦。', '夜幕降临，导航灯亮起来了。'];
  const theme = Array.isArray(themeTable[themeId]) ? themeTable[themeId] : [];
  const baseActions = isLuffy ? luffyActions : actions;
  const f2Actions = isLuffy ? luffyForm2Actions : form2Actions;
  const f3Actions = isLuffy ? luffyForm3Actions : form3Actions;
  const formActionPool =
    form === 3
      ? (f3Actions[action] ?? baseActions[action])
      : form === 2
        ? (f2Actions[action] ?? baseActions[action])
        : baseActions[action];
  const txLines = isLuffy ? luffyTransformLines : transformLines;
  const flyLines = isLuffy ? luffyFlightLines : flightLines;
  const skillPool = skillId ? luffySkillLines[skillId] : undefined;
  const pool =
    cue === 'switch'
      ? isLuffy
        ? luffySwitch
        : astroSwitch
      : cue === 'wake'
        ? isLuffy
          ? luffyWake
          : wake
        : cue === 'route'
          ? route
          : cue === 'transform' || action === 'transform'
            ? txLines[context.transformTo ?? form]
            : action === 'skill' && skillPool
              ? skillPool
              : action === 'jetpack' && context.jetpackVariant
                ? flyLines[context.jetpackVariant]
                : cue === 'action' ||
                    action === 'jetpack' ||
                    action === 'dragged' ||
                    action === 'dizzy' ||
                    action === 'skill'
                  ? formActionPool
                  : [...formActionPool, ...route, ...time, ...theme];
  const choices = pool.filter((line) => line !== lastSpeech);
  return choices[Math.floor(rng() * choices.length)] ?? choices[0];
}

export function speak(
  state: PetState,
  context: PetSpeechContext,
  nowMs: number,
  rng: Random = Math.random,
  cue?: SpeechCue
): PetState {
  // Keep the surprise until a failed launch has actually hit the floor.
  const jetpackVariant =
    state.jetpackVariant === 'misfire' && actionProgress(state, nowMs) < MISFIRE_LANDING
      ? undefined
      : state.jetpackVariant;
  const speech = resolvePetSpeech(
    {
      ...context,
      action: state.action,
      form: state.form,
      skillId: state.skillId,
      transformFrom: state.transformFrom,
      transformTo: state.transformTo,
      jetpackVariant,
    },
    state.lastSpeech,
    rng,
    cue
  );
  const speechEndsAt = state.action === 'dizzy' ? state.actionEndsAt : nowMs + 3200;
  return { ...state, speech, lastSpeech: speech, speechEndsAt };
}

const MISFIRE_LANDING = 0.46;
const OVERDRIVE_LAUNCH = 0.1;
const MAX_LIFT_SPEED = 420;
const REBOUND_SECONDS = 0.18;

function cruiseMargin(space: number) {
  return Math.min(48, Math.max(PET_MARGIN, space * 0.08));
}

function cruiseX(x: number, width: number, petWidth: number) {
  const space = width - petWidth;
  const margin = cruiseMargin(space);
  return clampX(Math.max(margin, Math.min(x, space - margin)), width, petWidth);
}

export function startPetAction(
  state: PetState,
  action: PetActionId,
  viewportWidth: number,
  petWidth: number,
  nowMs: number,
  rng: Random = Math.random,
  options: {
    release?: boolean;
    variant?: PetJetpackVariant;
    viewport?: PetViewport;
    skillId?: PetSkillId;
    characterId?: string;
  } = {}
): PetState {
  if (action === 'transform' && state.action === 'transform') return state;
  // If an in-progress transformation is interrupted (e.g. drag/sleep), settle
  // its form cleanly according to whether mechanical lock-in already passed.
  let form: PetFormId = state.form ?? 1;
  let formChangedAt = state.formChangedAt ?? nowMs;
  let nextFormCheckAt = state.nextFormCheckAt ?? scheduleNextFormCheck(form, nowMs, rng);
  if (state.action === 'transform' && state.transformTo) {
    const p = actionProgress(state, nowMs);
    const from = state.transformFrom ?? form;
    if (p >= transformCommitProgress(from, state.transformTo)) {
      form = state.transformTo;
      formChangedAt = nowMs;
      nextFormCheckAt = scheduleNextFormCheck(form, nowMs, rng);
    }
  }
  const characterId = options.characterId;
  const requestedSkill = getPetSkillMeta(options.skillId);
  // Ensure an interrupted transform that already committed a new form never runs the previous form's skill.
  const validRequestedSkill =
    requestedSkill && requestedSkill.form === form ? requestedSkill : undefined;
  const resolvedSkill =
    action === 'skill'
      ? (validRequestedSkill ??
        (requestedSkill
          ? getPetSkillMeta(LUFFY_FLAGSHIP_SKILL[form])
          : pickPetSkill(characterId ?? LUFFY_CHARACTER_ID, form, state.lastSkillId, rng)))
      : undefined;
  const resolvedAction: PetActionId = action === 'skill' && !resolvedSkill ? 'wave' : action;
  const jetpackVariant =
    resolvedAction === 'jetpack'
      ? (options.variant ?? pickJetpackVariant(state.lastJetpackVariant, rng))
      : undefined;
  const x =
    jetpackVariant === 'cruise'
      ? cruiseX(state.x, viewportWidth, petWidth)
      : clampX(state.x, viewportWidth, petWidth);
  const release =
    (resolvedAction === 'idle' && (options.release || state.action === 'dragged')) ||
    (state.y > 0 &&
      (resolvedAction === 'idle' ||
        resolvedAction === 'wave' ||
        resolvedAction === 'walk' ||
        resolvedAction === 'skill' ||
        resolvedAction === 'transform'));
  const y = resolvedAction === 'dragged' || release ? state.y : 0;
  let targetX = x;
  let duration = Infinity;
  let peakHeight = 0;
  let cruisePeakRatio: number | undefined;
  let vx = 0;
  let transformFrom: PetFormId | undefined;
  let transformTo: PetFormId | undefined;
  let direction = state.direction;
  if (resolvedAction === 'walk') {
    const left = x - PET_MARGIN;
    const right = clampX(viewportWidth, viewportWidth, petWidth) - x;
    const min = Math.min(90, Math.max(left, right));
    const sign = left < min ? 1 : right < min ? -1 : rng() < 0.5 ? -1 : 1;
    const available = sign < 0 ? left : right;
    let distance = min + rng() * (available - min);
    const isLuffy = characterId === LUFFY_CHARACTER_ID;
    const strolling = isLuffy && form === 1;
    const baseSpeed = !isLuffy ? 65 + 30 * rng() : strolling ? 56 + 3.8 * rng() : 120 + 28 * rng();
    const speedScale = isLuffy
      ? form === 3
        ? 1.44
        : form === 2
          ? 1.24
          : (options.viewport?.petHeight || DESKTOP_PET_SIZE.petHeight) / DESKTOP_PET_SIZE.petHeight
      : form === 3
        ? 1.32
        : form === 2
          ? 1.18
          : 1;
    if (strolling) {
      // Choose the destination before timing the walk. Braking then
      // finishes on two feet without snapping the final pose or position.
      const step = LUFFY_WALK_STEP_PX * speedScale;
      if (available >= step) {
        distance = step * Math.min(Math.floor(available / step), Math.round(distance / step));
      }
    }
    targetX = x + sign * distance;
    duration = Math.max(250, (distance * 1000) / (baseSpeed * speedScale));
    // The ramps cover half the distance of cruising for the same time.
    // Account for them so even a short stroll keeps the intended cadence.
    if (strolling) duration += (walkRampUpMs + walkRampDownMs) / 2;
  } else if (resolvedAction === 'skill' && resolvedSkill) {
    duration = resolvedSkill.durationMs;
    if (resolvedSkill.directional) {
      const centerRatio = (x + petWidth / 2) / Math.max(1, viewportWidth);
      if (centerRatio > 0.72) direction = 'left';
      else if (centerRatio < 0.28) direction = 'right';
    }
  } else if (resolvedAction === 'transform') {
    transformFrom = form;
    transformTo = nextPetForm(form);
    duration = transformDuration(transformFrom, transformTo);
  } else if (jetpackVariant === 'misfire') {
    duration = 2200 + rng() * 400;
    peakHeight = 26 + rng() * 22;
  } else if (jetpackVariant === 'cruise') {
    const space = viewportWidth - petWidth;
    const span = Math.max(0, space - 2 * cruiseMargin(space));
    const minDistance = span >= 320 / 0.78 ? 320 : 0;
    const distance = Math.max(minDistance, span * (0.5 + rng() * 0.28));
    targetX = cruiseX(x + (x > space / 2 ? -distance : distance), viewportWidth, petWidth);
    cruisePeakRatio = 0.42 + rng() * 0.2;
    duration = 4800 + rng() * 1400;
  } else if (jetpackVariant === 'overdrive') {
    // Taller screens need more time for the ceiling and floor rebounds.
    const view = options.viewport;
    const top = view ? view.height - view.petHeight - 80 : 0;
    const seconds = Math.min(4.8, Math.max(3.8 + rng(), (2.25 * top) / MAX_LIFT_SPEED));
    duration = (seconds * 1000) / (1 - OVERDRIVE_LAUNCH);
    const right = clampX(viewportWidth, viewportWidth, petWidth);
    const span = right - PET_MARGIN;
    const near = x > (PET_MARGIN + right) / 2 ? right : PET_MARGIN;
    const far = near === right ? PET_MARGIN : right;
    const closeToWall = Math.abs(x - near) < Math.min(96, span / 4);
    targetX = closeToWall && Math.abs(far - x) < 440 * seconds ? far : near;
    const reachWall = (1.04 * Math.abs(targetX - x)) / seconds;
    const speed = Math.min(460, (2.55 * span) / seconds, Math.max(340 + rng() * 120, reachWall));
    vx = Math.sign(targetX - x) * speed;
  } else if (resolvedAction === 'dizzy') {
    duration = 2800 + rng() * 800;
  } else if (resolvedAction === 'wave') {
    duration = 2200 + rng() * 800;
  } else if (resolvedAction === 'idle') {
    duration = 2600 + rng() * 2600;
  }
  if (targetX !== x) direction = targetX < x ? 'left' : 'right';
  return {
    ...state,
    x,
    y,
    form,
    formChangedAt,
    nextFormCheckAt,
    transformFrom,
    transformTo,
    transformSpoke: resolvedAction === 'transform' ? false : undefined,
    action: resolvedAction,
    previousAction: state.action,
    skillId: resolvedAction === 'skill' ? resolvedSkill?.id : undefined,
    lastSkillId: resolvedSkill?.id ?? state.lastSkillId,
    startX: x,
    targetX,
    peakHeight,
    cruisePeakRatio,
    bounceX: undefined,
    bounceY: undefined,
    angularVelocity: 0,
    openingSkip: false,
    jetpackVariant,
    lastJetpackVariant: jetpackVariant ?? state.lastJetpackVariant,
    vx,
    vy: 0,
    flameIntensity: 'none',
    bounces: resolvedAction === 'dizzy' ? state.bounces : 0,
    direction,
    actionStartedAt: nowMs,
    actionEndsAt: nowMs + duration,
    isDragging: resolvedAction === 'dragged',
    falling: release && y > 0,
    fallSpeed: 0,
    thrusterActive: false,
    ...((resolvedAction === 'sleep' ||
      resolvedAction === 'dizzy' ||
      resolvedAction === 'transform') && {
      speech: null,
      speechEndsAt: 0,
    }),
  };
}

export function actionProgress(state: PetState, nowMs: number) {
  return Math.min(
    1,
    Math.max(0, (nowMs - state.actionStartedAt) / (state.actionEndsAt - state.actionStartedAt))
  );
}

function smooth(t: number) {
  return t * t * (3 - 2 * t);
}

const walkRampUpMs = 220;
const walkRampDownMs = 260;

// Integrate the velocity trapezoid and normalize its area to one complete walk.
function walkProgress(p: number, durationMs: number) {
  const rampUp = Math.min(0.18, walkRampUpMs / durationMs);
  const rampDown = Math.min(0.2, walkRampDownMs / durationMs);
  const area = 1 - (rampUp + rampDown) / 2;
  if (p < rampUp) return (p * p) / (2 * rampUp * area);
  if (p > 1 - rampDown) return 1 - (1 - p) ** 2 / (2 * rampDown * area);
  return (p - rampUp / 2) / area;
}

function settleTilt(tilt: number, dtMs: number) {
  // Overdrive tracks continuous turns. Unwind only the remaining bank.
  const bank = tilt - 360 * Math.round(tilt / 360);
  const next = bank * Math.exp(-dtMs / 100);
  return Math.abs(next) < 0.15 ? 0 : next;
}

function thrust(flameIntensity: PetFlameIntensity) {
  return { flameIntensity, thrusterActive: flameIntensity !== 'none' };
}

function stepMisfire(state: PetState, p: number, view: PetViewport): PetState {
  const rise = Math.max(0, Math.min(1, (p - 0.16) / 0.16));
  const drop = Math.max(0, Math.min(1, (p - 0.32) / (MISFIRE_LANDING - 0.32)));
  const lift = smooth(rise) * (1 - drop * drop);
  const wobble = lift > 0 ? Math.sin(40 * p) * lift : 0;
  const position = clampPetPosition(
    state.startX + 5 * wobble,
    state.peakHeight * lift,
    view.width,
    view.height,
    view.petWidth,
    view.petHeight
  );
  return {
    ...state,
    ...position,
    tilt: 9 * wobble,
    ...thrust(p >= 0.16 && p < 0.32 ? 'sputter' : 'none'),
  };
}

function stepCruise(state: PetState, p: number, view: PetViewport): PetState {
  const t = Math.max(0, (p - 0.15) / 0.85);
  const travel = smooth(t);
  const start = cruiseX(state.startX, view.width, view.petWidth);
  const span = cruiseX(state.targetX, view.width, view.petWidth) - start;
  const headroom = Math.max(0, view.height - view.petHeight - 104);
  const peak = Math.min(headroom, Math.max(120, headroom) * (state.cruisePeakRatio ?? 0.52));
  // One eased parameter drives the arc and its derivative drives the bank.
  const speed = (6 * t * (1 - t) * 1000) / (0.85 * (state.actionEndsAt - state.actionStartedAt));
  const vx = span * speed;
  const angle = Math.PI * travel;
  // Normalize the harmonic so the broad mid-flight glide still reaches the chosen peak.
  const wave = 1 + 0.11 * (1 + Math.sin(3 * angle));
  const y = p === 1 ? 0 : peak * Math.sin(angle) * wave;
  return {
    ...state,
    x: start + span * travel,
    y,
    vx,
    peakHeight: peak,
    vy:
      peak *
      Math.PI *
      speed *
      (Math.cos(angle) * wave + 0.33 * Math.sin(angle) * Math.cos(3 * angle)),
    tilt: y > 0 ? Math.sign(vx) * 20 * 4 * t * (1 - t) * Math.min(1, y / 15) : 0,
    ...thrust(p >= 0.12 && p < 1 ? 'normal' : 'none'),
  };
}

// Each axis brakes to rest at the wall, then eases back out. Keeping the axes
// independent lets a glancing hit preserve its tangential momentum.
function bounceAxis(
  position: number,
  velocity: number,
  limit: number,
  dt: number,
  bounce: PetBounce | undefined,
  minSpeed: number,
  rng: Random
) {
  if (limit <= 0) return { position: 0, velocity: 0, bounce: undefined, hit: false };
  const ramp = 0.072;
  if (!bounce) {
    const distance = velocity > 0 ? limit - position : position;
    const timeToWall = distance / Math.abs(velocity);
    if (!velocity || timeToWall > ramp / 2 + dt) {
      return { position: position + velocity * dt, velocity, bounce, hit: false };
    }
    // Braking covers half the distance of coasting over the same interval.
    const speed = Math.max(minSpeed, Math.abs(velocity) * (0.93 + 0.04 * rng()));
    bounce = {
      elapsed: -timeToWall - ramp / 2,
      incoming: velocity,
      outgoing: -Math.sign(velocity) * speed,
    };
  }
  const { incoming, outgoing } = bounce;
  const wall = incoming > 0 ? limit : 0;
  const elapsed = bounce.elapsed + dt;
  const hit = bounce.elapsed < 0 && elapsed >= 0;
  if (elapsed < 0) {
    velocity = (-incoming * elapsed) / ramp;
    position = wall + (velocity * elapsed) / 2;
  } else {
    const accelerating = Math.min(elapsed, ramp);
    velocity = (outgoing * accelerating) / ramp;
    position = wall + velocity * (elapsed - accelerating / 2);
  }
  return {
    position,
    velocity,
    hit,
    bounce: elapsed < REBOUND_SECONDS ? { ...bounce, elapsed } : undefined,
  };
}

function finishRebound(bounce: PetBounce | undefined, dt: number) {
  if (!bounce || bounce.elapsed < 0 || bounce.elapsed + dt >= REBOUND_SECONDS) return undefined;
  return { ...bounce, elapsed: bounce.elapsed + dt };
}

function stepOverdrive(
  state: PetState,
  dtMs: number,
  nowMs: number,
  view: PetViewport,
  rng: Random
): PetState {
  const { actionStartedAt, actionEndsAt } = state;
  const launch = actionStartedAt + (actionEndsAt - actionStartedAt) * OVERDRIVE_LAUNCH;
  if (nowMs < launch) return state.tilt ? { ...state, tilt: settleTilt(state.tilt, dtMs) } : state;
  const span = clampX(view.width, view.width, view.petWidth) - PET_MARGIN;
  const top = Math.max(0, view.height - view.petHeight - 80);
  const seconds = (actionEndsAt - launch) / 1000;
  let { x, y, vx, vy, tilt, bounces, bounceX, bounceY, openingSkip, angularVelocity = 0 } = state;

  // Damped steering follows the shortest turn, even across the ±180° seam.
  function steer(heading: number, dt: number) {
    const turn = ((((heading - tilt) % 360) + 540) % 360) - 180;
    angularVelocity += (110 * turn - 20 * angularVelocity) * dt;
    angularVelocity = Math.max(-340, Math.min(340, angularVelocity));
    tilt += angularVelocity * dt;
  }

  if (!state.thrusterActive && !state.falling) {
    vy = Math.min(MAX_LIFT_SPEED, (2.5 * top) / seconds);
    // If a ceiling-to-floor round trip won't fit, skip off the floor first.
    openingSkip = 2.17 * top > MAX_LIFT_SPEED * seconds;
  }
  const poweredMs = Math.min(nowMs, actionEndsAt) - Math.max(nowMs - dtMs, launch);
  for (let remaining = poweredMs; remaining > 0; remaining -= 8) {
    const dt = Math.min(remaining, 8) / 1000;
    if (openingSkip && !bounceY) vy -= 900 * dt;
    const horizontal = bounceAxis(
      x - PET_MARGIN,
      vx,
      span,
      dt,
      bounceX,
      Math.min(320, (2 * span) / seconds),
      rng
    );
    const vertical = bounceAxis(y, vy, top, dt, bounceY, Math.min(290, (2 * top) / seconds), rng);
    x = PET_MARGIN + horizontal.position;
    y = vertical.position;
    vx = horizontal.velocity;
    vy = vertical.velocity;
    bounceX = horizontal.bounce;
    bounceY = vertical.bounce;
    if (horizontal.hit) bounces++;
    if (vertical.hit) {
      openingSkip = false;
      bounces++;
    }

    steer((Math.atan2(vx, vy) * 180) / Math.PI, dt);
  }
  const falling = nowMs >= actionEndsAt;
  if (falling) {
    const dt = Math.min(dtMs, nowMs - actionEndsAt) / 1000;
    bounceX = finishRebound(bounceX, dt);
    bounceY = finishRebound(bounceY, dt);
    // Integrate exponential drag exactly and limit terminal speed on tall screens.
    const decay = Math.exp(-2.5 * dt);
    x += (vx * (1 - decay)) / 2.5;
    vx = x <= PET_MARGIN || x >= PET_MARGIN + span ? 0 : vx * decay;
    if (!state.falling) vy = 0;
    const terminal = Math.sqrt(640 ** 2 - vx ** 2);
    const nextVy = Math.max(-terminal, vy - 1300 * dt);
    y += ((vy + nextVy) * dt) / 2;
    vy = nextVy;
    for (let remaining = dt; remaining > 0; remaining -= 0.008)
      steer(0, Math.min(remaining, 0.008));
  }
  return {
    ...state,
    ...clampPetPosition(x, y, view.width, view.height, view.petWidth, view.petHeight),
    vx,
    vy,
    tilt,
    angularVelocity,
    bounceX,
    bounceY,
    openingSkip,
    bounces,
    falling,
    direction: vx === 0 ? state.direction : vx < 0 ? 'left' : 'right',
    ...thrust(falling ? 'none' : 'overdrive'),
  };
}

function stepTransform(state: PetState, p: number, view: PetViewport): PetState {
  const from = state.transformFrom ?? state.form;
  const to = state.transformTo ?? nextPetForm(from);
  const scale = view.petHeight / 78;
  const seg = (a: number, b: number) => Math.max(0, Math.min(1, (p - a) / (b - a)));
  let liftUnits = 0;
  if (from === 1 && to === 2) {
    liftUnits = 8.5 * Math.sin(Math.PI * smooth(seg(0.24, 0.9)));
  } else if (from === 2 && to === 3) {
    liftUnits = Math.max(0, 15.5 * (smooth(seg(0.16, 0.44)) - smooth(seg(0.78, 0.98))));
  } else {
    liftUnits = 9 * smooth(seg(0.02, 0.22)) * (1 - smooth(seg(0.72, 0.98)));
  }
  const y =
    p >= 0.98 ? 0 : Math.min(Math.max(0, view.height - view.petHeight - 80), liftUnits * scale);
  return {
    ...state,
    y,
    falling: false,
    ...thrust('none'),
  };
}

function stepSkill(state: PetState, p: number, view: PetViewport): PetState {
  const skill = getPetSkillMeta(state.skillId);
  if (!skill || skill.lift === 'none') return { ...state, y: 0, falling: false, ...thrust('none') };
  const scale = view.petHeight / 78;
  const seg = (a: number, b: number) => Math.max(0, Math.min(1, (p - a) / (b - a)));
  let liftUnits = 0;
  if (skill.lift === 'hop') {
    liftUnits = 14 * Math.sin(Math.PI * smooth(seg(0.32, 0.68)));
  } else if (skill.lift === 'float') {
    const rise = smooth(seg(0.14, 0.34));
    const drop = smooth(seg(0.76, 0.96));
    const bob = 4 * Math.sin(p * Math.PI * 6);
    liftUnits = Math.max(0, (26 + bob) * Math.max(0, rise - drop));
  } else if (skill.lift === 'lightning-leap') {
    // Leap up right as thunderclouds gather (0.16..0.44), stay aloft holding & hurling bolt (0.44..0.82), land smoothly (0.82..0.96)
    const rise = smooth(seg(0.14, 0.34));
    const drop = smooth(seg(0.8, 0.96));
    const hover = 4 * Math.sin(p * Math.PI * 6);
    liftUnits = Math.max(0, (46 + hover) * Math.max(0, rise - drop));
  } else if (skill.lift === 'trampoline') {
    const b1 = Math.sin(Math.PI * seg(0.16, 0.5)) * 46;
    const b2 = Math.sin(Math.PI * seg(0.56, 0.94)) * 58;
    liftUnits = Math.max(0, b1, b2);
  }
  const ceiling = Math.max(0, view.height - view.petHeight - 80);
  // Snap tiny floating-point sin(pi) residue to exact 0 so grounded skills allow right-click immediately.
  const y = p >= 0.98 || liftUnits < 0.05 ? 0 : Math.min(ceiling, liftUnits * scale);
  return {
    ...state,
    y,
    falling: false,
    ...thrust('none'),
  };
}

export function stepPetState(
  state: PetState,
  dtMs: number,
  nowMs: number,
  viewport: PetViewport,
  speechContext: PetSpeechContext,
  muted: boolean,
  rng: Random = Math.random
): PetState {
  const { width, petWidth } = viewport;
  if (state.speech && (muted || nowMs >= state.speechEndsAt)) {
    state = { ...state, speech: null, speechEndsAt: 0 };
  }
  if (state.action === 'sleep') return state;
  if (state.tilt && state.action !== 'jetpack') {
    state = { ...state, tilt: settleTilt(state.tilt, dtMs) };
  }
  if (state.isDragging) return state;
  if (state.action === 'dragged') {
    state = startPetAction(state, 'idle', width, petWidth, nowMs, rng, {
      release: true,
      characterId: speechContext.characterId,
    });
  }

  if (
    state.y > 0 &&
    state.action !== 'jetpack' &&
    ((state.action !== 'transform' && state.action !== 'skill') || state.falling)
  ) {
    // Short substeps keep a dropped frame from skipping the braking zone.
    let { y, fallSpeed } = state;
    for (let remaining = dtMs; remaining > 0 && y > 0; remaining -= 16) {
      const dt = Math.min(16, remaining) / 1000;
      fallSpeed += 1050 * dt;
      if (y <= 44) fallSpeed = Math.min(fallSpeed, 28 + 6 * y);
      y = Math.max(0, y - fallSpeed * dt);
    }
    // An interrupted flight lands before the walk, skill or transform clock starts.
    const delay =
      state.action === 'walk' || state.action === 'transform' || state.action === 'skill'
        ? dtMs
        : 0;
    return {
      ...state,
      y,
      falling: y > 0,
      fallSpeed: y ? fallSpeed : 0,
      actionStartedAt: state.actionStartedAt + delay,
      actionEndsAt: state.actionEndsAt + delay,
      ...thrust(y > 0 && y <= 44 ? 'normal' : 'none'),
    };
  }

  const p = actionProgress(state, nowMs);
  if (state.action === 'walk') {
    const travel = walkProgress(p, state.actionEndsAt - state.actionStartedAt);
    const x = p === 1 ? state.targetX : state.startX + (state.targetX - state.startX) * travel;
    state = { ...state, x: clampX(x, width, petWidth) };
  } else if (state.action === 'skill') {
    state = stepSkill(state, p, viewport);
  } else if (state.action === 'transform') {
    state = stepTransform(state, p, viewport);
    if (p >= 0.6 && !state.transformSpoke) {
      state = { ...state, transformSpoke: true };
      if (!muted) state = speak(state, speechContext, nowMs, rng, 'transform');
    }
    if (nowMs < state.actionEndsAt) return state;
    const nextForm = state.transformTo ?? nextPetForm(state.form);
    const committed: PetState = {
      ...state,
      y: 0,
      form: nextForm,
      formChangedAt: nowMs,
      nextFormCheckAt: scheduleNextFormCheck(nextForm, nowMs, rng),
      transformFrom: undefined,
      transformTo: undefined,
      transformSpoke: undefined,
    };
    return startPetAction(committed, 'idle', width, petWidth, nowMs, rng, {
      viewport,
      characterId: speechContext.characterId,
    });
  } else if (state.jetpackVariant === 'misfire') {
    if (p < 0.16 && state.tilt) return { ...state, tilt: settleTilt(state.tilt, dtMs) };
    const touchdown =
      state.actionStartedAt + MISFIRE_LANDING * (state.actionEndsAt - state.actionStartedAt);
    const landed = nowMs >= touchdown && (nowMs - dtMs < touchdown || state.y > 0);
    state = stepMisfire(state, p, viewport);
    if (landed && !muted) state = speak(state, speechContext, nowMs, rng);
  } else if (state.jetpackVariant === 'cruise') {
    const tilt = state.tilt;
    state = stepCruise(state, p, viewport);
    if (p < 0.15 && tilt) state = { ...state, tilt: settleTilt(tilt, dtMs) };
  } else if (state.jetpackVariant === 'overdrive') {
    const flight = stepOverdrive(state, dtMs, nowMs, viewport, rng);
    if (!flight.falling || flight.y > 0) return flight;
    const dizzy = startPetAction(flight, 'dizzy', width, petWidth, nowMs, rng, {
      characterId: speechContext.characterId,
    });
    return muted ? dizzy : speak(dizzy, speechContext, nowMs, rng);
  }
  if (nowMs < state.actionEndsAt) return state;
  if (shouldTriggerAutoTransform(state, nowMs, rng)) {
    return startPetAction(state, 'transform', width, petWidth, nowMs, rng, {
      viewport,
      characterId: speechContext.characterId,
    });
  }
  const action =
    state.action === 'dizzy'
      ? 'idle'
      : pickNextAutonomousAction(state.action, rng, speechContext.characterId);
  const next = startPetAction(state, action, width, petWidth, nowMs, rng, {
    viewport,
    characterId: speechContext.characterId,
  });
  const speakChance = action === 'skill' ? 0.55 : 0.25;
  return !muted && !next.speech && action !== 'idle' && rng() < speakChance
    ? speak(next, speechContext, nowMs, rng)
    : next;
}
