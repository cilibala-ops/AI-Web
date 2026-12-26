# AI-Web (Aether Observatory / 靠谱档案) — Agent Guidelines

> This repository is a personal observatory web app running on a **2vCPU / 2GB Linux x86_64** server (`kaopu.yellven.top`).
> Stack: **Go 1.24** (`chi/v5`, `modernc.org/sqlite` zero-CGO single-writer WAL) + **React 18 / Vite 6 / TypeScript / Tailwind CSS v4** + **Biome**.

## Global Non-Negotiable Rules

1. **简体中文界面优先**：本项目面向中文用户，所有界面文案（导航、标题、眉标、按钮、状态标签、空态、加载态、图表图例/提示、管理后台文案及后端返回给用户的 `error` 提示）一律使用自然简洁的简体中文。严禁堆砌无意义英文装饰词（如 `LIVE`、`OVERVIEW`、`DASHBOARD`、`NO DATA`、`LOADING`、`SYNC`、`BETA`）；仅保留股票/基金代码及业界通用缩写（如 `QDII`、`ETF`、`13F`、`PE`/`PB`、`K线`），并在需要时配简明中文说明。
2. **UI 风格严格对齐全站设计**：新增页面或组件前必须先参照现有同类页面（`HomePage`、`FundsPage`、`RadarPage`、`StocksPage`、`LabPage`），沿用克制的观测站网格布局、公共交互原语与全语义化 CSS token，兼容全部 **4 套皮肤**（含 `obsidian` 暗色、`porcelain` 亮色与 `wormhole`/`wormhole-void` 液态玻璃），严禁添加 `01 /`、`02 ·` 等多余装饰性序号前缀，严禁做出违和的通用 SaaS 彩虹渐变或硬编码颜色。
3. **严控第三方依赖**：新增任何运行时 npm 或 Go 依赖前，必须先说明理由与体积/性能影响并征得用户明确同意；前端与后端保持极简轻量。
4. **新功能全套标配**：凡是带外部数据抓取或持久化存储的新业务模块，除前台页面与只读 API 外，必须同步配齐 **Admin 后台管理面板与管理接口**（查看状态 / 手动同步 / 清缓存等）及站点导航入口。
5. **安全与 2C2G 底线**：管理/写接口必挂 `requireAdmin` 与 Origin 校验；公开接口严禁泄漏私密字段（备注、邮箱、IP、密钥、内部路径）；外部数据抓取必须设超时、限并发、落缓存并支持降级兜底，严禁在请求路径同步跑重任务或拖垮 2C2G 服务器。
6. **渐进演进、禁止继续膨胀巨型文件**：新代码严格遵守按域拆分规范（禁止再往 `frontend/src/index.css` 和 `frontend/src/lib/api.ts` 堆新业务域；新域请求模块 `frontend/src/lib/<domain>Api.ts` 统一复用 `lib/api.ts` 导出的 `apiRequest`、`createReadCache`、`createKeyedReadCache`）；存量旧结构在后续改到相关模块时渐进整理，不做无关大重构。
7. **实用平衡档测试与验收**：新功能补核心逻辑单测，修 Bug 补防复发单测；新增公开页/核心只读 API 同步往 `deploy/verify-prod.mjs` 加冒烟断言；复杂 UI 交互本地浏览器抽查；提交与发布前必过 `make test`。
8. **分级沟通与文档同步**：小改动与修 Bug 直接推进；新增独立业务域或重大架构/视觉改动先给简短方案确认。有用户感知的发版同步维护**严格脱敏**的 `backend/internal/changelog/entries.json`（独立新功能/大优化追加新条；刚发功能的紧跟微调原地合并更新最新条；纯内部重构/单测/脚本维护用 `SKIP_CHANGELOG_CHECK=1` 跳过）；`README.md` 仅在新增模块目录、命令或环境变量时更新；`content/notes/` 与 `content/projects/` 仅在用户点名时编写。

## Detailed Domain Rules

Read the corresponding rule file before modifying files in that domain:

- **Architecture, New Features & Workflow**: [.agents/rules/architecture-and-workflow.md](.agents/rules/architecture-and-workflow.md)
- **Frontend UI, Themes, Language & Code Style**: [.agents/rules/frontend-standards.md](.agents/rules/frontend-standards.md)
- **Backend Go, Security, SQLite & 2C2G Guardrails**: [.agents/rules/backend-and-data.md](.agents/rules/backend-and-data.md)
- **Testing, Verification & Auto-Deploy**: [.agents/rules/auto-deploy.md](.agents/rules/auto-deploy.md) and [.agents/skills/deploy-release/SKILL.md](.agents/skills/deploy-release/SKILL.md)

## Quick Commands

```bash
make dev          # Start local Go (:8080) + Vite (:5173)
make test         # Run go vet, go test, tsc --noEmit, Biome check, and frontend unit tests
make build-linux  # Cross-compile zero-CGO Linux x86_64 release bundle locally
make deploy MSG="..."  # Full release pipeline (gates -> test -> build -> push -> zero-compile update -> live verify)
make verify-prod  # Run live HTTPS smoke checks against https://kaopu.yellven.top
```
