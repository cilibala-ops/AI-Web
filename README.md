<div align="center">

# 靠谱档案 · 个人空间与美股 QDII 限购监控雷达

**多皮肤个人网站 · 纳斯达克 100 / 标普 500 场外基金限购雷达与邮箱订阅 · 星空知识图谱 · WebGL 时空虫洞改动日志 · Google OAuth 后台 / 服务器监控 / 访客统计**

[![Go](https://img.shields.io/badge/Go-1.24%2B%20零CGO-00ADD8?style=flat-square&logo=go&logoColor=white)](https://go.dev/)
[![React](https://img.shields.io/badge/React-18%20%2B%20Vite%206-111111?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev/)
[![SQLite](https://img.shields.io/badge/SQLite-纯Go%20WAL-0F172A?style=flat-square&logo=sqlite&logoColor=white)](https://pkg.go.dev/modernc.org/sqlite)
[![TailwindCSS](https://img.shields.io/badge/Tailwind-v4-09090B?style=flat-square&logo=tailwindcss&logoColor=38BDF8)](https://tailwindcss.com/)
[![Memory](https://img.shields.io/badge/2核2G内存-总计~40MB-16A34A?style=flat-square)](#2核2g-低内存实测表现)

</div>

---

## 项目简介

这是一套专为**入门级 2核2G 云服务器**深度设计的**前后端分离**个人网站与实用工具系统，在保持克制高级的视觉交互与动效质感的同时，把线上整套服务的常驻内存压到 **~40 MB**。

### 核心特性

- **多皮肤主题工作台（4 套暗色/浅色皮肤实时切换）**
  - 内置 4 套高对比度语义皮肤：**时空虫洞（Wormhole，默认）**、**虚空虫洞（Void Wormhole）**、**曜石黑（Obsidian）** 与 **青瓷晨雾（Porcelain）**，支持顶部预览面板、移动端抽屉、页脚色块及 `Alt+T` 快捷循环切换，并具备首屏防闪烁持久化；
  - 切换至 **时空虫洞** 皮肤时，全站切换为与改动日志同源的深空星云隧道背景（Web Worker 异步生成星云 + 动态流光粒子与视差）、iOS 27 风格光学折射液态玻璃（Liquid Glass）胶囊导航栏/卡片/弹窗、首页发光航道与里程碑锚点，并支持在切换面板中调节**高氛围沉浸版 / 克制阅读版**、**星云亮度（10%–100%）**与**卡片透明度（10%–95%）**；**虚空虫洞**完整承袭时空虫洞的液态玻璃、冰蓝琥珀双色与动态跃迁流光，但去除星云背景图以纯黑虚空为底，视觉更锐利且零星云渲染开销；
  - **曜石黑**与**青瓷晨雾** 2 套经典皮肤的首页继续保留自研 **WebGL GLSL 自适应等高线流体画布**（随鼠标产生重力透镜与涟漪，切换皮肤时色板实时平滑渐变）；
  - 全站接入 **Apple 风格渐进式加载与全链路并发预取**（首屏 `bootstrap` 与主脚本零串行并行预载、导航悬停/聚焦及子路由直达时并发预取懒加载分包与接口数据并自动尊重省流模式、柔光斜扫骨架、错峰柔焦揭幕、导航栏底沿发光加载进度、本地 `localStorage` SWR 秒开缓存与服务端弱 `ETag` / `304 Not Modified` 零体积条件刷新）；
- **全站矢量科幻桌宠（Astro-Bot 小机器人）**
  - 常驻浏览器窗口底部（覆盖全站各页面与工作台，按需懒加载且不遮挡页面点击），采用矢量科幻机甲 SVG 造型，自动跟随 4 套皮肤色板并在虫洞系列主题下呈现液态玻璃高光，静止待机时自动切为精准定时器零帧率休眠（0 FPS CPU 占用）；
  - 内置可扩展的角色与动作引擎，支持自主巡逻散步、挥手打招呼、脚底双引擎喷火起飞与缓冲着陆，以及结合当前页面、时段与主题的语境台词气泡；
  - 单击机器人打招呼，双击喷火起飞，拖拽松手后由推进器缓冲落地。右键点击机器人打开快捷菜单，可点播动作、呼出全站终端、关闭台词气泡或收起至休眠舱。偏好保存在本地，并遵循系统减弱动态设置。
- **实验室工作台（`/lab`）与全站隐藏极客终端**
  - **iOS 27 液态玻璃调参工坊（`?tab=glass`）**：实时调节折射强度、倒角、圆角、模糊度、饱和度与指针高光，支持背景切换/本地图片预览，并一键复制自包含 CSS + SVG Filter 代码；
  - **3D 全球访客点阵星球与实时同频（`?tab=globe`）**：零依赖 HTML5 Canvas 2D 球面点阵地球，展示脱敏聚合后的全球访客城市与大圆飞弧；全站接入极轻量 Go 内存 SSE 同频中心（`/api/presence/stream`，256 并发上限，< 1 MB 内存），支持顶栏在线同频胶囊与跨访客「星光脉冲（Ping）」全屏涟漪；
  - **纳指时光机（`?tab=ndx`）**：内置 2010 年以来的纳斯达克 100 历史曲线与市场大事件锚点，并由 Go 后端每 6 小时自动同步最新收盘点位与美元兑人民币汇率（东方财富主源 + FRED 备用源，SQLite 缓存，`/api/ndx/history`），支持一次性投入与每月定投双模式测算、趣味情景预设与纯 Canvas 2× 高清 PNG 分享卡片导出；
  - **K 线双盲实盘训练营（`?tab=kline`）**：覆盖 A 股、港股与美股 36 只代表性标的的前复权日线历史（SQLite 持久化缓存 + 每日后台低频同步），将起手价格归一化至 100 点并隐藏代码与日期，采用服务端逐日推进锁仓防作弊机制（`/api/kline/sessions`、`/step`、`/reveal`、`/leaderboard`），提供高分屏 Canvas 蜡烛图、MA5/20/60 均线、成交量、成本虚线、快捷键盘操盘、超额 Alpha 复盘榜单与 2× 主题自适应战绩海报卡片导出；
  - **全站隐藏极客终端**：任意前台页面按 `` ` `` 键、点击页脚 `>_` 或右键 Astro-Bot 呼出，支持 `help`、`whoami`、`neofetch`（实时脱敏公开服务器运行摘要 `/api/system/neofetch`）、`theme`、`pet`（实时驱动 Astro-Bot 动作）、`ping`、`ls`、`open`、历史记录与 Tab 补全。
- **纳斯达克 100 & 标普 500 场外 QDII 限购监控雷达（`/funds`）**
  - 每日自动扫描东方财富全市场目录，覆盖跟踪**纳斯达克 100**（含纳斯达克科技联接）与**标普 500**的全部场外 QDII 基金（并同步参考 QDII 额度日报的基金公司直销单日限额），默认口径对齐国内场外人民币可交易基金池（自动排除美元份额、封闭期与无明确额度份额，也可随时切看美元与全市场原始池）；
  - 前台 `/funds` 为**纯只读看板**（所有增删改与手动同步操作完全收敛至隐藏后台 `/admin`），展示**代销限额 + 直销限额 + 年化跟踪误差 + 申购手续费**，支持按 **跟踪标的 / 申购状态 / 份额类别 / 最低单日额度 / 关键词 / 本地关注（纯浏览器 `localStorage` 收藏，不落服务端）** 筛选及多维排序；
  - 展开单只基金详情可查看完整 **`OVERVIEW · 基金概况`**（近 1 月 / 6 月 / 1 年 / 3 年 / 成立以来收益、成立日、基金规模及截至日期、管理/托管/销售服务费率、代销与直销官网直达、持仓明细外链）与 **`HISTORY · 变化节点`** 历史时间线；费率与年化跟踪误差按 30 天低频缓存补采，不增加日常轮询负担；
  - 公开接口纯读 SQLite 快照、**不开放公开强制刷新**（仅管理员后台 `POST /api/funds/refresh` 可带冷却期手动触发）；后台采用 **3 路低并发 + 150–350ms 随机抖动 + 连接复用 + 403/429 熔断退避 + 分时段智能巡检**（工作日 08:00–16:00 每 60 分钟、夜间与周末每 3 小时），并将新增跟踪基金、代销/直销限额放宽与收紧、申购暂停与恢复事件写入 SQLite **限购异动时间线**；
  - 未获取首份快照的基金标为“等待同步”，单独统计，暂不计入可买或暂停。直销额度未披露时保留上次确认值，新增跟踪记录标明额度渠道，早期无法判断渠道的记录单独标注。基金个人备注仅通过已登录的管理界面读取（`GET /api/admin/funds`）。
  - 支持**邮箱订阅与限购异动推送**：访客可选择监控范围（全部人民币基金 / 仅纳斯达克 100 / 仅标普 500 / 仅当前本地关注列表），经 6 位邮箱验证码校验后完成订阅；每轮巡检检测到人民币基金限购实质异动时，自动按订阅范围合并生成一封 HTML 汇总邮件异步发送，并内置二步确认防误触退订页。
- **跨市场宏观量化观测台 · 市场雷达（`/radar`）**
  - 与全站统一的多主题观测台视觉与交互规范（对齐页头、四栏遥测指标条、胶囊筛选与圆角卡片体系，全面适配全部 4 套皮肤与虫洞液态玻璃，全界面中文文案），由 Go 后端全自动定时抓取并持久化至 SQLite，支持 60 秒全站防刷冷却的盘中实时行情刷新：
  - **市场状态矩阵（牛熊震荡）**：监测 A 股（沪深 300 / 创业板 / 科创 50 / 中证银行）、30 年国债期货、恒生科技、美股（标普 500 / 纳指 100）与沪金主力 9 大跨市场基准，自动计算均线排列三因子牛/震荡/熊阶段与四项价格压力体检（0–4 级），展示 52 周区间轨道与盘中实时角标；
  - **双动量低波轮动驾驶舱**：基于后复权日线在服务端实时运行 T+1 模拟实盘回测、波动率目标动态仓位（搭配国债 ETF）与 QDII 溢价风控拦截，展示当前信号、ETF 达标体检表、交互式净值曲线与逐笔波段账本；
  - **风格温度计与股债收益差**：红利比价（创业板指 ÷ 中证红利）近十年分位温度条与走势图、沪深 300 全收益 × 二级债（近 5 年 / 近 10 年）归一化叠加红绿面积图；
  - **红利指数长期通道**：中证红利全收益指数（H00922）线性回归中轨 ± 1.5σ 交互式通道图；
  - **美联储近十年利率周期**：纽约联储官方接口为主源（FRED 兜底）实时同步目标利率与 EFFR 交叉核验，配套阶梯利率时间轴、加降息汇总与未来 FOMC 议息倒计时；
  - **全市场情绪、市场宽度与板块热力图**：采集申万 31 个一级行业与全市场涨跌分布，提供 0–100 综合情绪温度计、全市场中位数涨跌幅与沪深 300 背离研判、涨跌停统计、自研 Squarified 三市场交互热力图（A 股申万行业按成交额/总市值切换、港股科技、美股权重）以及近 120 个交易日站上 20 日 / 60 日 / 年线比例的市场宽度历史曲线；
  - **后台可视化管理**：在管理后台新增「市场雷达」独立管理面板，支持 7 模块显隐与排序、数据源健康状态与一键同步、最近同步日志、监测标的池增删改与阈值调整、双动量 ETF 池与策略参数重算、FOMC 日程与温度计参数维护。
- **汪汪队 ETF 跟踪器（`/etf`）**
  - 聚焦 24 只 A 股核心宽基 ETF（20 只 2025 年报汇金持仓重点关注 + 4 只科创 50 / 中证 A500 扩展观察），提供「今日国家队上班了吗」信号研判、4 项核心遥测指标（合计成交额、同时点放大倍数、外盘/内盘主动净买入、规模加权涨跌）与 10 列分组明细宽表（含近 30 日成交额微型柱图）；
  - Go 后端在盘中定时拉取批量行情并按 48 个 5 分钟历史占比曲线做同时点对齐，收盘后自动重算 20 日均额与尾盘（14:30–15:00）占比，并接入上交所官方 ETF 日份额接口回补沪市历史份额、深市逐日落库累积，绘制每日份额变化柱图与链式加仓指数趋势图，配套管理后台阈值与名单维护面板。
- **个股研报台（`/stocks`）**
  - **美股大佬 13F 持仓透视镜（`?tab=13f`）**：直连 SEC EDGAR 官方公开数据（`/api/stocks/13f`），持续追踪巴菲特（Berkshire）、段永平（H&H）、李录（Himalaya）、高瓴（HHLR）、桥水、柏基、木头姐（ARK）、大卫·泰珀、阿克曼与霍华德·马克斯 10 家顶级机构最新季报；自动合并分账户重仓、区分正股与期权、按季度环比识别新建仓/加仓/减仓/持平/已清仓，并生成跨机构「大佬共识重仓榜」；
  - **跨市场产业链传导地图 & 核心财报日历（`?tab=chain`）**：内置 AI 算力与光通信、端侧果链、智能驾驶与机器人、黄金与全球资源 4 条核心产业链，以三列交互式 SVG 拓扑图串联海外龙头、港股中游与 A 股映射标的，支持 60 秒冷却盘中实时刷新、1日/5日/20日强弱背离研判，以及 16 家海内外核心白马的财报窗口倒计时与历史财报日振幅统计；
  - **个股财报 X 光机、反向 DCF 沙盒与同行横评（`?tab=xray`）**：支持 A 股、港股、美股三市场统一搜索联想（`/api/stocks/search`、`/api/stocks/xray`、`/api/stocks/compare`，12 小时 SQLite 缓存 + 500 条 LRU 上限 + 单飞合并与限流保护）；在保留年报长期可比性的前提下，自动输出 10 项财务排雷红绿灯与综合健康评级、**近期业绩追踪（近 8 季/期白话趋势诊断、四项近况卡片与增速/赚钱效率双视角走势图，兼容 A 股/美股单季与港股累计/半年报口径）**、近 8 年营收/利润/ROE/毛利率/净利率趋势图、近 3 年周线 PE 估值河流图、可调折现率与终值倍数的交互式反向 DCF 隐含增速沙盒（含 3×3 敏感性矩阵）以及含最新季报同比的最多 3 只标的同行对比，并与 13F 持仓、产业链节点、市场雷达热力图全面一键打通。
- **星空知识图谱与 Markdown 沉淀（`/notes`）**
  - 按文章分类聚拢的纯 Canvas 2D 三维透视主题星团知识图谱：支持拖拽空白自由环绕俯仰三维星海、三维天文仪参考环与立体行星环、近大远小景深排序、标题包围盒避让、按需展开共享标签、三维多跳弹簧连带拖拽、点击锁定摘要浮卡与分类/标签双向联动，完整适配暗色深空与青瓷亮色观测台视效；
  - Markdown 笔记支持目录（TOC）、代码排版、阅读进度条、双链关联与 SQLite 阅读/点赞统计。
- **隐藏式内容管理后台（`/admin`，Google OAuth 2.0 邮箱白名单）**
  - 前台零公开入口，普通访客自动隐藏编辑控件；采用独立全宽工作台外壳（隐藏前台顶部导航栏与页脚）+ 左侧分组固定导航栏（支持桌面端折叠记忆、移动端滑出抽屉与 `?tab=` URL 状态保持）；
  - 基于纯 Go 标准库实现 Google OAuth 2.0 登录与严格白名单校验（`ALLOWED_GOOGLE_EMAILS` + 签名 `HttpOnly` Cookie），支持在线分栏编辑笔记、管理作品集、修改个人资料（含首页各板块标题自定义）、管理 QDII 基金池，并具备固定悬浮提示与保存即时状态反馈；
  - 笔记和作品新建、改名遇到重复 slug 时保留原文并提示冲突。删除后重新使用相同地址会独立统计阅读与点赞。跨面板操作不会重置未保存的个人资料。
  - 内置**服务器实时监控面板**（`GET /api/admin/server-metrics`，管理员鉴权保护）：直接通过 Linux `/proc` 与 `statfs` 零依赖采集实时公网带宽、CPU 使用率与负载、内存/Swap、系统盘用量、近 3 分钟趋势曲线以及 Go 进程/SQLite 体积状态；
  - 内置**订阅管理面板**（`/api/admin/subscribers`，强制要求管理员鉴权）：展示 SMTP 状态与订阅统计，支持按邮箱搜索/状态筛选、修改订阅范围与关注基金代码、启停推送、发送测试邮件及二次确认删除；
  - 内置**访客记录面板**（前台轻量路由上报 `POST /api/metrics/visit`，后台查询与清理 `/api/admin/visitors`，强制管理员鉴权）：统计全站总访问次数（PV）、总访客量（独立 IP 数 UV）、今日与近 7 天访问量；自动提取真实 IP 并异步解析国家/省市归属地永久缓存至 SQLite，支持按 IP 汇总、单 IP 访问时间线下钻、按 IP/归属地/路径搜索、时间范围筛选及明细滚动清理；
  - 内置**改动日志 3D 时空虫洞时间线**（前台公开只读 `/changelog` & `GET /api/changelog`，后台管理 `/api/admin/changelog`）：采用 WebGL 体积时空虫洞渲染 + 固定深空色板 + 冰白等离子时间脊线与锚定节点卡片，支持拖拽、滚轮、键盘与点击节点前进浏览，区分**里程碑 / 大改动 / 小改动**；前台严格只读，后台保留在线新增、编辑与软删除，且随代码嵌入的 `backend/internal/changelog/entries.json` 在服务启动时自动幂等同步。
  - 内置**个股与训练管理面板**（`/admin?tab=stocks`，管理员鉴权保护）：集中管理 10 家 SEC 13F 机构与跨市场产业链/财报日历的同步健康状态及一键手动同步、个股财报 X 光机 SQLite 缓存观测与单条/全量清理，以及 K 线双盲训练营 36 只历史题库同步和全站公开战绩榜审核删除。
- **零服务器编译 · 15 秒一键发版**
  - 本地执行 `make deploy MSG="..."` 即可完成：单测（含多数据源故障降级与前端元信息校验）→ 交叉编译 `linux/amd64` 静态单文件 → 推送 GitHub → 免密 SSH 热更新（自动保留线上数据库与在线编辑内容）→ 公网 HTTPS 冒烟与不变量验收（`deploy/verify-prod.mjs`）。

---

## 系统架构

```mermaid
flowchart LR
    Browser["访客浏览器<br/>React 单页应用 · WebGL · 本地缓存"]

    subgraph Server["2核2G Linux 服务器（总内存 ~40MB）"]
        Nginx["Nginx (~19MB)<br/>HTTP/2 · Let's Encrypt HTTPS<br/>静态资源托管 + /api 反向代理"]

        subgraph Backend["Go 单文件后端（~20MB，零 CGO）"]
            API["chi REST 路由<br/>/api/bootstrap · /api/funds · /api/notes<br/>/api/changelog · /api/metrics · /api/admin · /api/auth"]
            Poller["后台定时协程<br/>每日全市场扫描 + 分时段智能巡检 + 异动汇总推送"]
            SysMon["原生 Linux 监控采集<br/>/proc 与 statfs（3 秒环形缓冲）"]
            Visitors["访客记录与 GeoIP<br/>30s 去重 + 后台限速异步解析 + 90 天明细清理"]
            Cache["单飞合并 + 3 路防风控并发池<br/>403/429 熔断退避"]
            SQLite["纯 Go SQLite (WAL)<br/>data/observatory.db"]
            Content["Markdown / JSON 热加载<br/>content/ & 嵌入式 entries.json"]
        end
    end

    EastMoney["东方财富 / 直销额度数据源"]
    SMTP["外部 SMTP 邮件服务"]
    GeoIP["GeoIP 归属地双源<br/>ip-api.com / ipwho.is"]
    Google["Google OAuth 2.0"]

    Browser -->|HTTPS HTTP/2| Nginx
    Nginx -->|静态资源 dist/| Browser
    Nginx -->|/api/*| API
    API --> Cache
    API --> SQLite
    API --> Content
    API --> SysMon
    API --> Visitors
    Poller --> Cache
    Poller --> SQLite
    Poller -.->|限购异动邮件| SMTP
    Cache --> EastMoney
    Visitors --> SQLite
    Visitors -.->|新公网 IP 异步查询| GeoIP
    API -.->|管理员登录| Google
```

---

## 2核2G 低内存实测表现

| 指标 | 实测数据 | 说明 |
| :--- | :--- | :--- |
| **Go 后端常驻内存** | **~20 MB RSS** | 含纯 Go SQLite、全市场 QDII 基金快照、智能防风控巡检器与原生系统监控采集器 |
| **Nginx 常驻内存** | **~19 MB RSS** | HTTP/2 + `gzip_static` 最高等级预压缩直出 + Keepalive 反向代理 |
| **后端 Linux 二进制体积** | **~14.3 MB** | `CGO_ENABLED=0` 静态链接单文件，服务器零运行时依赖 |
| **首页首屏 JS 体积** | **~84 KB gzip** | 路由级代码分割 + 悬停/直达并发预取，Markdown / Funds / Radar / Admin 均按需懒加载 |
| **首页与看板数据加载** | **1 次 `/api/bootstrap` + `ETag` 304** | 首屏 HTML 预载命中 + 后端内存快照缓存 + 弱 `ETag` 条件协商与客户端 SWR 本地秒开 |

---

## 目录结构

```text
.
├── backend/                     # Go 独立后端 (Zero-CGO + modernc.org/sqlite)
│   ├── cmd/server/main.go       # 服务入口、配置加载与优雅退出
│   └── internal/
│       ├── api/                 # REST 路由、预编码快照缓存与业务 Handler (含 /api/bootstrap & /api/admin)
│       ├── auth/                # Google OAuth 2.0 + 邮箱白名单 + HMAC Cookie 会话
│       ├── cache/               # 带绝对过期时间的轻量级进程内有界 LRU 缓存泛型组件
│       ├── changelog/           # 嵌入式发版改动日志 (entries.json) 启动幂等同步与 CRUD 服务
│       ├── config/              # site.json 热加载与持久化
│       ├── content/             # Markdown 解析、TOC 提取、知识图谱构建与写入
│       ├── db/                  # SQLite WAL 初始化、建表迁移与默认 QDII 基金种子
│       ├── etf/                 # 汪汪队宽基 ETF 资金动向追踪（同时点对齐、主动净买入、上交所份额回补与定时调度）
│       ├── funds/               # 东方财富采集、状态归一化、异动检测、定时巡检与邮件订阅推送
│       ├── kline/               # K 线双盲实盘训练营题库同步、服务端锁仓推进与战绩榜服务
│       ├── mailer/              # 零依赖标准库 SMTP 发信模块（465 TLS / 587 STARTTLS）
│       ├── ndx/                 # 纳斯达克 100 收盘点位与美元汇率定时自动同步（东方财富 + FRED 容灾）
│       ├── presence/            # 纯内存 SSE 实时同频中心与 Ping 脉冲广播（限流 + 优雅退出）
│       ├── radar/               # 市场雷达 7 大宏观与情绪量化观测模块（抓取、回测计算、SQLite 持久化与定时调度）
│       ├── stocks/              # 个股研报台（13F 机构季报、跨市场产业链、财报 X 光机缓存与单飞限流）
│       ├── sysmon/              # 零依赖 Linux /proc & statfs 服务器实时监控采集器（无 STW 运行时指标）
│       └── visitors/            # 访客记录服务（30s 去重、双源异步 GeoIP + 坐标聚合地球与明细清理）
├── frontend/                    # React + Vite + Tailwind v4 独立前端
│   ├── src/
│   │   ├── components/          # 布局、皮肤切换器、GLSL 画布、知识图谱、实验室展品、隐藏终端、桌宠与后台面板
│   │   ├── lib/                 # api.ts (SWR + 内存快照缓存客户端) · etfApi.ts / etfTypes.ts · routePrefetch.ts (路由分包与数据并发预取) · radarTypes.ts · theme.tsx (4 套皮肤) · presence.tsx · ndxHistory.ts
│   │   └── pages/               # Home / Funds / Radar / Etf / Notes / Projects / Lab / Changelog / 隐藏式 Admin CMS
│   ├── biome.json               # 前端代码格式化与静态质量检查配置
│   └── tests/                   # 前端路由、API 与元信息单测
├── content/                     # 站点配置与 Markdown 初始内容（后端热扫描）
│   ├── site.json
│   ├── notes/
│   └── projects/
├── deploy/                      # Nginx、systemd、Docker 与一键原子热更新发版脚本
│   ├── nginx.conf
│   ├── observatory.service
│   ├── setup-server.sh
│   ├── update-server.sh
│   ├── release.sh
│   ├── verify-prod.mjs
│   └── docker-compose.yml
├── AGENTS.md                    # 项目工程规范总索引与全局红线（多 AI 协作统一入口）
├── .agents/                     # 分域工程规范（架构、前端、后端、验收发布）与 deploy-release Skill
├── Makefile                     # dev / test / build-linux / deploy / verify-prod
└── DEPLOY.md                    # 详细服务器部署手册
```

---

## 快速开始（本地开发）

### 环境要求
- **Go** `1.24+`
- **Node.js** `20+` & `npm`

### 安装与运行
```bash
# 1. 安装前端依赖
cd frontend && npm install && cd ..

# 2. 一键同时启动 Go 后端 (:8080) 与 Vite 前端 (:5173)
make dev
```
访问 `http://localhost:5173` 即可预览。管理后台在所有环境均需配置 Google 登录或 `ADMIN_SECRET`。两者均未配置时，前台仍可访问，管理接口拒绝访问。

### 运行测试与代码检查
```bash
# 运行 Go vet/单测、TypeScript 类型检查、Biome 格式/规范检查与前端单测
make test

# 仅格式化并检查前端代码
cd frontend && npm run format
```

---

## 环境变量配置（生产服务器 `/opt/observatory/.env`）

| 变量名 | 必填 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `HOST` | 否 | `127.0.0.1` | Go 后端监听地址，Docker Compose 中设为 `0.0.0.0` |
| `PORT` | 否 | `8080` | Go 后端监听端口 |
| `DATA_DIR` | 否 | `../data` | SQLite 数据库文件目录（`observatory.db`） |
| `CONTENT_DIR` | 否 | `../content` | Markdown 笔记、作品集与 `site.json` 目录 |
| `POLL_INTERVAL_MINUTES` | 否 | `60` | 交易时段（工作日 08:00–16:00 CST）后台巡检 QDII 限购间隔（分钟），非交易时段自动降频至 3 小时 |
| `SERVER_BANDWIDTH_LIMIT_MBPS` | 否 | `200` | 后台「服务器监控」公网带宽进度条上限参考值（Mbps） |
| `PUBLIC_BASE_URL` | 推荐 | 自动推导 | 站点公网地址（如 `https://your-domain.com`），用于 Google OAuth 回调与异动邮件/退订链接 |
| `SMTP_HOST` | 开启订阅 | — | 标准 SMTP 服务器地址（如 `smtp.qq.com` / `smtp.163.com` / `smtp.gmail.com`） |
| `SMTP_PORT` | 否 | `465` | SMTP 端口（`465` 为隐式 TLS，其他端口自动协商 STARTTLS） |
| `SMTP_USERNAME` | 开启订阅 | — | SMTP 登录账号 |
| `SMTP_PASSWORD` | 开启订阅 | — | SMTP 授权码或应用专用密码 |
| `SMTP_FROM` | 否 | `SMTP_USERNAME` | 发件人邮箱地址 |
| `SMTP_FROM_NAME` | 否 | `场外美股基金限购监控` | 发件人显示名称 |
| `GOOGLE_CLIENT_ID` | 开启登录 | — | Google Cloud OAuth 2.0 Web Client ID |
| `GOOGLE_CLIENT_SECRET` | 开启登录 | — | Google Cloud OAuth 2.0 Client Secret |
| `ALLOWED_GOOGLE_EMAILS` | 开启登录 | — | 允许进入 `/admin` 的 Gmail 白名单（英文逗号分隔） |
| `SESSION_SECRET` | 推荐 | 自动派生 | HMAC-SHA256 会话签名密钥（建议 `openssl rand -hex 32`） |
| `ADMIN_SECRET` | 否 | — | 可选的备用管理口令；仅需 Google 登录时留空或删除 |

> Google Cloud Console 回调 URI 填写：`https://<your-domain>/api/auth/google/callback`

---

## 零编译发布与部署工作流

本项目默认在**本地交叉编译** `./release/`（`.gitignore` 忽略、二进制不入 Git 历史），再通过 SSH 压缩流直传服务器原子热替换，兼顾 Git 仓库轻量纯净与 2核2G 服务器零编译零 OOM：

```bash
# 本地编译 Linux x86_64 产物（生成本地 ./release/，不入 Git）
make build-linux

# 一键全流程发版：门禁校验 -> 全量单测 -> 本地交叉编译 -> 纯源码推送 GitHub -> SSH 原子热更新 -> 公网 HTTPS 冒烟验收
make deploy MSG="feat: your update summary"

# 随时检查线上服务健康与核心接口状态
make verify-prod
```

部署时仅在首次安装初始化内容目录，后续更新保留线上内容、数据库和配置。首次在新服务器部署的完整步骤（Nginx、Let's Encrypt HTTPS、systemd 与 Docker 方案）请参阅 [DEPLOY.md](./DEPLOY.md)。

---

## 开源协议

MIT
