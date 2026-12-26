# 架构边界、新业务域全套标配与协作规范

## 1. 仓库目录与领域边界

- **后端（`backend/`）**：
  - 业务域独立放在 `backend/internal/<domain>/`（外部数据源客户端、纯计算逻辑、持久化与单测分离）。
  - HTTP 传输层放在 `backend/internal/api/<domain>_handler.go`，并在 `backend/internal/api/router.go` 注册路由。
  - 服务装配、后台定时协程启动与优雅退出统一收口在 `backend/cmd/server/main.go`。
- **前端（`frontend/src/`）**：
  - 一级路由页面放在 `pages/<Domain>Page.tsx`。
  - 领域组件与局部样式放在 `components/<domain>/`（需独立样式时就近建 `<domain>.css`）。
  - 新增业务域接口与类型独立放在 `lib/<domain>Api.ts`（及可选 `lib/<domain>Types.ts`），**禁止继续往 `lib/api.ts` 塞新业务域**；新模块必须复用 `lib/api.ts` 导出的 `apiRequest`、`createReadCache`、`createKeyedReadCache`，以自动接入顶栏白光加载条（`subscribeLoading`）、管理口令头与统一中文错误解析。
  - 管理后台面板放在 `components/admin/<Domain>Panel.tsx`，以懒加载方式接入 `AdminSidebar.tsx` 与 `AdminPage.tsx`。

## 2. 新增业务域全套标配

凡新增面向访客的业务域（尤其含外部数据抓取或 SQLite 持久化），必须一次配齐完整闭环：

1. **后端领域与路由**：`internal/<domain>/` + `internal/api/<domain>_handler.go` + 幂等 SQLite 表结构迁移 + `ctx` 优雅停机通道。
2. **后台管理面板**：挂载 `requireAdmin` 的 `/api/admin/<domain>*` 管理接口，以及配套 `components/admin/<Domain>Panel.tsx`（状态/健康度观测、手动触发同步、清理或重置缓存）。
3. **导航、预取与全局联动收口**：在 `App.tsx` 用 `lazyWithRetry` 注册懒加载路由、补充 `resolveDocumentTitle`、在 `lib/routePrefetch.ts` 注册悬停/直达预取、在 `Navbar.tsx`（或 `LabPage` 等聚合入口）暴露入口；若为新增**一级公开路由**，必须同步补齐桌宠路由台词（`components/pet/petEngine.ts` + `tests/pet.test.mjs`）与极客终端 `open` 跳转映射（`components/terminal/commands.ts` + `tests/lab.test.mjs`）。
4. **单测与线上冒烟巡检**：补齐后端核心逻辑单测（`*_test.go`）与前端纯逻辑单测（`frontend/tests/*.test.mjs`），并在 `deploy/verify-prod.mjs` 增加只读冒烟断言。

## 3. 严控第三方依赖

- **先确认后引入**：新增任何运行时 npm 依赖（`frontend/package.json` `dependencies`）或 Go 模块（`backend/go.mod`）前，必须先说明标准库或轻量自研方案为何不足、评估打包体积与内存开销，并征得用户明确同意。
- 优先采用零依赖 Canvas/SVG 原语、Tailwind 工具类与 Go 标准库，保持 2C2G 环境极致轻量。

## 4. 新老划断与渐进演进

- 新增文件与新功能必须 100% 遵守按域拆分规范。
- 存量巨型文件（`frontend/src/index.css`、`frontend/src/lib/api.ts`、`backend/internal/db/sqlite.go`、`backend/internal/api/router.go`）禁止继续吸纳新业务域；仅在改到相关模块时渐进顺手整理，不做无关的大爆炸式重构。

## 5. 分级沟通与文档同步

- **分级对齐**：
  - 小修小补、样式细节与明确 Bug 修复：直接实现并验证闭环。
  - 全新业务域、重大架构调整或大幅视觉改版：先给出简明方案（范围、数据流、界面布局、后台面板）对齐后再编码。
- **文档分级维护**：
  - `backend/internal/changelog/entries.json`（严格脱敏、纯访客视角中文）：
    1. 独立新功能 / 显著视觉或性能升级：**追加新条目**（`milestone` / `major` / `minor`），并回填上一条空 `commitRef`；
    2. 刚发版本的紧跟细节微调 / 同日连续打磨：**原地合并更新最新一条记录**，避免刷屏 3D 虫洞时间线或引发尾部冲突；
    3. 纯内部重构 / 补单测 / 规范与脚本维护：不刷前台日志，显式使用 `SKIP_CHANGELOG_CHECK=1`。
  - `README.md`：**仅在**新增/移除 `backend/internal/<mod>/` 目录、一级公开频道、构建命令或 `.env` 环境变量时更新（`deploy/release.sh` 仅校验「目录结构」与「环境变量表」区块完整性，严禁为日常 UI 细节往 `README.md` 堆流水账）。
  - `content/notes/` 与 `content/projects/`：除非用户明确点名，否则绝不自动生成或改写。
