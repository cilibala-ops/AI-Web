---
title: 多智能体编程实战：如何用 Gemini 统筹驾驭 Codex（GPT）与 Claude
date: 2026-12-24
category: 工程架构
tags:
  - AI Engineering
  - Multi-Agent
  - Codex
  - Claude
  - 工程实践
summary: 系统梳理在 Google Antigravity 中以 Gemini 作为架构总监与最终质检门禁，协同调度 OpenAI Codex（GPT）与 Anthropic Claude 的主流工程方案；深度拆解全局 Skill 直调非交互 CLI、平台原生 Orchestrator/Subagent、MCP 桥接、桌面会话队列与多模型插件面板的底层机制、真实踩坑、优缺点对比矩阵与最终推荐选型。
related:
  - personal-digital-garden-workflow
  - changelog-loading-performance-optimization
  - lightweight-2c2g-go-react-architecture
featured: true
---

## 为什么需要「多模型主从协同」而不是单模型打天下？

在真实的中大型工程里，把所有事情都塞给同一个模型往往既慢又贵，还容易出现“自己写的代码自己看不出盲区”的同源幻觉。不同前沿模型的能力长板其实天然互补：

- **Gemini（Neon / Carbon）**：具备百万级超长上下文全局视野、极快的全仓检索速度与多模态理解能力，最适合坐镇主对话，扮演**总架构师（Lead Architect）+ 需求对齐者 + 最终质检门禁（Quality Gatekeeper）**；
- **OpenAI Codex（GPT）**：在边界明确的多文件深水区重构、后端并发与边界条件修补、高密度表格驱动单测编写，以及“鸡蛋里挑骨头”式的独立代码审计（Second-Opinion Review）上非常扎实，而且可以直接复用本地已登录的 ChatGPT 桌面端订阅额度；
- **Anthropic Claude（Opus / Sonnet & Claude Code）**：在复杂前端交互手感、代码结构品味与局部疑难推理上表现细腻，但在聚合平台内通常受限于更严格的第三方模型 5 小时窗口配额，不适合拿来跑海量文件的盲搜探路。

把它们组合起来的黄金法则是十二个字：**主权归一，算力分包，结果必验**——永远只让主智能体（Gemini）持有完整上下文、生产运维权限与最终合入权；把边界清晰的编码或审计子任务分包给 Codex 或 Claude；并在任何代码落盘后强制由主智能体逐行审查 `git diff` 与独立跑通测试。

---

## 一、Gemini 驾驭 Codex（GPT）的四种方式拆解

### 1. 全局 Skill + Rules 直调 `codex exec`（异步后台工兵模式）

这是目前实战中最稳、零第三方依赖的主力方案。核心思路不是去操控桌面聊天窗口，而是把 `ChatGPT.app` 内置（或独立安装）的 `codex` CLI 挂载为主智能体随叫随到的**非交互沙箱工兵**。

#### 打通步骤

第一步，将桌面客户端自带的 CLI 软链进全局 `PATH`（该启动脚本原生支持符号链接解析，并直接共享桌面端已登录账号与 `~/.codex/` 会话存储）：

```bash
mkdir -p ~/.local/bin
ln -sf /Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex ~/.local/bin/codex
codex --version && codex login status
```

第二步，在全局目录 `~/.gemini/config/skills/codex/SKILL.md` 建立调度技能（对本机所有项目生效，且自动注册 `/codex` 斜杠命令），约定派单模板与强制质检卡点：

```markdown
---
name: codex
description: >-
  Orchestrates local OpenAI Codex CLI as an implementation worker or independent
  second-opinion code reviewer under architectural supervision and diff/test gatekeeping.
---

## 核心调度规范
1. 强制显式覆写沙箱与非交互策略：
   - 独立代码审查（只读）：`codex exec -s read-only -c 'approval_policy="never"'`
   - 受控代码修改（仅限工作区可写）：`codex exec -s workspace-write -c 'approval_policy="never"'`
2. 以后台异步任务启动，不阻塞主对话、不轮询，等待系统完成通知唤醒。
3. 强制验收门禁：任务结束后必须亲自检查 `git status`、`git diff` 并独立运行测试套件；
   若存在漏改或越界，直接小修或通过 `codex exec resume --last` 原线程打回返工。
```

第三步，在 `~/.gemini/config/rules/codex-orchestration.md` 写入一条轻量级 `always_on` 分工规则，明确：**快速问答、架构讨论、1～2 个文件的精准微调以及生产部署指令由主智能体直接完成；重度多文件施工与二次交叉审计自动派单给 Codex。**

- **优点**：零常驻内存开销；走异步后台任务**永不超时**（高推理强度跑 5～10 分钟也稳如磐石）；可在后台任务面板实时查看思考与改文件流；不加 `--ephemeral` 时完整会话自动落盘，随时能在 `ChatGPT.app` 历史记录中回看；本机 ChatGPT 额度与平台额度完全解耦。
- **缺点**：需要本机已安装并登录桌面客户端或 CLI；对主智能体开具“结构化施工单”的指令清晰度有要求。

### 2. MCP 桥接服务（`mcp_config.json` + 第三方 Bridge）

早期教程与演示视频里出镜率很高的做法：用一段 Node.js 或 Python MCP 包装脚本把 `codex` 封装成标准 MCP Server 注册进 `mcp_config.json`，让工具列表里多出一个 `mcp__codex` 工具。

- **优点**：工具列表可视化直观，形式上像调用原生子函数。
- **缺点（也是实战派纷纷弃用的原因）**：
  1. **官方新版已移除内置 `mcp-server` 子命令**，必须额外引入并维护第三方桥接脚本；
  2. **同步阻塞极易超时断连**：MCP 工具调用本质是请求-响应同步等待，当 GPT 开启 `high` 推理强度处理跨模块重构（动辄 3～9 分钟）时，极易撞上客户端工具调用超时阈值，导致连接断开、前功尽弃；
  3. 多一层常驻 Node/Python 桥接进程，日志流和增量状态不如原生后台任务透明。

### 3. 桌面 App 窗口与会话队列联动（`codex app` / `codex queue`）

很多人第一反应是：“能不能直接控制桌面上的 `ChatGPT.app` 窗口干活？”

由于桌面端基于 Electron 构建，没有暴露 macOS 原生 AppleScript 字典（`sdef`）或快捷指令接口。如果强行用系统辅助功能（Accessibility）模拟键鼠去点窗口，不仅会抢占你正在操作的鼠标焦点，还拿不到结构化的返回状态。

真正优雅的桌面端联动姿势其实有两种：
- **指定线程投递**：使用 `codex queue --thread <会话ID或名称> --message "..." --resume`，把任务直接塞进桌面端某个已有会话线程并继续执行；
- **后台执行、前台复盘**：直接用方式 1 的 `codex exec`（不带 `--ephemeral`），后台静默跑完并把结果回传给主智能体把关，同时会话自动出现在桌面 App 侧边栏里供你随时点开复盘。

### 4. 插件市场多模型聚合面板（如 `mumo` 插件）

通过插件市场安装多模型面板插件，在侧边栏拉起 GPT、Claude、Kimi 等模型做跨模型讨论或索要第二意见。

- **优点**：无需折腾本地 CLI，适合纯方案脑暴与多视角观点碰撞。
- **缺点**：通常存在地区可用性限制与独立服务订阅要求，且只适合“聊方案”，不像本地 `codex exec` 能在操作系统级沙箱里直接读写代码并跑通本地编译器和单测。

---

## 二、Gemini 驾驭 Claude 的三种方式拆解

### 1. 平台原生多智能体机制（Orchestrator / Subagents / Boost）

在 Antigravity 环境内，Claude Sonnet / Opus 本身就是一等公民，有三种原生协同形态：

- **Orchestrator（规划器 + 执行器自动交接）**：由顶级推理模型做前置规划与阶段性复盘，由执行模型落地具体编辑步骤，单对话内自动交接；
- **Subagents（`invoke_subagent` 并发子代理）**：主对话常驻 Gemini 保持百万上下文全局把控，按需派生独立上下文的子代理（可指定 `Workspace: "branch"` 或 `"share"` 做隔离修改，或用只读 `research` 子代理做模块排查）；
- **`/boost` 深度挑战流水线**：遇到高难度并发竞态或诡异回归 Bug 时，自动启动“首轮实现 → 独立挑战者尝试找茬击穿 → 修复复验 → 主控终审”的多轮对抗管线。

- **优点**：零外部配置、UI 原生集成、支持子代理面板实时观察与插话干预。
- **缺点**：共享平台订阅内的第三方模型窗口配额（例如第三方模型常见的 5 小时滚动限额）。如果把大量读文件探路的子代理全部切到第三方模型，很容易触发 `RESOURCE_EXHAUSTED` 冷却；因此**主控与广度探索应优先交给 Gemini，把好钢留在刀刃上**。

### 2. 全局 Skill 直调本地 Claude Code CLI（`claude -p` 无头工兵模式）

如果你单独拥有 Anthropic 账号或 API 配额并安装了本地 `claude` CLI（Claude Code），完全可以用与驾驭 Codex **一模一样的架构**把它纳入麾下：

```bash
# 只读独立审计：显式白名单限制仅允许读取与检索工具
claude -p "审计 internal/api 的鉴权、CORS 与并发安全隐患，按严重度列出文件与行号" \
  --allowedTools "Read,Grep,Glob"

# 受控施工：仅放行编辑与本地测试命令，输出结构化结果并保留 session_id 以便返工
claude -p "按以下规格重构并补齐单测：..." \
  --allowedTools "Read,Edit,Write,Grep,Glob,Bash(go test:*),Bash(npx tsc:*)" \
  --output-format json
```

当主智能体审查 `git diff` 发现边角瑕疵时，同样可以用 `claude -p "修正以下问题：..." --resume <session_id>` 原地打回继续改。

- **优点**：消耗独立的 Claude Code 额度，与当前 IDE 平台配额彻底解耦；同样走后台异步命令，无惧长耗时任务。
- **缺点**：需单独维护 Claude Code 登录态或 API 计费，注意用 `--allowedTools` 严格锁死工具白名单。

### 3. Git Worktree 物理隔离「双工兵互审 / 同题竞标」

面对改动面极广、容错率极低的核心重构时，可以把 Codex 与 Claude 同时派上场，但**绝不能让两个写工兵在同一个工作目录里同时改文件**：

1. 用 `codex exec --worktree` 或 `git worktree add ../repo-worker-a -b fix/plan-a` 开辟独立工作树；
2. **模式 A（异构交叉互审）**：工兵 A 负责在工作区完成多文件重构并跑通测试，工兵 B 以纯只读模式（`-s read-only`）对未提交的 Diff 执行独立挑刺（如 `codex review --uncommitted`），最后由 Gemini 汇总去伪存真并做终审微调；
3. **模式 B（同题双轨竞标）**：极难的视觉交互或算法优化，让 Codex 与 Claude 在各自独立的 Worktree 分支给出实现，由 Gemini 对比两份 Diff 的简洁度、性能指标与测试覆盖率，择优合入主分支。

---

## 三、全方案横向对比矩阵

| 协同方案 | 接入成本 | 长任务稳定性 | 额度解耦 | 代码直接落地能力 | 安全性与隔离度 | 综合推荐度 |
| --- | --- | --- | --- | --- | --- | --- |
| **全局 Skill + `codex exec` / `claude -p` 异步直调** | 低（1 个软链 + 1 份 `SKILL.md`） | **极高**（后台异步任务，永不超时） | **完全解耦**（复用各自独立订阅） | **强**（沙箱内直接改代码跑单测） | **高**（OS 沙箱 `-s` / 工具白名单硬约束） | **★★★★★（主力首选）** |
| **平台原生 Orchestrator / Subagents / `/boost`** | **零配置**（开箱即用） | 高（原生异步唤醒） | 共享平台套餐配额（第三方模型有窗口限额） | **强**（支持 `branch` / `share` 隔离工作区） | **高**（平台内置权限护栏） | **★★★★☆（原生首选）** |
| **MCP 桥接服务（`mcp_config.json`）** | 中（需额外装第三方桥接器） | **差**（长推理极易撞同步 Timeout 断连） | 解耦 | 中（超时后易留下半成品修改） | 中（取决于第三方包装脚本实现） | **★★☆☆☆（不推荐重活）** |
| **桌面 App 键鼠自动化模拟** | 高（需辅助功能权限与 UI 适配） | 差（弹窗/改版即失效，抢鼠标焦点） | 解耦 | 弱（难以拿到结构化退出码） | 低 | **★☆☆☆☆（应避免）** |
| **插件市场多模型面板（如 `mumo`）** | 低（一键添加卡片） | 中 | 独立插件订阅 | 弱（偏向对话会诊而非本地改码） | 高（不直接写本地盘） | **★★★☆☆（仅限脑暴）** |

---

## 四、实战踩过的四个真坑与防御铁律

把这套架构真正跑通在生产项目上，以下四个细节决定了它是“丝滑提效”还是“添乱返工”：

### 1. 非交互模式卡死在审批策略（`approval: on-request`）

本地桌面端默认配置往往是遇到终端命令请求人类确认（`on-request`）。但在非交互的 `codex exec` 模式下，没有 TUI 界面可供点击确认，任何需要审批的单测命令都会被立即自动拒绝。

- **解法**：调用时必须显式传入 `-c 'approval_policy="never"'`，同时**把安全边界交给操作系统级沙箱参数 `-s read-only` 或 `-s workspace-write`**——既不会卡死在无人点击的确认框，又能从内核层面锁死它绝不能越出当前仓库目录。

### 2. 警惕继承本地 `config.toml` 的过宽权限

很多开发者平时在自己电脑上把 `~/.codex/config.toml` 设成了 `sandbox_mode = "danger-full-access"`。如果主智能体裸调 `codex exec`，工兵就会直接继承全盘读写与网络权限。

- **铁律**：在 `SKILL.md` 里写死**每次调用必须显式带 `-s`**，并且在派单末尾附上硬性禁令：**严禁执行 `git commit`、`git push`、远程 SSH 登录或读取任何 `.env` 密钥文件**。所有版本提交与生产发布，必须且只能由主智能体在验收通过后亲自执行。

### 3. 离线沙箱与联网包管理的分工边界

`workspace-write` 沙箱为了安全默认阻断外部互联网连接。如果你让沙箱里的工兵去执行 `npm install` 或 `go get` 拉取新包，必然会因网络不通而报错。

- **正确流水线**：主智能体在派单前，先在外部完成依赖增删、版本升级与 `npm audit` 校验；确认 `node_modules` / 本地依赖缓存就绪后，再让沙箱工兵在纯离线确定性环境里专注改业务代码、补单测、跑 `npx tsc --noEmit` 与 `go test -race ./...`。

### 4. 绝不裸转模糊需求，绝不跳过 `git diff` 终审

外部工兵启动时是一张白纸，看不见你和主智能体前十轮聊出的隐性背景。如果只丢一句“帮我修一下后台的 Bug”，它极易过度重构或误伤其它特性。

- **主控派单标准动作**：主智能体必须先通读相关代码，开具一份包含**目标文件清单、精确行为变更、接口兼容约束、禁改范围与本地验证命令**的施工单；
- **主控终审标准动作**：工兵报喜绝不等于完工。主智能体必须亲自通读一遍 `git diff`——实战中工兵常会写出“逻辑大体正确，但在某个边缘分支把非致命告警改成了硬中断”的微妙偏差。主智能体抓出这类细节后顺手做两行外科手术式修正（或 `resume --last` 打回），最终交付质量会远超任何一个单模型独立作业。

---

## 五、最终推荐：我该用哪一套？

根据日常真实开发强度，直接按下面三条路径对号入座即可：

1. **同时有 Antigravity 与 ChatGPT（或 Claude Code）订阅的主力开发者（最推荐）**
   直接采用 **「Gemini 常驻主控 + 全局 `SKILL.md` 异步直调 `codex exec` / `claude -p` + 主控强制 `git diff` 质检」**。
   这套组合无需任何第三方 MCP 中转脚本、零内存驻留、跑十分钟的大活也绝不超时，把 Gemini 的百万上下文架构把控力与 GPT/Claude 的专项施工及交叉挑刺能力发挥到了极致，同时两边配额互不挤占。
2. **仅使用 Antigravity 单一订阅、追求零配置的开发者**
   日常开发常驻 **Gemini（Neon / Carbon）** 或开启原生 **Orchestrator 模式**；需要并发调研或隔离改码时调用内置 **Subagents**；遇到硬核并发 Bug 或复杂算法重构时直接敲 **`/boost`** 启动内置多轮对抗验证。注意把宝贵的第三方模型窗口配额留给核心攻坚，不要浪费在大范围文件扫盘上。
3. **涉及高危安全加固或底层核心重构的关键战役**
   采用 **「异构双模型交叉制衡」**：一方施工、另一方以 `-s read-only` 独立审计挑刺、最终由主智能体逐行核验 `git diff` 与 `-race` 并发测试后再走零编译发版上线。多一道异构模型的独立视线，能把绝大多数隐蔽的边界漏洞拦在上线之前。
