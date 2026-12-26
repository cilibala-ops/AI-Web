---
name: deploy-release
description: >-
  Standard test, local Linux cross-compile, pure-source GitHub push, zero-compile SSH
  atomic server hot-update, and live HTTPS smoke verification workflow for this personal
  website (kaopu.yellven.top). Trigger automatically after completing and verifying any
  runtime code/UI/feature change in this repo (unless the user explicitly asks not to deploy),
  or whenever the user asks to release, deploy, publish, or ship changes to production.
---

# 生产环境零编译原子发版工作流（`deploy-release`）

> **自动上线策略**：完成并通过本地校验的代码/界面/功能改动（除非用户明确说明“先别发布”），直接按本流程完成线上发布与公网验收；仅修改 `.agents/` 规范或纯文档且不影响线上运行产物时，直接提交推送 Git 即可，无需空跑服务器重启。

本站点运行在 **2核2G Linux x86_64 云服务器**（免密 SSH 别名 `tekaopu`，公网域名 `https://kaopu.yellven.top`）：
- Nginx 托管 React + Vite 纯静态预压缩前端（HTTP/2 + Let's Encrypt HTTPS）
- `systemd` 托管零 CGO 纯静态单文件 Go + SQLite 后端（`observatory-server`，`MemoryMax=128M`，`GOMEMLIMIT=105MiB`）
- **纯源码入 Git、预编译包走 SSH 直传**：`./release/` 由 `.gitignore` 忽略不进 Git 历史，避免 15MB 二进制撑爆仓库与制造合并冲突

## 五条硬红线（严禁违反）

1. **按需维护 `README.md`（不写流水账）**：仅当新增/删除 `backend/internal/<mod>/` 目录、一级公开页面、开发/部署命令或 `.env` 环境变量时，同步更新 [README.md](file:///Users/yellven/AI-Web/README.md) 的「目录结构」或「环境变量配置」区块（`deploy/release.sh` 会自动校验这两个区块）；日常 UI 细节与修 Bug **不要**往 `README.md` 堆砌。
2. **分级维护严格脱敏的 [entries.json](file:///Users/yellven/AI-Web/backend/internal/changelog/entries.json)**：
   - **独立新功能 / 显著视觉或性能大改**：追加新条目（`milestone` / `major` / `minor`，递增 `sortOrder`）并回填上一条空 `commitRef`；
   - **针对上一版刚发功能的紧跟微调 / 热修**：**原地合并更新最新一条记录**，避免连续碎片提交刷屏 3D 虫洞时间线；
   - **纯内部重构 / 补单测 / 部署脚本优化**：显式使用 `SKIP_CHANGELOG_CHECK=1 make deploy MSG="..."` 跳过前台日志门禁；
   - **绝对脱敏**：严禁包含 `/api/...`、`/admin`、CSS 类名、代码文件名、密钥、口令、服务器 IP、`tekaopu`、邮箱、`.env` 值或服务器路径。
3. **发版前必查工作区洁净度**：先跑 `git status -s` 确认无临时垃圾文件或其他并行会话未完成的脏改动（有并行改动时先隔离或用 `RELEASE_PATHS="path1 path2"` 精确指定提交范围）。
4. **严禁在 2核2G 服务器上编译 Go 或 Node/Vite，严禁覆盖线上状态**：始终在本地 macOS 执行 `make build-linux` 交叉编译；热更新严禁触碰服务器 `/opt/observatory/data/`、`/opt/observatory/content/` 与 `/opt/observatory/.env`。
5. **严禁在命令、提交记录或回复中硬编码/回显任何密码、OAuth 密钥或 `.env` 内容**。

## 标准一键发版命令

在 `/Users/yellven/AI-Web` 根目录执行：

```bash
make deploy MSG="简洁清晰的提交说明"
```

`make deploy` 调用 [deploy/release.sh](file:///Users/yellven/AI-Web/deploy/release.sh) 自动串联 5 个阶段：
1. **门禁校验（`0/5` & `1/5`）**：工作区未知未跟踪文件拦截、`README.md` 目录树/环境变量表校验、`entries.json` 校验，以及 `make test`（Go vet/单测 + TypeScript + Biome + 前端单测）。
2. **本地零 CGO 交叉编译（`2/5`）**：构建前端预压缩静态资源与 `linux/amd64` 静态二进制至本地 `./release/`（Git 忽略）。
3. **纯源码同步 GitHub（`3/5`）**：仅将干净源码提交并推送至 `origin/main`。
4. **SSH 压缩流零编译原子热更新（`4/5`）**：将 `./release/` 打包通过 SSH 流式解压至服务器临时目录，执行 [deploy/update-server.sh](file:///Users/yellven/AI-Web/deploy/update-server.sh)（先铺新哈希静态资源并保留 7 天旧块防 404，再 `mv -f` 原子替换 `index.html` 与 `observatory-server`，重载 `systemd` 并轮询本地健康检查）。
5. **公网 HTTPS 冒烟与不变量验收（`5/5`）**：运行 [deploy/verify-prod.mjs](file:///Users/yellven/AI-Web/deploy/verify-prod.mjs) 校验全站各业务域接口、`ETag/304` 协商与基金总数不变量。

## 常用线上诊断命令
- 单独跑公网 HTTPS 巡检：`make verify-prod`
- 查看服务端最近日志：`ssh tekaopu "journalctl -u observatory -n 50 --no-pager"`
- 查看服务端内存与进程占用：`ssh tekaopu "free -m && ps -o pid,rss,comm -C observatory-server -C nginx"`
- WAL 安全在线备份数据库：`ssh tekaopu "sqlite3 /opt/observatory/data/observatory.db \".backup '/opt/observatory/data/backup-\$(date +%F).db'\""`
