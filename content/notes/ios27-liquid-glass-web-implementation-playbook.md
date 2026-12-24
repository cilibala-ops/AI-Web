---
title: 在 Web 端复刻 iOS 27 液态玻璃（Liquid Glass）：光学折射架构与实战踩坑复盘
date: 2026-12-24
category: 前端与图形
tags:
  - Liquid Glass
  - CSS
  - SVG滤镜
  - 交互设计
  - 踩坑复盘
summary: 完整复盘如何在 Web 端复刻 Apple iOS 27 液态玻璃（Liquid Glass）：从最初的“高饱和科幻水晶”迭代到真正对齐 Apple 光学规范的中性物理材质、悬浮/内容分层、按真实几何自适应的无折返平滑单通道 SDF 折射、暗边定向高光、指针动态光泽与双端 Portal 架构，并详录 12 个真实生产踩坑点。
related:
  - webgl-wormhole-changelog-timeline
  - webgl-threejs-creative-performance
featured: true
---

## 为什么传统毛玻璃不像 iOS 27 液态玻璃？（以及我们走过的弯路）

大多数 Web 项目里的“玻璃拟态（Glassmorphism）”只是 `rgba(...) + backdrop-filter: blur(18px)`，在亮背景或深空星云上容易发灰、发闷。

但在我们第一版落地 Liquid Glass 时，也曾踩过另一个方向的坑：**为了追求“水晶感”，把模糊压到极低（`1.7–4.5px`）、饱和度拉到 `205%`、给全站所有卡片套上 `46px` 级 RGB 三通道色散折射，再叠上蓝金双色全周外发光**——结果观感更像「科幻 HUD 水晶仪表盘」，反而和真正的 **Apple iOS 27 Liquid Glass** 拉开了距离。

对照 Apple WWDC25（Meet Liquid Glass）与 WWDC26（iOS 27 材质演进）的设计规范，真正决定“像不像”的 6 个核心维度如下：

| 视觉维度 | 传统毛玻璃 | 早期误区（HUD 水晶感） | 真·iOS 27 液态玻璃（当前方案） |
| --- | --- | --- | --- |
| **层级边界** | 全站统一样式 | 导航、正文、列表全套强折射 | **严格分层**：悬浮控件用完整液态玻璃，大面积正文/列表用克制的高扩散磨砂 |
| **材质色偏** | 灰闷 | 固定深蓝底 + 205% 过饱和 + 蓝金外发光 | **中性物理玻璃**（`saturate(138%) brightness(1.04)`），色彩吸收自背景环境 |
| **边缘明暗关系** | 均质 1px 细线 | 全周 360° 强白/金渐变发光边框 | **暗色内边（Dark Edge）+ 155° 定向镜面高光**，靠明暗反差立出厚度 |
| **光学折射** | 无 | 固定小图拉伸 + 大位移折返 + 强 RGB 彩边 | **按真实尺寸/圆角动态生成平滑单通道 SDF**，位移收紧至 `6px`、零折返无彩边 |
| **滤镜顺序** | 单纯 `blur` | 先 `url(#...)` 后 `blur`，把折射细节糊掉 | **先 `blur/saturate` 扩散，再 `url(#...)` 做边缘透镜弯曲** |
| **交互与环境响应** | 静态 | 固定渐变 + 普通贝塞尔滑动 | **指针跟随动态镜面光泽**、弹性滑动胶囊、双端 Portal 采样、降低透明度无障碍降级 |

---

## 一、材质分层与解耦的光学变量体系

在早期版本里，单一滑块 `--wormhole-glass-transparency` 同时强耦合了**底色透明、模糊半径、高光亮度、折射强度**四个独立属性，导致拉高透明度时背景变杂乱、边框变刺眼、大卡片显“透明塑料片”感。

重构后，我们将**透光吸收率**与**扩散度、倒角折射、高光、暗边**彻底解耦：

```css
[data-theme="wormhole"] {
  color-scheme: dark;
  --bg: #030611;

  /* 滑块只改变透光吸收率（10%~95%，step=1），扩散度与倒角保持物理稳定 */
  --glass-t: var(--wormhole-glass-transparency, 0.78);
  --glass-tint-alpha: calc(0.91 - 0.67 * var(--glass-t));
  --glass-diffusion: 14px;

  /* 大面积阅读/内容区独立采用更高扩散与更稳重的底色保护 */
  --glass-content-fill: rgb(15 17 23 / calc(0.96 - 0.47 * var(--glass-t)));
  --glass-content-blur: 22px;

  /* iOS 27 标志性的定向高光与暗色内边 */
  --glass-specular: 0.56;
  --glass-edge-darkness: 0.24;
  --glass-filter: blur(var(--glass-diffusion)) saturate(138%) brightness(1.04) contrast(1.02);

  /* 中性深空灰玻璃底色，消除重蓝染色 */
  --bg-header: rgb(23 25 31 / var(--glass-tint-alpha));
  --surface: rgb(26 28 35 / var(--glass-tint-alpha));
  --surface-2: rgb(255 255 255 / 0.075);
  --line: rgb(255 255 255 / 0.15);

  /* 系统“降低透明度”无障碍偏好自动降级 */
  @media (prefers-reduced-transparency: reduce) {
    --glass-tint-alpha: 0.97;
    --glass-content-fill: #111319;
    --glass-diffusion: 0px;
    --glass-content-blur: 0px;
    --glass-specular: 0.34;
  }
}
```

**分层落点**：
- **悬浮控制层（完整 Liquid Glass）**：顶栏胶囊（`.site-navbar`）、主题切换弹层、移动菜单、订阅对话框、工作台顶栏与侧栏、英雄区按钮、导航/分段滑动胶囊、星轨节点。
- **内容阅读层（克制磨砂，不挂折射滤镜）**：首页三大内容板块、长文正文与基金列表主容器、工作台主编辑区、站点全局页脚（`.site-footer`）。

---

## 二、按真实几何自适应的无折返 SDF 光学折射

这是让边缘折射“真而不假”的关键改造，包含 4 个核心工程决策：

### 1. 平滑单通道凸面位移场（彻底消除采样折返与 RGB 彩边）

在 `<canvas>` 中为圆角矩形计算精确的圆角盒距离场与外法线，使用 **Smoothstep**（`1 - t²(3 - 2t)`）将边缘折射在 `BEVEL = 16px` 内平滑过渡到中心零位移，并将最大单向位移严格控制在 `MAX_SHIFT = 6px`。

数学上，Smoothstep 的峰值斜率为 `1.5 × MAX_SHIFT / BEVEL = 1.5 × 6 / 16 = 0.5625 < 1`，从而**严格保证采样坐标单调递增、永不发生局部反向采样（折返双边）**；同时去掉夸张的 RGB 三通道分离，改用单次 `feDisplacementMap`，消除星点与文字边缘的棱镜彩边，合成开销直接降至原来的 1/3。

```ts
const MAX_SHIFT = 6;
const BEVEL = 16;

function buildLiquidDisplacementMap(w: number, h: number, radius: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(w, h);
  const { data } = img;
  const bx = w / 2 - radius;
  const by = h / 2 - radius;

  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - h / 2;
    const qy = Math.max(Math.abs(py) - by, 0);
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2;
      const qx = Math.max(Math.abs(px) - bx, 0);
      const idx = (y * w + x) * 4;
      data[idx] = data[idx + 1] = 128;
      data[idx + 3] = 255;
      if (!qx && !qy) continue;

      const length = Math.hypot(qx, qy);
      const depth = radius - length;
      if (depth >= BEVEL) continue;

      // Smoothstep 平滑收束到中心零位移，峰值斜率 1.5 * 6 / 16 < 1，杜绝折返
      const t = Math.max(0, depth) / BEVEL;
      const slope = 1 - t * t * (3 - 2 * t);
      const offset = (127 * slope) / length;
      data[idx] = 128 - Math.sign(px) * qx * offset;
      data[idx + 1] = 128 - Math.sign(py) * qy * offset;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}
```

### 2. `ResizeObserver` + `MutationObserver` 按真实尺寸动态生成与缓存

不再用 3 张固定比例的写死贴图去硬拉所有容器。组件只监听悬浮控件，读取真实 `getBoundingClientRect()`（宽按 `8px`、高按 `2px` 量化防抖）和 `getComputedStyle(el).borderTopLeftRadius`，相同 `w×h:radius` 直接命中缓存；且仅在桌面 Chromium 且未开启 `prefers-reduced-transparency: reduce` 时挂载，Safari / Firefox / iOS 零 Canvas 开销：

```tsx
const SURFACES = [
  { id: 'nav', selector: '.site-navbar' },
  { id: 'popover', selector: '.theme-switcher-popover' },
  { id: 'dialog', selector: 'dialog[aria-labelledby="subscription-title"]' },
];
const SURFACE_SELECTOR = SURFACES.map(({ selector }) => selector).join(', ');

function detectChromiumOpticalBackdrop() {
  const ua = navigator.userAgent;
  return /(?:Chrome|Chromium|Edg)\//i.test(ua)
    && !/Firefox|FxiOS|iPhone|iPad|iPod|CriOS|EdgiOS/i.test(ua)
    && typeof ResizeObserver !== 'undefined'
    && CSS.supports('backdrop-filter', 'blur(1px) url(#glass)');
}

function opticalInlineCSS(id: string, selector: string) {
  return `[data-theme="wormhole"] :is(${selector}) {
    backdrop-filter: var(--glass-filter) url(#wormhole-lg-${id});
  }`;
}

export function LiquidGlassFilters() {
  const [enabled, setEnabled] = useState(false);
  const [maps, setMaps] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!detectChromiumOpticalBackdrop()) return;
    const reduced = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const sync = () => setEnabled(!reduced.matches);
    sync();
    reduced.addEventListener('change', sync);
    return () => reduced.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const sizes = new Map<string, string>();
    const observed = new Set<Element>();
    const pending = new Map<Element, number>();

    const measure = (el: Element, id: string) => {
      const { width, height } = el.getBoundingClientRect();
      const w = Math.round(width / 8) * 8;
      const h = Math.round(height / 2) * 2;
      const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius), w / 2, h / 2);
      if (!Number.isFinite(r) || r < BEVEL) return;
      const key = `${w}x${h}:${r}`;
      if (sizes.get(id) === key) return;
      const map = buildLiquidDisplacementMap(w, h, r);
      if (!map) return;
      sizes.set(id, key);
      setMaps((prev) => ({ ...prev, [id]: map }));
    };

    const resize = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const surface = SURFACES.find(({ selector }) => target.matches(selector));
        if (!surface || !target.isConnected) continue;
        window.clearTimeout(pending.get(target));
        if (sizes.has(surface.id)) {
          pending.set(target, window.setTimeout(() => measure(target, surface.id), 90));
        } else {
          measure(target, surface.id);
        }
      }
    });

    const observe = (el: Element) => {
      if (!el.isConnected || observed.has(el)) return;
      observed.add(el);
      resize.observe(el, { box: 'border-box' });
    };

    document.querySelectorAll(SURFACE_SELECTOR).forEach(observe);
    const mounts = new MutationObserver((records) => {
      for (const el of observed) {
        if (!el.isConnected) {
          window.clearTimeout(pending.get(el));
          pending.delete(el);
          resize.unobserve(el);
          observed.delete(el);
        }
      }
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.matches(SURFACE_SELECTOR)) observe(node);
          node.querySelectorAll(SURFACE_SELECTOR).forEach(observe);
        }
      }
    });
    mounts.observe(document.body, { childList: true, subtree: true });
    return () => {
      mounts.disconnect();
      resize.disconnect();
      pending.forEach((t) => window.clearTimeout(t));
    };
  }, [enabled]);

  const ready = SURFACES.filter(({ id }) => maps[id]);
  if (!enabled || !ready.length) return null;
  return (
    <>
      <style>{ready.map(({ id, selector }) => opticalInlineCSS(id, selector)).join('\n')}</style>
      <svg width="0" height="0" style={{ position: 'fixed', pointerEvents: 'none' }} aria-hidden="true">
        <defs>
          {ready.map(({ id }) => (
            <filter key={id} id={`wormhole-lg-${id}`} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feImage href={maps[id]} result="dispMap" preserveAspectRatio="none" />
              {/* SVG 按 scale * (channel - 0.5) 计算偏移，scale=12 对应最大 6px 位移 */}
              <feDisplacementMap in="SourceGraphic" in2="dispMap" scale={2 * MAX_SHIFT} xChannelSelector="R" yChannelSelector="G" />
            </filter>
          ))}
        </defs>
      </svg>
    </>
  );
}
```

### 3. 正确的滤镜声明顺序

CSS `backdrop-filter` 按声明顺序依次执行。务必把 `--glass-filter`（扩散 + 柔和提亮增饱和）写在前面，最后再执行 `url(#wormhole-lg-*)` 边缘折射，确保边缘透镜弯曲不被后续模糊抹平。

---

## 三、iOS 27 暗色内边、定向镜面高光与指针动态光泽

真正让液态玻璃显得“厚实、有体积”的秘诀，不是四面八方都亮，而是**暗边托底 + 局部定向高光**：

```css
/* 1) 大面积阅读/内容层：高扩散磨砂、克制细边、不挂透镜折射 */
.liquid-glass-content {
  position: relative;
  border-radius: 26px;
  background: var(--glass-content-fill);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.055);
  -webkit-backdrop-filter: blur(var(--glass-content-blur));
  backdrop-filter: blur(var(--glass-content-blur));
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.22);
}

/* 2) 悬浮控件层：中性底色 + 暗色内边 + 底部微反光 + 定向高光描边 */
.liquid-glass-chrome {
  border: 1px solid rgb(255 255 255 / 0.15);
  border-radius: 24px;
  background:
    linear-gradient(155deg, rgb(255 255 255 / 0.09), transparent 55%),
    linear-gradient(to top, rgb(255 255 255 / 0.055), transparent 12px),
    var(--bg-header);
  box-shadow:
    inset 0 0 0 1px rgb(0 0 0 / var(--glass-edge-darkness)),
    inset 0 -2px 3px rgb(255 255 255 / 0.07),
    0 10px 28px -9px rgb(0 0 0 / 0.46);
  -webkit-backdrop-filter: var(--glass-filter);
  backdrop-filter: var(--glass-filter);
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.28);
}

/* 弹层/菜单可能覆盖在亮字或画面上方，适当保底吸收率确保可读性 */
.liquid-glass-popover {
  background-color: rgb(22 24 30 / max(0.63, var(--glass-tint-alpha)));
}

.liquid-glass-chrome::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 1px;
  pointer-events: none;
  background:
    linear-gradient(155deg, rgb(255 255 255 / var(--glass-specular)), transparent 42%),
    linear-gradient(340deg, rgb(255 255 255 / 0.2), transparent 28%);
  -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  mask-composite: exclude;
}
```

### 指针跟随动态镜面光泽（Pointer Specular Sheen）

在桌面端导航栏上，用 `requestAnimationFrame` 节流写入 `--lg-mx` / `--lg-my` / `--lg-sheen`（触摸设备与 `prefers-reduced-motion: reduce` 自动跳过），配合 `::after` 椭圆径向高光让光泽随指针划过胶囊表面自然流动：

```tsx
const sheenFrame = useRef(0);

function moveSheen({ currentTarget, clientX, clientY, pointerType }: React.PointerEvent<HTMLElement>) {
  if (pointerType === 'touch') return;
  cancelAnimationFrame(sheenFrame.current);
  sheenFrame.current = requestAnimationFrame(() => {
    const { left, top } = currentTarget.getBoundingClientRect();
    currentTarget.style.setProperty('--lg-mx', `${clientX - left}px`);
    currentTarget.style.setProperty('--lg-my', `${clientY - top}px`);
    currentTarget.style.setProperty('--lg-sheen', '1');
  });
}

function clearSheen(el: HTMLElement | null) {
  cancelAnimationFrame(sheenFrame.current);
  el?.style.removeProperty('--lg-sheen');
}
```

```css
@media (prefers-reduced-motion: no-preference) {
  .site-navbar::after {
    content: "";
    position: absolute;
    inset: 0;
    pointer-events: none;
    border-radius: inherit;
    background: radial-gradient(
      ellipse 180px 80px at var(--lg-mx) var(--lg-my),
      rgb(255 255 255 / 0.115),
      transparent
    );
    opacity: var(--lg-sheen, 0);
    transition: opacity 180ms ease;
  }
}
```

---

## 四、弹性滑动胶囊、双端 Portal 与首屏零闪烁

1. **导航栏与分段控制器滑动胶囊**
   - 在 `<nav>` 和分段控制器内挂载绝对定位指示器 `<span class="wormhole-nav-pill" data-ready="true" />`，通过 `useLayoutEffect` + `ResizeObserver` 同步选中项的 `offsetLeft` / `offsetWidth` 到 `transform: translate3d(left, -50%, 0)`：

```css
.wormhole-nav-pill, .wormhole-segmented-pill {
  position: absolute;
  left: 0;
  border-radius: 9999px;
  pointer-events: none;
  opacity: 0;
  background-color: rgb(255 255 255 / 0.13);
  box-shadow:
    inset 0 0 0 1px rgb(0 0 0 / var(--glass-edge-darkness)),
    inset 0 -1px 2px rgb(255 255 255 / 0.13),
    0 3px 8px rgb(0 0 0 / 0.18);
  transition:
    transform 300ms cubic-bezier(0.22, 1.22, 0.36, 1),
    width 260ms cubic-bezier(0.2, 1.18, 0.35, 1),
    opacity 120ms ease;
}
.wormhole-nav-pill { top: 50%; height: 38px; }
:is(.wormhole-nav-pill, .wormhole-segmented-pill)[data-ready="true"] { opacity: 1; }
```

2. **桌面弹层 + 移动端下拉菜单全量 Portal（破除 Backdrop Root + 焦点回流）**
   - 桌面主题切换器与移动端导航菜单均通过 `createPortal(..., document.body)` 挂载到 `document.body`，脱离 `.site-navbar` 的 Backdrop Root 限制，并在关闭时把焦点归还给触发按钮：

```tsx
useLayoutEffect(() => {
  const menu = menuRef.current;
  const header = headerRef.current;
  if (!open || !menu || !header) return;

  const position = () => {
    const { left, bottom, width } = header.getBoundingClientRect();
    menu.style.left = `${left}px`;
    menu.style.top = `${bottom + 10}px`;
    menu.style.width = `${width}px`;
    menu.style.maxHeight = `calc(100dvh - ${bottom + 22}px)`;
  };
  const close = () => setOpen(false);
  const dismiss = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };
  const onOutside = (e: Event) => {
    const target = e.target as Node;
    if (!menu.contains(target) && !triggerRef.current?.contains(target)) close();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
  };

  position();
  menu.querySelector('a')?.focus({ preventScroll: true });
  window.addEventListener('scroll', position, { passive: true });
  window.addEventListener('resize', close);
  document.addEventListener('pointerdown', onOutside);
  document.addEventListener('keydown', onKeyDown);
  return () => {
    window.removeEventListener('scroll', position);
    window.removeEventListener('resize', close);
    document.removeEventListener('pointerdown', onOutside);
    document.removeEventListener('keydown', onKeyDown);
  };
}, [open]);
```
3. **首屏零闪烁（Zero-FOUC）**
   - 在 `index.html` 的 `<head>` 内联脚本中，于 React 挂载前同步读取 `localStorage` 中的 `glassTransparency` 并写入 `--wormhole-glass-transparency`，刷新页面不闪不跳。

---

## 五、实战踩坑实录（12 个真实生产大坑）

### 坑 1：开发模式折射完美，一上生产构建就彻底消失
- **根因**：`vite build` 将 CSS 抽离成 `/assets/index-*.css`，外部样式表里的相对锚点 `url(#wormhole-lg-nav)` 会被解析为指向 CSS 文件自身，找不到 HTML 文档中的 `<svg><filter>`。
- **解法**：所有含 `url(#...)` 的 `backdrop-filter` 规则均由 React 组件以文档内联 `<style>` 标签注入。

### 坑 2：`@supports (not (font: -apple-system-body))` 在 macOS Chrome 上误判
- **根因**：macOS 版 Chrome 同样支持 `-apple-system-body`，导致反向守卫误伤桌面 Chrome。
- **解法**：改用 JS 精准检测桌面 Chromium + `ResizeObserver` + `CSS.supports('backdrop-filter', 'blur(1px) url(#glass)')`，同时排除 `iPhone|iPad|CriOS|EdgiOS|Firefox`。

### 坑 3：嵌套在导航栏里的弹层与移动菜单无法模糊下方页面
- **根因**：带 `backdrop-filter` 的父级导航栏会创建 **Backdrop Root**，阻断内部子元素对底层页面的背景采样。
- **解法**：桌面主题弹层与移动端导航菜单全部通过 `createPortal(..., document.body)` 脱离导航栏层级。

### 坑 4：固定小贴图 + `preserveAspectRatio="none"` 导致圆角和倒角严重变形
- **根因**：早期用 `440×300`（圆角 `12px`）的固定贴图硬拉到 `1240×2000`（圆角 `26px`）的大卡片，圆角被拉成畸形椭圆、上下倒角比左右粗几倍。
- **解法**：改用 `ResizeObserver` 读取目标控件真实宽高与 `border-radius` 动态生成并缓存贴图，且只作用于悬浮控件，不再给超长内容容器挂位移滤镜。

### 坑 5：位移幂函数斜率超限（`2.1A > B`）引发边缘采样折返与 RGB 彩边
- **根因**：早期 `pow(1 - t, 2.1)` 配合 `scale = 40~46` 产生超过 `20px` 的单向位移，局部采样导数变负出现双边拉丝；三通道 5–6px 色散在星点和文字边缘产生明显彩边。
- **解法**：换用 Smoothstep 单通道位移场并将最大位移压在 `6px`（斜率 `< 1`），边缘折射既真实又干净，性能还提升 3 倍。

### 坑 6：`url(#...)` 写在 `blur(...)` 前面，把折射边缘又糊掉了
- **根因**：`backdrop-filter` 按声明顺序执行，先折射再模糊会把边缘透镜细节抹平。
- **解法**：改为 `backdrop-filter: var(--glass-filter) url(#wormhole-lg-*)`，先完成柔和扩散，再施加清晰边缘弯曲。

### 坑 7：过度蓝金染色 + 全站无差别玻璃化，显“科幻 HUD 塑料感”
- **根因**：`saturate(205%)`、固定蓝底、蓝金双色内/外发光与大面积双层 `text-shadow` 叠加，让玻璃失去中性通透感；长文正文和导航用同级强玻璃导致层级失焦。
- **解法**：建立「悬浮控件层 vs 阅读内容层」双轨材质，回调饱和度至 `138%`，引入 iOS 27 暗色内边与定向高光，正文区回归高扩散克制磨砂。

### 坑 8：透明度滑块强耦合 4 个光学属性 + 步长与默认值冲突
- **根因**：单变量联动压低模糊、放大高光和折射，拉高透明度时画面失控；且滑块 `min=10, step=5` 与默认值 `78` 冲突，原生控件会自动吸附到 `80`。
- **解法**：滑块只控制透光吸收率并改为 `step={1}`，扩散度、暗边与折射由材质层级独立管理。

### 坑 9：首页滚入卡片在入场动画期间缺失玻璃效果
- **根因**：外层 `<Reveal>` 同时动画化 `opacity`、`transform` 与 `filter`，过渡期间形成临时 Backdrop Root 阻断背景采样。
- **解法**：虫洞主题下对首屏内容容器移除外层过渡隔离，首帧即刻呈现完整玻璃质感。

### 坑 10：大卡片顶部叠加双层白光渐变产生“乳白雾膜”
- **根因**：径向白光 + 线性白光在大面积区域叠加出近 `28%` 泛白。
- **解法**：移除大面积白雾渐变，只在悬浮控件顶部保留极克制的定向斜角高光。

### 坑 11：后台宽泛后代选择器误伤编辑器内部表单行
- **根因**：用 `.wormhole-admin .min-w-0.flex-1 > div` 命中了笔记编辑器内层的同名布局 `div`。
- **解法**：给最外层主工作区标注专属语义类 `.wormhole-admin-stage`，精确隔离作用域。

### 坑 12：裸标签选择器 `footer` 泄漏进改动日志详情卡底栏
- **根因**：在 `[data-theme="wormhole"]` 下写了裸标签选择器 `footer { background: var(--glass-content-fill); ... }`，意外命中了改动日志详情卡片底部的 `<footer>`（「上一节点 / 前往下一节点」栏），在圆角玻璃卡底部冒出一块突兀的深色矩形底块。
- **解法**：给全局站点页脚添加专属类名 `.site-footer`，并排查全量样式表确保主题内不存在裸标签选择器泄漏。
