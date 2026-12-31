<div align="center">

# Aether Observatory · 靠谱档案

**为 2核2G 服务器打造的全栈个人空间与跨市场投研观测台**

[![Online Demo](https://img.shields.io/badge/在线体验-kaopu.yellven.top-0EA5E9?style=flat-square&logo=googlechrome&logoColor=white)](https://kaopu.yellven.top)
[![Go](https://img.shields.io/badge/Go-1.24%2B%20零CGO-00ADD8?style=flat-square&logo=go&logoColor=white)](https://go.dev/)
[![React](https://img.shields.io/badge/React-18%20%2B%20Vite%206-111111?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev/)
[![SQLite](https://img.shields.io/badge/SQLite-纯Go%20WAL-0F172A?style=flat-square&logo=sqlite&logoColor=white)](https://pkg.go.dev/modernc.org/sqlite)
[![TailwindCSS](https://img.shields.io/badge/Tailwind-v4-09090B?style=flat-square&logo=tailwindcss&logoColor=38BDF8)](https://tailwindcss.com/)
[![Memory](https://img.shields.io/badge/2核2G常驻内存-~40MB%20RSS-16A34A?style=flat-square)](#2核2g-低内存实测表现)
[![License](https://img.shields.io/badge/License-MIT-F59E0B?style=flat-square)](#开源协议)

<p>
  <a href="#功能全景">功能全景</a> •
  <a href="#主题系统与性能工程">主题与性能</a> •
  <a href="#系统架构">系统架构</a> •
  <a href="#快速开始">快速开始</a> •
  <a href="#环境变量配置">环境变量</a> •
  <a href="#部署与零编译发版">部署发布</a> •
  <a href="#目录结构">目录结构</a>
</p>

</div>

---

> **Aether Observatory（靠谱档案）** 是一套前后端分离、极简依赖的个人网站与多市场投研数据观测系统。
> 它集成了 **QDII 场外基金限购雷达、跨市场宏观量化看板、宽基 ETF 资金追踪、个股 13F / 产业链 / 财报 X 光机、三维知识星图、创意实验工坊、互动矢量桌宠与隐藏式 CMS 运维后台**，同时将整套线上服务（Nginx + Go + SQLite）的常驻内存压低至 **~40 MB**。

### 为什么这样设计？

| 设计维度 | 实现方式 | 收益 |
| :--- | :--- | :--- |
| **极致轻量（2C2G 友好）** | Go 1.24 零 CGO 单文件 + 纯 Go SQLite（WAL）+ Nginx 预压缩托管 | 全栈常驻内存 **~40 MB**，单机稳定运行无 OOM |
| **零臃肿第三方依赖** | 后端仅 4 个直接依赖；前端 6 个运行时依赖，图谱 / K 线 / 3D 地球 / 热力图 / 桌宠全部自研 | 首页首屏 JS 仅 **~84 KB gzip**，长期维护可控 |
| **高质感光学与动效** | 4 套全语义皮肤（液态玻璃虫洞 / 虚空虫洞 / 曜石黑 / 青瓷晨雾）+ WebGL / Canvas 渲染 | 全站暗亮色自洽，兼顾氛围沉浸与长文阅读 |
| **零编译原子发版** | 本地交叉编译 `linux/amd64` 静态单文件，SSH 压缩流热更新 + 自动 HTTPS 冒烟验收 | Git 仓库纯源码、服务器零编译、15 秒安全上线 |

---

## 功能全景

### 站点导航与核心模块

| 频道 / 路由 | 模块名称 | 核心能力简介 |
| :--- | :--- | :--- |
| `/` | **首页工作台** | 个人档案、WebGL / 星云动态背景、核心投研信号与创作速览 |
| `/funds` | **QDII 限购雷达** | 纳指 100 & 标普 500 场外基金代销/直销限额追踪、异动时间线与定时汇总邮件订阅 |
| `/radar` | **市场雷达** | 牛熊矩阵、双动量低波回测、股债利差、红利通道、美联储利率周期、情绪温度计与三市场热力图 |
| `/etf` | **汪汪队 ETF 跟踪器** | 24 只 A 股核心宽基 ETF 同时点放量倍数、主动净买入、上交所历史份额回补与加仓指数 |
| `/stocks` | **个股研报台** | SEC 13F 十大顶级机构持仓、4 条跨市场产业链拓扑 & 财报日历、三市场财报 X 光机与反向 DCF |
| `/notes` | **笔记与知识星图** | Canvas 2D 三维透视主题星团知识图谱 + Markdown 目录、阅读进度与阅读/点赞统计 |
| `/projects` | **开源作品集** | 独立开发项目与实验作品归档，支持 3D 视差卡片与详尽说明 |
| `/intel` | **每日情报** | 科技开源、AI 前沿与财经重磅早报，支持近 14 天回看、已读筛选与本地稍后阅读 |
| `/lab` | **观测站实验室** | 3D 全球访客星球 & SSE 同频脉冲、纳指时光机、液态玻璃工坊、K 线双盲实盘训练营 |
| `/changelog` | **3D 虫洞改动日志** | WebGL 体积时空虫洞时间线，区分里程碑 / 大改动 / 小改动，随代码自动幂等同步 |
| `/admin` | **隐藏式管理后台** | Google OAuth 2.0 邮箱白名单保护，覆盖内容 CMS、数据调度、订阅、访客与服务器实时监控 |

---

### 1. 投研观测台

- **美股场外 QDII 限购监控雷达（`/funds`）**
  - 每日自动扫描全市场跟踪**纳斯达克 100**（含纳斯达克科技联接）与**标普 500**的场外 QDII 基金，并同步基金公司直销单日限额；默认聚焦国内人民币可交易份额（支持一键切换美元及全市场池）。
  - 纯只读公开看板展示**代销限额、直销限额、年化跟踪误差与申购费率**，支持按标的 / 申购状态 / 份额类别 / 最低单日额度 / 关键词 / 浏览器本地关注筛选排序；展开可查看完整基金概况与历史限购变化节点。
  - 后台采用 **3 路低并发 + 150–350ms 随机抖动 + 403/429 熔断退避 + 分时段智能巡检**（交易时段每 60 分钟，夜间及周末每 3 小时）。
  - **邮箱订阅与窗口净变化折叠推送**：经 6 位邮箱验证码订阅后，系统按 **北京时间每日 09:30 / 14:30** 两个汇总窗口自动折叠同一基金同一渠道的窗口净变化（自动剔除来回恢复的噪声事件），合并生成 HTML 邮件异步发送，并内置二步确认防误触退订页。
- **跨市场宏观量化观测台 · 市场雷达（`/radar`）**
  - 内置 7 大观测模块，支持 60 秒全站防刷冷却的盘中实时行情刷新：
    1. **市场状态矩阵**：覆盖 A 股、30 年国债期货、恒生科技、美股与沪金主力 9 大基准，计算三因子牛/震荡/熊状态、四项压力体检（0–4 级）与 52 周区间轨道；
    2. **双动量低波轮动驾驶舱**：服务端基于后复权日线运行 T+1 模拟回测、波动率目标动态仓位（搭配国债 ETF）与 QDII 溢价风控拦截；
    3. **风格温度计 & 股债收益差**：创业板指 ÷ 中证红利近十年分位温度条、沪深 300 全收益 × 二级债归一化叠加面积图；
    4. **红利指数长期通道**：中证红利全收益（H00922）线性回归中轨 ± 1.5σ 交互式通道；
    5. **美联储近十年利率周期**：纽约联储官方源 + FRED 兜底，呈现阶梯利率曲线与未来 FOMC 议息倒计时；
    6. **全市场情绪、市场宽度与三市场热力图**：0–100 综合情绪温度计、全市场中位数与沪深 300 背离研判、涨跌停统计、自研 Squarified 交互热力图（A 股申万 31 行业 / 港股科技 / 美股权重）以及近 120 日站上 20/60/年线比例宽度曲线。
- **汪汪队 ETF 跟踪器（`/etf`）**
  - 聚焦 24 只 A 股核心宽基 ETF（20 只汇金持仓重点关注 + 4 只科创 50 / 中证 A500 扩展观察），提供「今日国家队上班了吗」信号研判、合计成交额、同时点放量倍数、主动净买入、规模加权涨跌与 10 列分组明细宽表（含近 30 日微型柱图）。
  - 盘中按 48 个 5 分钟历史成交占比曲线做同时点对齐，收盘自动重算 20 日均额与尾盘（14:30–15:00）占比，并接入上交所官方日份额接口回补历史份额，绘制每日份额变化与链式加仓指数趋势图。
- **个股研报台（`/stocks`）**
  - **美股大佬 13F 持仓透视（`?tab=13f`）**：直连 SEC EDGAR 公开数据，追踪巴菲特、段永平、李录、高瓴、桥水、柏基、木头姐、大卫·泰珀、阿克曼与霍华德·马克斯 10 家机构最新季报；自动合并分账户、区分正股与期权、识别新建/加减/清仓并生成跨机构「大佬共识重仓榜」。
  - **跨市场产业链传导地图 & 核心财报日历（`?tab=chain`）**：AI 算力与光通信、端侧果链、智能驾驶与机器人、黄金与全球资源 4 条产业链三列 SVG 拓扑图，串联海外龙头、港股中游与 A 股映射标的，支持 1/5/20 日强弱背离研判与 16 家海内外核心白马财报日历。
  - **个股财报 X 光机、反向 DCF 沙盒与同行横评（`?tab=xray`）**：A/H/US 三市场统一搜索与 12 小时 SQLite LRU 缓存 + 单飞限流；输出 10 项财务排雷红绿灯、近期业绩追踪（近 8 季/期白话诊断与双视角走势）、近 8 年核心财务指标趋势、近 3 年周线 PE 估值河流图、可调折现率/终值倍数的交互式反向 DCF 沙盒（含 3×3 敏感性矩阵）与最多 3 只标的同行对比，且与 13F / 产业链 / 雷达热力图一键联动。

### 2. 创作空间与三维知识星图

- **星空知识图谱与 Markdown 笔记（`/notes`）**：纯 Canvas 2D 三维透视主题星团图谱，支持自由环绕俯仰、景深排序、标题避让、三维多跳弹簧连带拖拽、摘要浮卡锁定与分类/标签双向联动；笔记详情支持自动目录（TOC）、阅读进度条、双链关联与阅读/点赞统计。
- **开源作品归档（`/projects`）**：展示独立构建的工具与交互作品集，支持 Markdown 详情与热加载更新。
- **3D 时空虫洞改动日志（`/changelog`）**：基于 WebGL 体积虫洞渲染与冰白等离子时间脊线，支持滚轮、拖拽、键盘与点击节点前进浏览；随二进制嵌入的 `entries.json` 在服务启动时自动幂等同步。

### 3. 实验室工作台与全站互动体验

- **实验室工作台（`/lab`）**
  - **3D 全球访客点阵星球（`?tab=globe`）**：零依赖 Canvas 2D 球面点阵地球，展示脱敏聚合后的全球访客城市与大圆飞弧；全站接入轻量 Go 内存 SSE 同频中心（`/api/presence/stream`，256 并发上限，< 1 MB 内存），支持顶栏在线同频胶囊与跨访客「星光脉冲（Ping）」全屏涟漪。
  - **纳指时光机（`?tab=ndx`）**：内置 2010 年至今纳斯达克 100 历史曲线与大事件锚点，后端每 6 小时自动同步最新收盘点位与美元兑人民币汇率（东方财富主源 + FRED 兜底），支持一次性投入/定投双模式测算与纯 Canvas 2× 高清 PNG 分享卡片导出。
  - **iOS 27 液态玻璃调参工坊（`?tab=glass`）**：实时调节折射强度、倒角、圆角、模糊度、饱和度与指针高光，支持背景切换/本地图片预览，一键复制自包含 CSS + SVG Filter 代码。
  - **K 线双盲实盘训练营（`?tab=kline`）**：覆盖 A/H/US 36 只代表性标的的前复权日线题库，起手归一化至 100 点并隐藏代码与日期，支持高帧率 Canvas 蜡烛图、MA5/20/60 均线、本地零延迟流畅步进与服务端锁仓防作弊结算、超额 Alpha 复盘榜及 2× 战绩海报导出。
- **全站双角色矢量互动桌宠**
  - 内置 **Astro-Bot**（星蓝裂甲高达三阶形态循环与逐部件机械变形动画，支持巡逻、打招呼、推进器喷火起飞）与 **路飞**（海贼王三阶 60FPS 赛璐璐矢量动画、七种拳法与全屏天气技能特效），可右键一键切换角色、点播动作、关闭气泡或收起至休眠舱；待机零帧率休眠，自动遵循系统减弱动态设置。
- **全站隐藏极客终端**
  - 任意前台页面按 `` ` `` 键、点击页脚 `>_` 或右键桌宠呼出，支持 `help`、`whoami`、`neofetch`（实时脱敏公开服务器摘要）、`theme`、`pet`、`ping`、`ls`、`open`、历史记录与 Tab 补全。

### 4. 隐藏式内容管理与运维后台（`/admin`）

前台零公开入口，普通访客自动隐藏编辑控件；采用独立全宽工作台 + 左侧分组导航（桌面折叠记忆 + 移动端抽屉 + `?tab=` 状态保持），由纯 Go 标准库实现的 **Google OAuth 2.0 邮箱白名单**（或可选 `ADMIN_SECRET`）与 Origin 校验共同保护：

<details>
<summary><b>展开查看 11 个后台管理模块清单</b></summary>

- **内容管理（4 项）**
  - **笔记管理**：在线分栏 Markdown 编辑、slug 冲突保护、元数据与阅读点赞观测
  - **作品管理**：作品集在线维护与排序
  - **个人资料与站点配置**：可视化编辑 `site.json`（品牌、简介、经历与首页板块标题），实时热生效
  - **改动日志**：在线新增、编辑、软删除 3D 虫洞时间线节点
- **数据与监控（7 项）**
  - **QDII 基金池**：全市场基金目录、私有备注、冷却期手动同步与状态维护
  - **市场雷达管理**：7 大模块显隐排序、数据源健康状态、同步日志、标的池/双动量参数/FOMC 日程维护
  - **个股与训练管理**：10 家 13F 机构与产业链同步调度、X 光机 SQLite 缓存观测与清理、K 线题库同步与战绩榜审核
  - **汪汪队 ETF 跟踪器管理**：ETF 名单、阈值配置、份额回补与缓存清理
  - **订阅管理**：SMTP 状态检查、订阅检索、范围/关注代码修改、启停推送与测试邮件发送
  - **访客记录**：PV/UV 统计、双源异步 GeoIP 归属地缓存、按 IP 时间线下钻与明细滚动清理
  - **服务器实时监控**：零依赖直读 Linux `/proc` 与 `statfs`，提供公网带宽、CPU/负载、内存/Swap、磁盘、近 3 分钟趋势及 Go/SQLite 状态

</details>

---

## 主题系统与性能工程

### 4 套全语义皮肤实时切换

支持顶部预览面板、移动端抽屉、页脚色块及 `Alt+T` 快捷循环切换，内置首屏内联脚本防闪烁持久化：

| 皮肤名称 | ID | 模式 | 视觉与动效特色 |
| :--- | :--- | :--- | :--- |
| **时空虫洞**（默认） | `wormhole` | 暗色 | Web Worker 异步深空星云隧道 + iOS 27 光学折射液态玻璃；支持切换沉浸/阅读模式、调节星云亮度（10%–100%）与卡片透明度（10%–95%） |
| **虚空虫洞** | `wormhole-void` | 暗色 | 承袭液态玻璃与冰蓝琥珀流光，去除星云底图改为纯黑虚空，画面更锐利且零星云渲染开销 |
| **曜石黑** | `obsidian` | 暗色 | 极简画廊单色体系 + 首页自研 WebGL GLSL 自适应等高线流体画布（鼠标重力透镜与涟漪） |
| **青瓷晨雾** | `porcelain` | 亮色 | 清透日间建筑钴蓝体系 + 同源 WebGL GLSL 等高线画布实时平滑变色 |

### 全链路加载优化与 2核2G 实测表现

- **极速渲染链路**：HTML 首屏并行预载 `/api/bootstrap` 与主脚本；导航悬停/聚焦及子路由直达时并发预取路由分包与接口数据（自动尊重省流模式）；客户端 `localStorage` SWR 秒开缓存配合服务端预编码内存快照 + 弱 `ETag` / `304 Not Modified` 零体积条件刷新。

#### 2核2G 低内存实测表现

| 观测指标 | 实测数据 | 说明 |
| :--- | :--- | :--- |
| **Go 后端常驻内存** | **~20 MB RSS** | 含纯 Go SQLite、全业务后台定时协程、SSE 同频中心与原生 Linux 系统监控 |
| **Nginx 常驻内存** | **~19 MB RSS** | HTTP/2 + `gzip_static` 最高等级预压缩直出 + Keepalive 反向代理 |
| **后端 Linux 二进制体积** | **~14–16 MB** | `CGO_ENABLED=0` 静态链接单文件，目标服务器零运行时依赖 |
| **首页首屏 JS 体积** | **~84 KB gzip** | 路由级代码分割，Funds / Radar / ETF / Stocks / Notes / Lab / Admin 按需加载 |
| **首屏与看板网络请求** | **1 次 `/api/bootstrap` + `ETag 304`** | 后端内存快照直出 + 弱 ETag 协商 + 前端 SWR 本地即时呈现 |

---

## 系统架构

```mermaid
flowchart LR
    Browser["访客浏览器<br/>React 18 SPA · WebGL / Canvas · SWR 缓存"]

    subgraph Server["2核2G Linux 服务器（总常驻内存 ~40 MB）"]
        Nginx["Nginx (~19 MB)<br/>HTTP/2 · TLS · gzip_static<br/>静态资源托管 + /api 反向代理"]

        subgraph Backend["Go 单文件后端（~20 MB，零 CGO）"]
            API["chi REST & SSE 路由<br/>bootstrap · funds · radar · etf · stocks<br/>kline · ndx · notes · changelog · presence · admin"]
            Sched["后台调度协程组<br/>QDII 巡检 · 宏观雷达 · ETF 对齐<br/>13F/产业链 · NDX/K线 · 09:30/14:30 邮件汇总"]
            Ops["原生运维与同频<br/>Linux /proc 监控 · 访客 GeoIP · 内存 SSE Hub"]
            Guard["防风控与缓存层<br/>singleflight 单飞 · 有界 LRU · 限流熔断"]
            SQLite["纯 Go SQLite (WAL)<br/>data/observatory.db"]
            Content["热加载内容与日志<br/>content/ · 嵌入式 entries.json"]
        end
    end

    Market["市场与公开数据源<br/>东方财富 · 上交所 · SEC EDGAR · NY Fed / FRED"]
    SMTP["外部 SMTP 邮件服务"]
    GeoIP["GeoIP 归属地双源<br/>ip-api.com / ipwho.is"]
    Google["Google OAuth 2.0"]

    Browser -->|HTTPS HTTP/2| Nginx
    Nginx -->|frontend/dist| Browser
    Nginx -->|/api/*| API
    API --> Guard
    API --> SQLite
    API --> Content
    API --> Ops
    Sched --> Guard
    Sched --> SQLite
    Sched -.->|窗口折叠汇总邮件| SMTP
    Guard --> Market
    Ops --> SQLite
    Ops -.->|新 IP 异步解析| GeoIP
    API -.->|管理员登录| Google
```

### 技术栈一览

| 层级 | 核心技术 |
| :--- | :--- |
| **后端** | Go `1.24+`、`chi/v5`、`golang.org/x/sync`（singleflight）、`gopkg.in/yaml.v3`、标准库 SMTP / OAuth / Linux `/proc` |
| **存储** | `modernc.org/sqlite`（零 CGO 纯 Go SQLite，单写者 WAL 模式）+ 本地文件系统 Markdown / JSON 热加载 |
| **前端** | React 18、TypeScript 5、Vite 6、Tailwind CSS v4、React Router v7、`react-markdown`、`lucide-react` |
| **图形与交互** | 原生 WebGL GLSL 着色器、Web Worker、HTML5 Canvas 2D、SVG 光学滤镜与矢量动画引擎 |
| **代码质量与部署** | Biome、TypeScript `tsc --noEmit`、Node 原生测试套件、`go test -race`、Nginx、systemd、Docker Compose |

---

## 快速开始

### 环境要求

- **Go** `1.24+`
- **Node.js** `20+` & `npm`

### 本地开发运行

```bash
# 1. 克隆仓库
git clone https://github.com/cilibala-ops/AI-Web.git
cd AI-Web

# 2. 安装前端依赖
cd frontend && npm install && cd ..

# 3. 一键并行启动 Go 后端 (:8080) 与 Vite 前端 (:5173)
make dev
```

打开浏览器访问 `http://localhost:5173` 即可预览。

> **管理后台说明**：在所有环境下，管理接口均需配置 Google OAuth 2.0 白名单或 `ADMIN_SECRET`。两者均未配置时，前台所有功能仍可正常浏览，后台写接口保持关闭拒绝访问。

### 常用 Makefile 命令

| 命令 | 作用说明 |
| :--- | :--- |
| `make dev` | 并行启动本地 Go 后端（`:8080`）与 Vite 前端（`:5173`） |
| `make dev-backend` / `make dev-frontend` | 单独启动后端或前端开发服务 |
| `make test` | 运行 `go vet`、`go test`、`tsc --noEmit`、Biome 规范检查与全部前端单元测试 |
| `make build-local` | 本地构建当前平台的前后端产物 |
| `make build-linux` | 本地零 CGO 交叉编译 `linux/amd64` 静态单文件与前端预压缩产物至 `./release/` |
| `make build-linux-arm64` | 本地交叉编译 `linux/arm64`（适用于 ARM 云服务器） |
| `make deploy MSG="..."` | 一键全流程发版（门禁校验 → 单测 → 交叉编译 → 推送源码 → SSH 原子热更新 → 线上验收） |
| `make verify-prod` | 对生产站点执行公网 HTTPS 冒烟与核心只读接口不变量验收 |
| `make clean` | 清理本地 `./release/`、`frontend/dist` 与临时二进制产物 |

---

## 环境变量配置

生产环境由 systemd 从 `/opt/observatory/.env` 加载（或通过 Docker Compose 注入）：

| 变量名 | 必填 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `HOST` | 否 | `127.0.0.1` | Go 后端监听地址，Docker Compose 中设为 `0.0.0.0` |
| `PORT` | 否 | `8080` | Go 后端监听端口 |
| `DATA_DIR` | 否 | `../data` | SQLite 数据库文件目录（生成 `observatory.db`） |
| `CONTENT_DIR` | 否 | `../content` | Markdown 笔记、作品集与 `site.json` 目录 |
| `POLL_INTERVAL_MINUTES` | 否 | `60` | 交易时段（工作日 08:00–16:00 CST）QDII 限购巡检间隔（分钟），非交易时段自动降频至 3 小时 |
| `INTEL_LLM_BASE_URL` | 否 | — | 早报模型服务地址，含版本路径（如 `/v1`），后台配置优先 |
| `INTEL_LLM_MODEL` | 否 | — | 早报摘要与标题翻译使用的模型名称 |
| `INTEL_LLM_API_KEY` | 否 | — | 早报模型服务密钥，配置不全时使用规则摘要 |
| `SERVER_BANDWIDTH_LIMIT_MBPS` | 否 | `200` | 后台「服务器监控」公网带宽进度条上限参考值（Mbps） |
| `PUBLIC_BASE_URL` | 推荐 | 自动推导 | 站点公网 HTTPS 地址（如 `https://your-domain.com`），用于 OAuth 回调与订阅/退订链接 |
| `GOOGLE_CLIENT_ID` | 开启登录 | — | Google Cloud OAuth 2.0 Web Client ID |
| `GOOGLE_CLIENT_SECRET` | 开启登录 | — | Google Cloud OAuth 2.0 Client Secret |
| `ALLOWED_GOOGLE_EMAILS` | 开启登录 | — | 允许访问 `/admin` 的 Gmail 白名单（英文逗号分隔） |
| `SESSION_SECRET` | 推荐 | 自动派生 | HMAC-SHA256 会话签名密钥（建议执行 `openssl rand -hex 32` 生成） |
| `ADMIN_SECRET` | 否 | — | 可选的备用管理口令；仅使用 Google 登录时建议留空或移除 |
| `SMTP_HOST` | 开启订阅 | — | 标准 SMTP 服务器地址（如 `smtp.qq.com` / `smtp.163.com` / `smtp.gmail.com`） |
| `SMTP_PORT` | 否 | `465` | SMTP 端口（`465` 为隐式 TLS，其他端口自动协商 STARTTLS） |
| `SMTP_USERNAME` | 开启订阅 | — | SMTP 登录账号 |
| `SMTP_PASSWORD` | 开启订阅 | — | SMTP 授权码或应用专用密码 |
| `SMTP_FROM` | 否 | `SMTP_USERNAME` | 发件人邮箱地址（自定义地址需具备代发权限） |
| `SMTP_FROM_NAME` | 否 | `场外美股基金限购监控` | 发件人显示名称 |

> Google Cloud Console 授权重定向 URI 请填写：`https://<your-domain>/api/auth/google/callback`

---

## 部署与零编译发版

### 方式一：本地交叉编译 + SSH 原子热更新（推荐）

本地交叉编译 `./release/`（已由 `.gitignore` 忽略、不污染 Git 历史），通过 SSH 压缩流直传 2核2G 服务器原子替换，自动保留线上 SQLite 数据库、`.env` 配置与在线编辑的内容目录：

```bash
# 仅构建 Linux x86_64 发布包
make build-linux

# 完整发版流水线（门禁检查 -> 全量测试 -> 本地交叉编译 -> 推送 Git -> SSH 热替换 -> HTTPS 冒烟验收）
make deploy MSG="feat: describe your update"
```

### 方式二：Docker Compose 一键部署

```bash
cd deploy
ADMIN_SECRET="请替换为强口令" docker compose up -d --build
```

> 容器编排已显式配置内存上限：`frontend` 64 MB、`backend` 192 MB。首次建站配置（Nginx、Let's Encrypt HTTPS、systemd 托管与 SQLite 定时备份）请查阅完整部署手册 [DEPLOY.md](./DEPLOY.md)。

---

## 目录结构

```text
.
├── backend/                     # Go 独立后端（零 CGO + modernc.org/sqlite WAL）
│   ├── cmd/server/main.go       # 服务入口、配置加载、调度启动与优雅退出
│   └── internal/
│       ├── api/                 # REST & SSE 路由、预编码快照缓存与业务 Handler
│       ├── auth/                # Google OAuth 2.0 + 邮箱白名单 + HMAC Cookie 会话
│       ├── cache/               # 带绝对过期时间的轻量级进程内有界 LRU 泛型缓存
│       ├── changelog/           # 嵌入式发版改动日志（entries.json）启动幂等同步与 CRUD
│       ├── config/              # site.json 热加载与持久化
│       ├── content/             # Markdown 解析、TOC 提取、知识图谱构建与安全写入
│       ├── db/                  # SQLite WAL 初始化、建表迁移与默认 QDII 基金种子
│       ├── intel/               # 每日情报早报（来源采集、限量排序、摘要与 14 天归档）
│       ├── etf/                 # 汪汪队宽基 ETF 追踪（同时点对齐、主动净买入与份额回补）
│       ├── funds/               # 东方财富采集、限购状态归一化、巡检与窗口折叠邮件订阅
│       ├── kline/               # K 线双盲实盘训练营题库同步、服务端锁仓推进与战绩榜
│       ├── mailer/              # 零依赖标准库 SMTP 发信模块（465 TLS / 587 STARTTLS）
│       ├── ndx/                 # 纳斯达克 100 收盘点位与美元汇率定时同步（双源容灾）
│       ├── presence/            # 纯内存 SSE 实时同频中心与星光脉冲广播
│       ├── radar/               # 市场雷达 7 大宏观与情绪量化观测模块（计算与调度）
│       ├── stocks/              # 个股研报台（SEC 13F、跨市场产业链、财报 X 光机缓存）
│       ├── sysmon/              # 零依赖 Linux /proc & statfs 服务器实时监控采集器
│       └── visitors/            # 访客记录（30s 去重、双源异步 GeoIP 与坐标聚合地球）
├── frontend/                    # React 18 + Vite 6 + Tailwind CSS v4 独立前端
│   ├── src/
│   │   ├── components/          # 布局、主题切换、WebGL 画布、图谱、投研组件、桌宠、终端与后台面板
│   │   ├── lib/                 # api.ts（SWR + 缓存）、分域 Api/Types、routePrefetch、theme、presence
│   │   └── pages/               # Home / Funds / Radar / Etf / Stocks / Notes / Projects / Lab / Changelog / Admin
│   ├── biome.json               # 前端格式化与静态规范配置
│   └── tests/                   # 15 套前端路由、逻辑、主题与性能等价单测
├── content/                     # 站点配置与 Markdown 内容目录（后端热加载）
│   ├── site.json
│   ├── notes/
│   └── projects/
├── deploy/                      # Nginx、systemd、Docker Compose、原子热更新与线上验收脚本
├── AGENTS.md                    # 工程规范总索引与全局红线
├── .agents/                     # 分域工程规范与自动发布 Skill
├── Makefile                     # dev / test / build-linux / deploy / verify-prod
└── DEPLOY.md                    # 2核2G 服务器完整部署与运维手册
```

---

## 测试与工程质量

```bash
# 运行完整自动化门禁（Go vet + 单测 + TypeScript 类型检查 + Biome 检查 + 前端单测）
make test

# 额外运行 Go 并发竞态检测（推荐在修改协程、缓存、SSE 或调度器后执行）
cd backend && go test -race ./...

# 格式化并自动修复前端代码风格
cd frontend && npm run format
```

关于本项目的分层架构、中文界面规范、安全与 2C2G 底线及发版门禁，详见 [AGENTS.md](./AGENTS.md)。

---

## 免责声明

本项目展示的基金限购信息、宏观量化指标、历史回测曲线、13F 机构持仓与财务透视数据均来自公开数据源与程序化整理，**仅供技术研究、学习交流与个人数据观测使用，不构成任何形式的投资建议或交易依据**。

---

## 开源协议

本项目基于 [MIT License](https://opensource.org/licenses/MIT) 协议开源。
