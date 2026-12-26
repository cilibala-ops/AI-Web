# 前端工程规范：中文界面、4 套皮肤对齐、加载性能与防错红线

## 1. 全界面简体中文红线

- 本站面向中文访客，**所有用户可见文案**（导航、主副标题、眉标、按钮、筛选器、输入框占位、状态徽章、空态/加载态、图表坐标轴/图例/悬浮提示、管理后台与错误提示）一律使用自然精炼的**简体中文**。
- **严禁英文装饰词**：禁止出现 `LIVE`、`OVERVIEW`、`DASHBOARD`、`LOADING`、`NO DATA`、`SYNC`、`RESET`、`BETA`、`STATUS`、`RETRY`、`SYSTEM ONLINE` 等无实质意义的英文角标，统一用中文表达（`实时`、`概览`、`加载中`、`暂无数据`、`立即同步`、`重置`、`实验中`、`重试`）。
- **允许保留的缩写**：仅保留股票/基金代码（`NVDA`、`AAPL`）及通用金融/技术专有名词（`QDII`、`ETF`、`SEC 13F`、`PE`/`PB`、`DCF`、`K线`、`HTTPS`），并在首次或关键位置配简明中文释义。

## 2. 观测站视觉体系与公共原语对齐

- **动笔前先对齐同类页**：新增页面、抽屉、弹窗或面板前，先参照现有标杆页（`HomePage.tsx`、`FundsPage.tsx`、`RadarPage.tsx`、`StocksPage.tsx`、`LabPage.tsx`）保持统一视觉语法。
- **克制的编辑部观测站网格**：
  - 标准版心：`mx-auto max-w-[1280px] border-x border-line-subtle` 搭配 `border-b border-line-subtle` 细分割线、精炼中文短词眉标与克制留白。
  - **严禁多余装饰性序号前缀**：导航分组、模块眉标、区块标题、卡片顶栏、悬浮目录与分享海报**一律禁止添加 `01 / `、`02 / `、`01 · `、`#01` 等无实质意义的机械编号前缀**，直接使用干净的中文名称（仅真实竞赛或持仓榜单的「排名」数据列允许展示名次数字）。
  - **拒绝通用 SaaS 廉价感**：严禁霓虹紫/彩虹渐变、夸张悬浮厚阴影、杂乱胶囊堆砌或用 Emoji 充当主界面图标。
- **强制复用公共交互原语**：
  - 胶囊按钮与分段页签：复用 `pillButton`（`components/layout/pillButton.ts`）与 `SegmentedNav`（`components/layout/SegmentedNav.tsx`）。
  - 骨架屏与进场动画：复用 `PageSkeleton`、`Skeleton`、`Reveal`（`components/layout/MotionPrimitives.tsx`）。
  - 图标与数字排版：统一使用 `lucide-react`；所有金额、涨跌幅、计数、日期与时间戳必须加 `font-mono tabular-nums` 防止跳动。

## 3. 4 套皮肤全语义化兼容

- 全站内置 **4 套皮肤**：`wormhole`（时空虫洞，默认）、`wormhole-void`（虚空虫洞）、`obsidian`（曜石黑）与 `porcelain`（青瓷晨雾亮色），其中虫洞双皮肤均含 `immersive` 与 `reading` 模式。
- **只准用语义化 Token**：严禁在 JSX/CSS 硬编码 Tailwind 色盘（如 `bg-slate-900`、`text-white`、`bg-black`、`text-gray-400`）或裸十六进制色值，必须使用 `index.css` 语义变量（`bg-bg`、`bg-surface`、`bg-surface-2`、`bg-overlay`、`border-line`、`border-line-subtle`、`text-ink`、`text-ink-muted`、`text-ink-dim`、`bg-accent`、`text-status-open`、`text-status-limited`、`text-gain`、`text-loss`、`text-danger`、`text-ok` 等）。
- **Canvas 与 SVG 图表**：动态读取 `getComputedStyle(document.documentElement)` CSS 变量或按 `theme.mode === 'light'` 分支配色，确保深浅皮肤对比度清晰。
- **虫洞毛玻璃细节**：严禁用不透明纯黑底块遮盖虫洞星空背景；圆角滚动容器/表格外层必须加 `overflow-hidden` 裁切，防止滚动条或表头冲出圆角弧线。

## 4. 按域拆分、二级懒加载与缓存一致性

- **禁止继续膨胀巨型文件**：新域样式写在 `components/<domain>/<domain>.css` 就近引入；新域请求与类型写在 `lib/<domain>Api.ts`，**必须调用 `lib/api.ts` 导出的 `apiRequest`、`createReadCache`、`createKeyedReadCache`**（严禁裸写 `fetch` 绕过顶栏白光进度条与统一鉴权/错误处理）。
- **二级重面板拆包、纹理体积上限与空闲延后**：
  - 一级路由在 `App.tsx` 使用 `lazyWithRetry` 并在 `lib/routePrefetch.ts` 注册预取；多页签工作台（`LabPage`、`AdminPage` 等）内的重型子面板及重型渲染器（`MarkdownRenderer`、3D/大图表组件）必须做**二级懒加载**。
  - 管理后台必须**按当前激活页签按需请求数据**，严禁登录瞬间并发拉取全部未打开面板的数据。
  - 放入 `frontend/src/assets/` 的位图入库前必须压缩（单张纹理目标 `< 200 KB`）；SSE 同频连接与访问统计上报等非首屏关键任务统一通过 `requestIdleCallback` 延后执行。
- **SWR 原地更新、304 协商缓存与站内无刷新跳转**：
  - 阅读量、点赞等轻量计数更新必须调用 `.mutate(...)` **原地修改 SWR 快照**，严禁调用 `.invalidate()` 清空列表/详情缓存导致返回闪烁。
  - 公开只读接口默认采用 `cache: 'no-cache'` 以启用 `If-None-Match` -> `304` 零体积协商（`'no-store'` 仅限 `/api/admin/*`、`/api/auth/*` 与显式强制刷新）。
  - 站内跨页跳转一律使用 React Router `<Link>`（若组件需兼容无 `<Router>` 的 SSR 单测，使用 `useInRouterContext()` 包装组件如 `StockXRayLink`），严禁裸写 `<a href="/...">` 触发整站硬刷新。

## 5. TypeScript、Biome 与高频交互缺陷三防

- 前端代码提交前必须通过 `npx tsc --noEmit` 与 `npm run check`（Biome），所有定时器、`requestAnimationFrame`、`EventSource` 与事件监听必须在 `useEffect` 清理函数中释放并显式声明依赖数组。
- **一防零宽容器除零（`NaN`）**：Canvas / SVG / 折射贴图做坐标比例换算前，必须校验 `width <= 0 || height <= 0` 早退兜底；已绑定 `ResizeObserver` 的元素禁止重复挂载 `window.resize` 监听。
- **二防异步乱序覆盖与非法日期**：带筛选、分页、切换或手动刷新的面板，异步写状态前必须校验递增请求序号（`reqSeqRef`）与挂载状态（`mountedRef`），首屏请求必须配 `.catch(...)` 错误兜底；外部日期字符串格式化前必须做 `Number.isNaN` 校验防止 `RangeError` 白屏。
- **三防弹窗框选误关**：`<dialog>` 与弹窗遮罩点击关闭必须记录并校验 `onPointerDown` 起点同样位于遮罩自身（`e.target === e.currentTarget`），防止在输入框内拖选文字滑出弹窗外松手时误关弹窗。
