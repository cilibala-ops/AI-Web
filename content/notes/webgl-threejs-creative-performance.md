---
title: 创意 Web 网站中的 Three.js 3D 交互与性能平衡实践
date: 2026-12-08
category: 前端与图形
tags:
  - Three.js
  - WebGL
  - React
  - 交互设计
summary: 如何在个人网站里引入 3D 星核、粒子系统与鼠标视差动效，让首屏充满视觉记忆点，同时又不拖垮笔记本风扇与移动端帧率。
related:
  - lightweight-2c2g-go-react-architecture
  - personal-digital-garden-workflow
featured: false
---

## 视觉冲击力不等于堆砌重型模型

做创意交互类个人网站时，最容易踩的坑是直接塞入几十 MB 的 `.glb` 外部 3D 模型和重度后处理（Bloom/SSAO），导致首屏白屏 5 秒、普通轻薄本风扇狂转。

**程序化几何（Procedural Geometry）+ 粒子场 + 克制的光影层级**往往能以不到 20KB 的业务代码，换来极具辨识度的赛博观星台质感：

- **线框二十面体星核（Wireframe Icosahedron）**：顶点极少，自带科技几何棱角。
- **双倾角轨道环（Orbital Rings）**：通过不同角速度旋转制造空间景深。
- **BufferGeometry 星空粒子**：单次 Draw Call 渲染 1500 颗粒子，GPU 开销微乎其微。

## 丝滑手感的秘密：阻尼插值（Damped Lerp）

直接把鼠标坐标赋给相机旋转会显得生硬抖动。在 `useFrame` 中使用时间无关的指数阻尼插值，才能做出“悬浮在失重空间”般的顺滑手感：

```tsx
useFrame((state, delta) => {
  const factor = 1 - Math.exp(-4.5 * delta);
  groupRef.current.rotation.y += (targetX - groupRef.current.rotation.y) * factor;
  groupRef.current.rotation.x += (targetY - groupRef.current.rotation.x) * factor;
});
```

## 自适应降级策略

优秀的创意站点必须尊重不同设备和用户偏好：

1. **DPR 上限钳制**：`dpr={[1, 1.75]}`，避免 3x 屏幕渲染 9 倍像素量。
2. **窄屏粒子减半**：移动端自动把粒子密度从 1400 降至 500。
3. **尊重 `prefers-reduced-motion`**：检测到用户开启减弱动态效果时，放慢或暂停旋转动画，保持优雅静态星图氛围。
