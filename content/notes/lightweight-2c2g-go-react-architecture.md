---
title: 在 2核2G 服务器上打造 40MB 常驻内存的前后端分离架构
date: 2026-12-14
category: 工程架构
tags:
  - Go
  - SQLite
  - Linux运维
  - 性能优化
summary: 复盘为什么放弃重型数据库与服务端运行时，选择 Vite 静态前端 + Nginx + Go Zero-CGO 单文件后端 + 纯 Go SQLite，在 2核2G 云主机上实现极致性价比。
related:
  - qdii-limit-monitor-playbook
  - webgl-threejs-creative-performance
featured: true
---

## 2核2G 服务器的真实内存账本

很多人买了一台入门级 **2核2G** 云服务器，装完系统、Docker、PostgreSQL/MySQL、Redis 再跑一个 SSR 应用后，发现还没上线流量，内存就已经飙到 85% 以上，稍微拉一次代码编译直接 OOM 失联。

如果我们从第一性原理重新算一笔内存账：

- **Linux 内核与基础进程**：约 `150 - 250 MB`
- **Nginx（托管 Vite 静态构建产物 + `/api` 反向代理）**：约 `15 - 20 MB`
- **Go 单文件后端 + 嵌入式 SQLite（WAL 模式）**：约 `15 - 25 MB`

整套业务进程加起来不到 **45 MB**，留出超过 1.6 GB 的充裕余量给系统文件缓存（Page Cache），不仅稳如磐石，响应延迟也非常低。

## 为什么选择“本地交叉编译 + 单文件上传”？

与其在 2核2G 服务器上安装臃肿的编译链，不如把**构建（Build）**与**运行（Run）**彻底分离：

```bash
# 在 macOS 上 3 秒产出零 CGO 的 Linux x86_64 静态可执行文件
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 \
  go build -ldflags="-s -w" -o release/observatory-server ./cmd/server
```

配合 `modernc.org/sqlite` 纯 Go SQLite 驱动，整个二进制不依赖任何外部动态链接库（甚至无需服务器装 GCC 或 libsqlite3）。

## 上游抓取防击穿三板斧

面对外部行情接口，哪怕只有几十个并发访问，也不能每次请求都直连上游。在 Go 后端里我们组合了三层保护：

1. **10 分钟 TTL 内存缓存**：正常访问直接命中 SQLite 与内存状态，毫秒级返回。
2. **Singleflight 请求合并**：当缓存恰好过期、同时有多个请求到达时，只放行 1 次真实回源，其余请求共享同一份结果。
3. **5 路有界并发池**：批量刷新 20+ 只基金时通过信号量 channel 限制最大并发度为 5，防止瞬时打满 CPU 或触发限流。

## Markdown 热加载带来的维护幸福感

把 `content/notes/*.md` 放在服务端按文件 `mtime` 动态缓存扫描，意味着以后在服务器上新增一篇笔记，只需把 `.md` 文件同步过去，**前端和后端都无需重新编译或重启**，一秒上线。
