---
title: 在 Web 端完美复刻 iOS 27 液态玻璃（Liquid Glass）：光学折射架构与实战踩坑复盘
date: 2026-12-24
category: 前端与图形
tags:
  - Liquid Glass
  - CSS
  - SVG滤镜
  - 交互设计
  - 踩坑复盘
summary: 完整复盘如何在 Web 端突破传统毛玻璃局限，通过程序化 SDF 凸面位移贴图、SVG RGB 棱镜色散滤镜、360° 菲涅尔高光边框、Portal 破除 Backdrop Root 与弹性滑动液态胶囊，打造可被其他工程师与 AI 1:1 复刻的 iOS 27 液态玻璃体系，并详录 8 个生产环境真实踩坑点。
related:
  - webgl-wormhole-changelog-timeline
  - webgl-threejs-creative-performance
featured: true
---

## 为什么传统毛玻璃不像苹果 iOS 27 液态玻璃？

大多数 Web 项目里的“玻璃拟态（Glassmorphism）”本质上是 `rgba(...) + backdrop-filter: blur(18px)`。这种做法在亮背景或深空星云背景上容易显得**发灰、发闷、像一层厚塑料膜**，与苹果 iOS 26/27 的 **Liquid Glass（液态玻璃）** 相差甚远。

两者的核心光学差异可以归纳为以下 6 点：

| 视觉维度 | 传统毛玻璃（Glassmorphism） | 真·iOS 27 液态玻璃（Liquid Glass） |
| --- | --- | --- |
| **中心透光率** | 高模糊（`16–24px`）+ 重暗底，背景被抹平 | 高透明态下**极低模糊（`1.7–4.5px`）+ 高饱和提亮**，呈水晶通透感 |
| **边缘光学折射** | 无，背景直线穿过卡片 | **凸面透镜位移（`feDisplacementMap`）**，背景光环在玻璃边缘和圆角处发生物理弯曲 |
| **边缘色散** | 无 | **RGB 三通道微差折射率**，亮部掠过边缘时出现细腻棱镜色散 |
| **边框高光** | 均质 1px 实线边框或顶部单条横线 | **360° 菲涅尔斜角高光环**（左上冰白强高光、右下暖金反光、侧面柔和过渡） |
| **厚度与弯月感** | 扁平阴影 | 多层 `inset` 弯月内高光 + 极窄顶部反光带，中心区域零雾化 |
| **选中态交互** | 下划线或扁平实心色块 | **凸面高光液态胶囊**，切换 Tab 时带弹簧曲线平滑滑动 |

---

## 一、核心光学架构与动态透明度变量体系

为了让用户像在 iOS 设置里那样在 **「透明（水晶折射）」** 与 **「色调（高对比磨砂）」** 之间自由滑动调节，所有视觉参数都由单一归一化变量 `--wormhole-glass-transparency`（范围 `0.10`–`0.95`，越高越通透）统一推导：

```css
[data-theme="wormhole"] {
  /* 滑块写入 --wormhole-glass-transparency (0.10 ~ 0.95) */
  --glass-t: var(--wormhole-glass-transparency, 0.78);

  /* 底色透明度：78% 时约 0.18，95% 时仅 0.04（极致水晶通透） */
  --glass-fill: calc(0.84 - var(--glass-t) * 0.84);
  --glass-header-fill: calc(0.82 - var(--glass-t) * 0.78);

  /* 模糊半径联动：低透明端 14.5px 柔和磨砂，95% 高透明端降至 1.75px 清澈水晶 */
  --glass-blur: calc(16px - var(--glass-t) * 15px);

  /* 菲涅尔高光环强度：越通透高光边越晶莹 */
  --glass-rim-opacity: calc(0.45 + var(--glass-t) * 0.55);

  /* 语义表面变量同步联动，让内部筛选栏、表头、子卡片自动跟随通透 */
  --bg-header: rgb(8 18 38 / var(--glass-header-fill));
  --surface: rgb(8 20 42 / var(--glass-fill));
  --surface-2: rgb(14 32 62 / calc(0.04 + var(--glass-fill) * 0.45));
  --surface-hover: rgb(123 232 255 / 0.09);
  --surface-active: rgb(123 232 255 / 0.16);
}
```

**设计原则**：
- 绝不在子组件里硬编码不透明的 `#07152b` 或 `#153052`；所有悬停行、表头、内部徽章都基于 `--surface`、`--surface-2`、`--surface-hover` 自动缩放。
- 预设模式（如「高氛围沉浸版 `78%`」与「克制阅读版 `20%`」）只负责修改滑块初始值，不通过 CSS 写死覆盖，确保两种模式下都能随时自由微调。

---

## 二、程序化 SDF 凸面位移贴图 + RGB 色散 SVG 滤镜

这是复刻苹果液态玻璃**最灵魂的一步**。

### 1. 用圆角矩形有向距离场（SDF）生成位移贴图

在 `<canvas>` 中为圆角矩形生成一张 RG 通道位移贴图（`R = ΔX`，`G = ΔY`，`128` 代表零位移）：
- **中心区域（`distFromEdge >= bevelWidth`）**：严格保持 `(128, 128)`，保证卡片内的文字和表格 **100% 锐利不畸变**。
- **边缘倒角带（`0 < distFromEdge < bevelWidth`）**：沿圆角矩形外法线 `(nx, ny)` 施加凸面剖面 `(1 - t)^2.1`（边缘最陡、向内平滑归零），让背景光线像穿过水滴边缘一样被弯曲放大。

```ts
function buildLiquidDisplacementMap(
  width: number,
  height: number,
  radius: number,
  bevelWidth: number
): string {
  const w = Math.max(64, Math.round(width));
  const h = Math.max(32, Math.round(height));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(w, h);
  const data = img.data;
  const r = Math.min(radius, w / 2, h / 2);
  const bx = w / 2 - r;
  const by = h / 2 - r;

  for (let y = 0; y < h; y++) {
    const py = y - h / 2 + 0.5;
    for (let x = 0; x < w; x++) {
      const px = x - w / 2 + 0.5;
      const qx = Math.abs(px) - bx;
      const qy = Math.abs(py) - by;

      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const inside = Math.min(Math.max(qx, qy), 0);
      const distFromEdge = -(outside + inside - r);

      let dx = 0;
      let dy = 0;

      if (distFromEdge > 0 && distFromEdge < bevelWidth) {
        const t = distFromEdge / bevelWidth;
        const profile = Math.pow(1 - t, 2.1);

        let nx = 0;
        let ny = 0;
        if (qx > 0 && qy > 0) {
          const len = Math.hypot(qx, qy) || 1;
          nx = (qx / len) * Math.sign(px);
          ny = (qy / len) * Math.sign(py);
        } else if (qx > qy) {
          nx = Math.sign(px);
        } else {
          ny = Math.sign(py);
        }

        dx = -nx * profile;
        dy = -ny * profile;
      }

      const idx = (y * w + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(128 + dx * 127)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dy * 127)));
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}
```

### 2. 三通道微差色散 SVG `<filter>`

将同一张位移贴图分别作用于 R、G、B 三个通道，赋予略微不同的折射强度（例如 `40 / 35 / 30`），再用 `feBlend mode="screen"` 合成，即可得到细腻的棱镜色散光边；同时把 `scale` 与用户透明度滑块联动（`factor = 0.25 + (transparency / 100) * 0.95`）：

```xml
<filter id="wormhole-lg-nav" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
  <feImage href="data:image/png;base64,..." result="dispMap" preserveAspectRatio="none" />

  <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="40" xChannelSelector="R" yChannelSelector="G" result="dispR" />
  <feColorMatrix in="dispR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="redCh" />

  <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="35" xChannelSelector="R" yChannelSelector="G" result="dispG" />
  <feColorMatrix in="dispG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="greenCh" />

  <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="30" xChannelSelector="R" yChannelSelector="G" result="dispB" />
  <feColorMatrix in="dispB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blueCh" />

  <feBlend in="redCh" in2="greenCh" mode="screen" result="rg" />
  <feBlend in="rg" in2="blueCh" mode="screen" />
</filter>
```

### 3. 按元素尺寸拆分 3 套独立滤镜 + 文档内联注入

- `#wormhole-lg-nav`：给宽扁胶囊导航栏与后台顶栏使用（`560×34, r=17, bevel=16`）。
- `#wormhole-lg-card`：给大面积主内容卡片使用（`440×300, r=12, bevel=13`）。
- `#wormhole-lg-popover`：给主题弹窗、订阅弹窗、后台悬浮侧边栏使用（`182×210, r=12, bevel=15`）。

**关键**：不要把 `backdrop-filter: url(#wormhole-lg-*)` 写进会被 Vite 抽离的外部 CSS 文件，而是由滤镜组件直接渲染一个文档内联 `<style>` 标签，并只在 Chromium 内核下设置 `document.documentElement.dataset.wormholeOptical = '1'`，Safari / Firefox 自动优雅回退到高饱和水晶模糊层。

---

## 三、360° 菲涅尔高光边框与弯月内折射样式

为了让玻璃边缘在不依赖 `overflow: hidden`（避免裁切弹出层）的前提下拥有 360° 方向性高光，使用 `::before` + `mask-composite: exclude` 镂空出 `1.25px` 的斜角渐变边框：

```css
.liquid-glass-card {
  position: relative;
  border: 1px solid rgba(215, 245, 255, 0.24);
  border-radius: 26px;
  /* 仅在最顶部 0~6% 保留极窄高光带，避免大卡片出现乳白雾膜 */
  background:
    linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.09) 0%,
      rgba(255, 255, 255, 0.015) 6%,
      transparent 18%,
      transparent 88%,
      rgba(123, 232, 255, 0.05) 100%
    ),
    var(--surface);
  box-shadow:
    inset 0 1.5px 1px rgba(255, 255, 255, 0.68),
    inset 1.5px 0 1.5px rgba(190, 240, 255, 0.28),
    inset -1.5px 0 1.5px rgba(255, 224, 170, 0.28),
    inset 0 -1.5px 2px rgba(155, 230, 255, 0.38),
    inset 0 6px 14px -8px rgba(255, 255, 255, 0.28),
    inset 0 -10px 22px -14px rgba(123, 232, 255, 0.22),
    0 24px 60px -16px rgba(0, 4, 18, 0.54),
    0 2px 12px rgba(0, 6, 22, 0.22);
  /* 高通透下保护文字锐度 */
  text-shadow: 0 1px 6px rgba(1, 5, 16, 0.88), 0 0 14px rgba(1, 5, 16, 0.58);
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(205%) brightness(1.14) contrast(1.04);
  backdrop-filter: blur(var(--glass-blur)) saturate(205%) brightness(1.14) contrast(1.04);
}

.liquid-glass-card::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 1.25px;
  pointer-events: none;
  opacity: var(--glass-rim-opacity);
  background: linear-gradient(
    132deg,
    rgba(255, 255, 255, 0.85) 0%,
    rgba(175, 242, 255, 0.48) 16%,
    rgba(135, 202, 255, 0.10) 44%,
    rgba(123, 232, 255, 0.26) 72%,
    rgba(255, 226, 172, 0.62) 92%,
    rgba(255, 255, 255, 0.72) 100%
  );
  -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  mask-composite: exclude;
}
```

---

## 四、iOS 27 弹性滑动液态胶囊 & 全站组件细节统一

1. **导航栏与分段控制器滑动胶囊**
   - 在 `<nav>` 和分段控制器容器内放入一个绝对定位指示器 `<span class="wormhole-nav-pill" />`。
   - 用 `useLayoutEffect` + `ResizeObserver` 读取当前选中项的 `offsetLeft` 和 `offsetWidth`，通过 `transform: translate3d(left, -50%, 0)` 与弹簧贝塞尔曲线 `cubic-bezier(0.32, 1.18, 0.42, 1)` 实现液态水滴滑动效果，并在 `@media (prefers-reduced-motion: reduce)` 下关闭过渡。
2. **全站文字冷白色阶**
   - 高通透玻璃叠加亮星云背景时，传统灰蓝色辅助字会迅速失去对比度。将文字梯度统一提亮为高明度冷白色阶：`--ink: #ffffff`、`--ink-2: #f4f9ff`、`--ink-body: #eaf4ff`、`--ink-muted: #dcebff`、`--ink-dim: #cfe4ff`、`--ink-faint: #bdd8f6`。
3. **细节组件零死角对齐**
   - **搜索框与下拉框**：告别深黑底色，统一为圆角半透明玻璃胶囊，`select option` 保留深空底色保证系统原生菜单可读。
   - **加载骨架屏**：将实心深蓝占位条改为半透明圆角冰白扫光条（`rgba(180,232,255,0.06)` → `rgba(255,255,255,0.28)`）。
   - **首页行动按钮、订阅弹窗、基金展开抽屉、后台悬浮工作台**：全部采用圆角悬浮玻璃与外边距，让深空星云在模块缝隙间自然流淌。
4. **首屏零闪烁（Zero-FOUC）**
   - 在 `index.html` 的 `<head>` 内联脚本中，于 React 挂载前同步从 `localStorage` 读取 `glassTransparency` 并写入 `--wormhole-glass-transparency`，刷新页面不会出现“先不透明再突然变透”的跳变。

---

## 五、实战踩坑实录（8 个真实生产大坑）

这是本次落地过程中踩过且全部根治的 8 个高价值坑点，后续复刻时可直接避开：

### 坑 1：开发模式折射完美，一上生产构建就彻底消失
- **现象**：本地 `vite dev` 和单文件 HTML 预览都有清晰的边缘透镜折射与 RGB 色散，但 `vite build` 部署上线后完全退化成普通模糊。
- **根因**：`vite dev` 把 CSS 注入页面内联 `<style>`，而 `vite build` 会把 CSS 抽成外部文件 `/assets/index-xxx.css`。按 CSS 规范，外部样式表里的相对锚点 `backdrop-filter: url(#wormhole-lg-nav)` 会被浏览器解析为 `/assets/index-xxx.css#wormhole-lg-nav`（找不到对应 SVG 滤镜）。
- **解法**：把所有含 `url(#...)` 的 `backdrop-filter` 规则移出外部 CSS，改由 React 滤镜组件在文档中直接渲染内联 `<style>` 标签。

### 坑 2：`@supports (not (font: -apple-system-body))` 在 macOS Chrome 上误判
- **现象**：为了屏蔽不支持 SVG `backdrop-filter` 的 Safari，用 `@supports (not (font: -apple-system-body))` 做守卫，结果在 macOS Chrome 上光学滤镜也全部被跳过。
- **根因**：`-apple-system-body` 是 macOS/iOS 系统字体关键字，macOS 版 Chrome 同样支持它，导致 `not (...)` 恒为 `false`。
- **解法**：改用 JS 检测 Chromium 内核并向 `<html>` 写入 `data-wormhole-optical="1"`，CSS 通过属性选择器精准启用。

### 坑 3：导航栏里的下拉弹窗无法对下方页面做毛玻璃与折射
- **现象**：主题切换下拉框嵌套在 `.site-navbar` 内部，打开后透过弹窗看到的下方文字完全没有模糊和折射，直接硬穿透。
- **根因**：CSS Filter 规范规定，拥有 `backdrop-filter` 的父元素会创建一个 **Backdrop Root**，其所有子元素无法采样父元素背后的页面内容。
- **解法**：用 `ReactDOM.createPortal(..., document.body)` 把下拉弹窗挂载到 `body` 下，配合 `getBoundingClientRect()` 动态定位与视口防溢出，使其彻底脱离导航栏的 Backdrop Root。

### 坑 4：大卡片顶部叠了两层白光渐变，形成“乳白雾膜”
- **现象**：`64px` 高的导航栏非常通透，但下面的大卡片顶部发雾发白、明显不如导航栏透。
- **根因**：大卡片同时叠了 `radial-gradient(24% 高度, 16% 白)` + `linear-gradient(12% 白)`，在大面积区域叠加出近 `28%` 的乳白雾面。
- **解法**：移除宽幅径向白雾，把顶部反光精准收敛在最上沿 `0%–6%`（`rgba(255,255,255,0.09)` → `transparent`），并降低高透明端 `--glass-blur` 与 `--glass-fill`。

### 坑 5：首页滚入卡片在最初 0.72 秒没有玻璃效果，过一会儿才突然出现
- **现象**：首页向下滚动看到「精选作品」时，刚进视口是扁平透明，过半秒多突然“闪”出液态玻璃。
- **根因**：外层 `<Reveal>` 容器在入场过渡期间同时动画化 `opacity`、`transform` 和 `filter`，动画未结束前父容器一直是临时 Backdrop Root，阻断了子卡片对背景星云的采样。
- **解法**：在虫洞主题下对 `.wormhole-home > :is(.reveal-hidden, .reveal-visible)` 与 `main:has(.wormhole-admin) > .animate-page-enter` 移除外层过渡隔离，首帧即刻呈现完整液态玻璃。

### 坑 6：小尺寸浮标套用大卡片位移滤镜导致边缘双层畸变
- **现象**：首页星轨上的里程碑小浮标卡片套用 `#wormhole-lg-card` 后，边缘被拉出厚重的扭曲白边。
- **根因**：为 `1240px` 宽大卡片设计的 `scale: 46` 位移强度对 `190px` 宽的小胶囊过强。
- **解法**：小尺寸浮标与小胶囊按钮不挂大卡片位移滤镜，改用高饱和低模糊水晶玻璃 + 弯月高光投影，边缘既清透又锐利。

### 坑 7：页面往下滚之后背景自动变暗 + 局部控件残留纯黑块
- **现象**：长列表往下滚动后整屏星云变灰变暗；搜索框、下拉框、加载骨架屏、基金展开子卡片和订阅弹窗冒出突兀的纯黑块。
- **根因**：旧版背景遮罩 `.wormhole-shade` 绑定了滚动变量 `--dim` 自动叠加暗幕；部分控件直接使用了深空黑 `--bg` 或不透明十六进制色值。
- **解法**：移除滚动压暗联动（亮度完全交由「星云亮度」与「卡片透明度」滑块掌控），并全量巡检替换所有 `bg-bg`、实心悬停态与骨架屏扫光色。

### 坑 8：后台宽泛后代选择器误伤编辑器内部表单行
- **现象**：给后台主工作区加 `.wormhole-admin .min-w-0.flex-1 > div` 悬浮圆角玻璃后，笔记编辑器里每一行输入框都被套上了 `26px` 大玻璃框。
- **根因**：编辑器内层布局同样使用了 `min-w-0 flex-1`，导致后代选择器命中了多层嵌套 `div`。
- **解法**：给最外层主工作区容器单独标注语义类名 `.wormhole-admin-stage`，只对这一层应用悬浮玻璃卡片和光学折射，内部表单保持干净清爽。
