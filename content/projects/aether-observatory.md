---
title: Aether Observatory · 赛博观星台个人驾驶舱
subtitle: Three.js 3D 交互主页 + 力导向知识星图 + 2C2G 极轻全栈引擎
date: 2026-12-15
status: ACTIVE
accent: cyan
tags:
  - React
  - Three.js
  - Framer Motion
  - Go
summary: 将极具未来感的 3D WebGL 视觉体验与极度克制的 2核2G 服务端资源占用合二为一。整站采用前后端分离设计，前端纯静态直出，后端单文件二进制常驻仅 20MB。
highlights:
  - 程序化 Three.js 几何星核与 1500+ 自适应星空粒子
  - 零外部依赖 Canvas 2D 力导向知识关系星图
  - Mac 一行命令 3 秒交叉编译至 Linux 2核2G 服务器
demoUrl: /
repoUrl: https://github.com
featured: true
---

## 设计哲学：前端做乘法，后端做减法

很多个人网站要么流于千篇一律的静态博客模板、缺乏记忆点；要么过度工程化，塞进一堆重型中间件把入门级云服务器压得喘不过气。

**Aether Observatory** 尝试走出第三条路：

1. **把算力留给访客 GPU**：Three.js 3D 星核、鼠标阻尼视差、3D 透视倾斜卡片与 Canvas 知识星图全部在浏览器端以 60fps 流畅运行。
2. **把克制留给 2核2G 服务器**：Go 单文件二进制 + 纯 Go SQLite + Nginx 静态托管，总内存消耗不到 45MB，同时支持 Markdown 笔记热更新。

## 关键交互细节

- 顶部悬浮 HUD 导航栏与深空网格背景构成统一的驾驶舱语言；
- 支持一键配置 `content/site.json`，无需改代码即可替换品牌、履历与社交名片。
