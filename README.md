<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="./assets/logo-light.svg">
  <img alt="CBR-MAW Logo" src="./assets/logo-light.svg" width="360">
</picture>

<h3>跨境金融风险多模态多智能体协同预警系统</h3>

<p>
  <strong>Cross-Border Financial Risk Multi-Modal Multi-Agent Early Warning System (<code>X-AlertAgent</code>)</strong><br>
  确定性数值内核、时点防未来（PIT）数据治理与三主体博弈推演的纯本地桌面风险研判工作台
</p>

<p>
  <a href="./VERSION"><img src="https://img.shields.io/badge/version-1.0.0-09090B?style=flat-square" alt="Version 1.0.0"></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/TypeScript-7.x-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript"></a>
  <a href="./services/kernel/Cargo.toml"><img src="https://img.shields.io/badge/Kernel-Rust%20%2B%20DuckDB-DEA584?style=flat-square&logo=rust&logoColor=black" alt="Rust Kernel"></a>
  <a href="./services/collector/go.mod"><img src="https://img.shields.io/badge/Collector-Go%201.27-00ADD8?style=flat-square&logo=go&logoColor=white" alt="Go Collector"></a>
  <a href="./apps/desktop/package.json"><img src="https://img.shields.io/badge/Desktop-Electron%2045%20%2B%20React%2019-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45"></a>
  <a href="./biome.json"><img src="https://img.shields.io/badge/Lint-Biome-60A5FA?style=flat-square" alt="Biome"></a>
  <a href="./pnpm-workspace.yaml"><img src="https://img.shields.io/badge/pnpm-12.23.0-F69220?style=flat-square&logo=pnpm&logoColor=white" alt="pnpm"></a>
</p>

<p>
  <a href="#-核心特性">核心特性</a> ·
  <a href="#-界面预览">界面预览</a> ·
  <a href="#-系统架构">系统架构</a> ·
  <a href="#-快速开始">快速开始</a> ·
  <a href="#-项目结构">项目结构</a> ·
  <a href="#-常用命令">常用命令</a> ·
  <a href="#-文档索引">文档索引</a>
</p>

<br>

<img src="./docs/assets/screenshots/feat-ai.png" alt="CBR-MAW AI 工作台" width="100%">

</div>

---

## ✨ 核心特性

### 1. 三主体多智能体协同推演（R0–R5）
- **三方视角博弈**：内置 [`regulator`](configs/prompts/fragments/role/regulator.md)（监管：`In / Watch / Out`）、[`institution`](configs/prompts/fragments/role/institution.md)（机构：`Discount / Hedge / Equilibrium`）、[`investor`](configs/prompts/fragments/role/investor.md)（投资者：`Buy / Hold / Sell`）三大主体与 [`cross_validation`](configs/prompts/fragments/task/cross_validation.md) 交叉验证器。
- **可审计的六阶段**：独立分析 → 证据共享 → 交叉验证 → 分歧识别 → 协调处理 → 交付核验，由纯确定性 **LangGraph `StateGraph`** 串联（`mi → memory → r0 → r1 → r2 → r3 → r4 → r5`）。每一步的输入、引用与工具调用都留痕，状态在图节点间显式流转。
- **FR-11 行动映射损失**：R4 事实与方向裁决触发受影响主体重新评估离散行动，保留偏好分歧；分主体核算真实行动损失 $L_{\text{action}}$ 与协同治理成本 $\mu \cdot C$，并保留传统信号级损失对照。
- **确定性置信度约束**：没有定量工具支撑时自动封顶置信度（FR-05），纯文本推断拿不到高置信。

### 2. 纯桌面本地进程架构
- **唯一交付形态**：纯 Electron 桌面应用（[`apps/desktop`](apps/desktop)），由 `electron-vite` 单命令统一驱动 `main / preload / utility / renderer`，不监听本地 HTTP 端口。
- **oRPC `MessagePort` 直连**：Main 极薄（仅负责窗口、菜单、`safeStorage` 密钥代理、通知与安全域 B 生命周期）；业务与编排全部跑在 `utilityProcess`，Renderer ↔ `utilityProcess` 与 Main ↔ `utilityProcess` 均通过 `@orpc/server` / `@orpc/client` 走 `MessagePort` 直连，业务数据不经过 Main。
- **TypeScript 编排与契约层**（[`packages/core`](packages/core) · [`packages/contracts`](packages/contracts)）：多智能体状态机（R0–R5 `StateGraph`）、权限门卫、数据管线与 Zod v4 契约真源（自动导出 JSON Schema 并三语言校验）。
- **Rust 数值内核**（[`services/kernel`](services/kernel)）：静态链接 DuckDB（bundled）与嵌入式 LanceDB，负责 PIT 防未来查询、CFSI 压力指数、特征工程、统计区间（`eval.*`）与黄金哈希校验。缺失数据显式报错（`E_DATA_MISSING`），不填 0 也不填均值。
- **Go 采集引擎**（[`services/collector`](services/collector)）：管理 35 源台账、五态健康探测、串行限流抓取与 Inbox 规范化清洗，通过 `stdio NDJSON` 与 `utilityProcess` 通信，零接触密钥且不写业务库。

### 3. 八个工作空间与统一设计系统
- **导航即路由**：`AI 工作台`、`态势`、`研判`、`研究`、`资料库`、`群聊`、`诊断`、`设置`。路径是唯一真源，刷新与深链接回到同一视图。
- **AI 工作台**：会话、记忆与页面感知建议统一在顶部入口，侧栏不重复出现同一功能。支持流式回复、会话沉淀与自动归档。
- **设计系统与生成式 UI 门卫**：基于 [`packages/design-system`](packages/design-system)（React 19 + Tailwind CSS v4 原生 OKLCH 灰阶，明暗双套 WCAG 2.2 AA），内置基于 `@openuidev/react-lang` 的统一 A2UI 目录（[`packages/design-system/src/a2ui`](packages/design-system/src/a2ui)），数值字段强制只接受 `ref("ev_xxx")` 证据引用，越权组件与字面数字不渲染。

### 4. Agent 编排：研究单元 · ACI · 双轨编排
设计见 [harness-redesign.md](docs/architecture/harness-redesign.md)。

- **会话即研究单元**：会话携带 `scope / as_of / pit_strict / workspace / thread`，前端状态按 `session_id` 隔离；态势全局唯一只读，会话细化必须带 `derived_from`。
- **ACI 工具协议**：10 类资源 URI（`series/ev/kb/mem/wiki/bb/ws/web/view/run`）+ **7 个常驻动词**（`find / read / fetch / note / cite / propose / ask_human`）+ `tool_search` 按需激活 9 个确定性工具。
- **统一返回信封**：单条工具返回硬限 ≤ 1.5k tokens，超限结果落盘为 `ws://artifacts/<id>` 句柄；报错带 `hint` 与 `suggestions`，模型可自纠错。
- **双轨编排**：探索轨道用 Vercel AI SDK v7 `ToolLoopAgent`，其运行时循环接入 JEV 控制点；论文 R0–R5 为纯确定性 **LangGraph `StateGraph`**（拓扑 `mi → memory → r0 → r1 → r2 → r3 → r4 → r5`），写 `harness_fingerprint`。线程持久化用按 `thread_id` 分片的 JSONL。
- **JEV 决策层**：[`decision-port.ts`](packages/core/src/llm/decision-port.ts) 统一收口离散控制流决策，裁判不可用/超时一律回退 `undecided`；claim 置信度由语义核验 + 工具证据确定性推导，不采信 LLM 自评。
- **双模式 PIT**：`as_of` / `pit_strict` 只由 Harness 注入；`pit_strict` 下 `max_source_as_of > as_of` 一律拒绝。内核 `kb.search` / `tools.invoke` 缺 `as_of` 直接报 `E_INVALID_PARAMS`。
- **统一召回**：`knowledge.recall` 强制按角色 `info_permissions` 做域过滤，UI 与 ACI `find` 共用同一条路径。
- **本地待审收件箱**：跨会话沉淀（L2 Wiki / Skill / 黑板）走「提交 → PIT 硬校验 → JEV 预分拣 → 人工批量审批/驳回/回滚」；低置信度一律 `need_human`，绝不自动晋升。
- **污点传播**：上下文读过不可信外部内容后，向非白名单域 `fetch` 或提交 `propose` 自动升级为人工确认。
- **Prompt 即数据**：`configs/prompts/registry.yaml` 声明全部 prompt，按 `base → domain → role → task → output` 固定序组合；缺变量直接失败，`pnpm prompts:lint` / `prompts:test` 做门禁。
- **多蜂群黑板并发调度**：`collab/swarm.ts` 用 `p-limit` 限制在飞任务数，按 `task.id` 确定性合并提交；独立 `/brainstorm` 空间读共享、写沙箱，发言恒为 `hypothesis`。
- **GEPA 离线优化闭环**：[`tools/gepa_optimize.mjs`](tools/gepa_optimize.mjs) 与 `evaluation/gepa.ts` 接入 `@ax-llm/ax` 的 `AxGEPA`（仅离线脚本，不进入桌面运行时）演化 Prompt/Skill 候选补丁，经硬门槛校验与收件箱人审后才可合并。
- **OSINT 抓取执行**：桌面安全域 B 的 `BrowserWindow` 由 Main 创建（`offscreen` 无头渲染 + DOM 提取 + CDP `Network` 捕获 XHR JSON），经 oRPC 主机通道接入 ACI `fetch(browser)`；撞登录墙返回 `need_login` 并弹同分区隔离登录窗，抓到的正文夹入 `<untrusted_extract>` 边界。

### 5. 数据三条路径统一落库
- **种子、采集、上传**都经过同一条 `DataPipeline`，最终写入 PIT 存储；返回值是真实行数，不是「已提交」。
- 内核派生序列（`term_spread`、`cgb_index` 等）由内核重算，外部提交会被拒绝，避免口径漂移。
- 采集侧对不可达或无备源的序列标记 `stale` / `notApplicable` 并写明原因，不伪造数据。

### 6. 五大历史危机档案与论文实验
- 开局即载入五大真实历史危机档案：**2024 日元套息逆转**、**2022 美联储加息**、**2020 疫情冲击**、**2019 汇率破 7**、**2018 贸易摩擦**。
- 内置消融实验、回测对比与可复现基准流水线（[`tools/build_campaigns.mjs`](tools/build_campaigns.mjs)、[`tools/build_demo_db.mjs`](tools/build_demo_db.mjs)）。
- 新手引导与教程演示库随包分发，首次进入即可跑通全部工具。

### 7. 桌面端安全基线
- **双安全域物理隔离**：安全域 A（`cbr-app://local`）承载界面；安全域 B（Chromium `persist:osint`）承载 OSINT 抓取，零 preload、无内部 IPC、永不接触密钥。
- `sandbox` 与 `contextIsolation` 常开，`nodeIntegration` 关闭；权限请求一律拒绝。
- 密钥经 Electron `safeStorage` 加密后落盘；`utilityProcess` 经 oRPC 密钥通道代理读写，渲染进程拿不到明文。
- 导航按 URL 源精确比对，`window.open` 只放行 https 外链并交给系统浏览器；生产态注入 CSP，禁止内联脚本。

---

## 🖥️ 界面预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/assets/screenshots/feat-ai.png" alt="AI 工作台" width="100%">
      <br><sub><b>AI 工作台</b> · 会话、记忆与页面感知建议</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/assets/screenshots/feat-investigation.png" alt="研判工作台" width="100%">
      <br><sub><b>研判</b> · 三栏协同链、A2UI 卡片与 R5 决策抽屉</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/assets/screenshots/feat-situation.png" alt="态势" width="100%">
      <br><sub><b>态势</b> · 跨境压力指数（CFSI）与多维风险热力图</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/assets/screenshots/feat-library.png" alt="资料库" width="100%">
      <br><sub><b>资料库</b> · 35 源台账健康探测、知识库索引与文档检索</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/assets/screenshots/feat-experiments.png" alt="研究" width="100%">
      <br><sub><b>研究</b> · 多智能体与单智能体消融对照、回测指标</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/assets/screenshots/feat-doctor.png" alt="诊断" width="100%">
      <br><sub><b>诊断</b> · 进程、数据与模型连通性检查</sub>
    </td>
  </tr>
</table>

<details>
<summary>展开查看设置页与深色模式</summary>
<br>
<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/assets/screenshots/feat-settings.png" alt="设置" width="100%">
      <br><sub><b>设置</b> · 密钥管理、模型路由与采集策略</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/assets/screenshots/feat-investigation-dark.png" alt="研判深色模式" width="100%">
      <br><sub><b>研判 · 深色</b> · 同一套令牌的暗色映射</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/assets/screenshots/feat-situation-dark.png" alt="态势深色模式" width="100%">
      <br><sub><b>态势 · 深色</b> · 图表与状态色在暗底下的对比度</sub>
    </td>
    <td width="50%" align="center"></td>
  </tr>
</table>
</details>

---

## 🏗️ 系统架构

```mermaid
flowchart LR
    subgraph DESKTOP["apps/desktop（Electron 45 · electron-vite 单一桌面交付）"]
        R["Renderer<br/>React 19 + Tailwind v4 + ECharts"]
        M["Main（极薄）<br/>窗口 · 菜单 · safeStorage · 通知 · OSINT 沙箱"]
        U["utilityProcess（业务中心）<br/>oRPC Router · 会话与流式编排"]
    end

    subgraph PACKAGES["TypeScript 核心与契约包"]
        C["packages/core<br/>R0–R5 StateGraph · ACI · JEV · 权限门卫 · 数据管线"]
        K["packages/contracts<br/>Zod v4 契约真源 → contracts/ JSON Schema"]
        DS["packages/design-system<br/>OKLCH 令牌 · 基础组件 · OpenUI A2UI"]
    end

    subgraph SIDECAR["本地确定性 Sidecar（stdio NDJSON · JSON-RPC 2.0）"]
        RK["services/kernel (Rust)<br/>cbr-kernel · DuckDB + LanceDB + PIT + CFSI"]
        GC["services/collector (Go)<br/>cbr-collector · 35 源台账 + 五态探测 + Inbox 清洗"]
    end

    R <-->|"oRPC MessagePort（直连，业务不经 Main）"| U
    M <-->|"oRPC MessagePort（密钥 / OSINT / 通知）"| U
    R --- DS
    U --> C
    C --- K
    C <-->|"stdio NDJSON"| RK
    C <-->|"stdio NDJSON"| GC
```

<details>
<summary>查看四层架构与 R0–R5 推演流程详解图</summary>
<br>
<p align="center">
  <img src="./docs/assets/diagrams/arch_simple_4layer.png" alt="四层架构图" width="85%">
</p>
<p align="center">
  <img src="./docs/assets/diagrams/arch_r0_r5_flow.png" alt="R0–R5 协同推演流程" width="85%">
</p>
</details>

---

## 🚀 快速开始

### 环境要求
- **Node.js** `>= 22` 与 **pnpm** `12.23.0`
- **Rust**（stable）— 编译 `services/kernel`，首次构建 DuckDB 需要 C/C++ 工具链
- **Go** `1.27` — 编译 `services/collector`

### 1. 克隆与安装依赖

```bash
git clone https://github.com/Thecnfor/cbr-maw.git
cd cbr-maw
pnpm install
```

### 2. 配置环境变量

```bash
cp .env.example .env
# 编辑 .env，填入 DEEPSEEK_API_KEY 或 TYPESAFE_API_KEY
```

### 3. 编译 Sidecar 到 `build/bin/`

主控进程只读 `build/bin/`，不替你编译：

```bash
mkdir -p build/bin

# Rust 数值内核
(cd services/kernel && cargo build --release)
cp services/kernel/target/release/cbr-kernel build/bin/

# Go 采集引擎
(cd services/collector && go build -o ../../build/bin/cbr-collector ./cmd/collector)
```

Windows 下产物需要 `.exe` 后缀。

### 4. 构建演示数据并启动桌面端

```bash
# 生成演示 DuckDB 工作区（data/demo/ 不入库）
pnpm build:demo

# 单命令启动 Electron 桌面端开发（electron-vite 热更新 main / preload / utility / renderer）
pnpm dev

# 调试指定界面状态（只做内存临时覆写，不写坏本地偏好）
CBR_WELCOME=force CBR_WELCOME_STEP=model pnpm dev
CBR_WELCOME=skip CBR_SPACE=investigation CBR_DEVTOOLS=1 pnpm dev

# CLI 与 stdio MCP Server（桌面在线时自动经 UDS 连入，离线自动无头直连）
pnpm cbr env
pnpm cbr situation --as-of 2024-08-05
pnpm mcp
```

---

## 📁 项目结构

```text
CBR-MAW/
├── apps/
│   └── desktop/             # 唯一交付应用（electron-vite）
│       └── src/
│           ├── main/        # 极薄 Electron Main（窗口、safeStorage、OSINT 沙箱、oRPC 主机路由）
│           ├── preload/     # 窄桥接（仅暴露 MessagePort 握手与最小桌面能力）
│           ├── utility/     # utilityProcess 业务中心（oRPC 路由聚合，调用 packages/core）
│           └── renderer/    # React 19 + Tailwind v4 + ECharts 渲染层（8 个工作空间）
├── packages/
│   ├── contracts/           # Zod v4 契约唯一真源（按领域拆分，自动同步 contracts/generated/）
│   ├── core/                # R0–R5 StateGraph、ACI、JEV、权限门卫、领域服务与数据管线
│   └── design-system/       # OKLCH 设计令牌、基础 UI（含 DataTable/VirtualList）与 OpenUI A2UI
├── services/
│   ├── kernel/              # Rust 数值内核（cbr-kernel：DuckDB + LanceDB + PIT + CFSI + eval.*）
│   └── collector/           # Go 采集引擎（cbr-collector：35 源台账 + 五态探测 + Inbox 清洗）
├── configs/                 # 角色权限（roles.json）、数据源台账与 Prompt Registry
├── contracts/               # 导出的 JSON-RPC 2.0 Schema 与示例真源
├── data/                    # 历史档案、知识库与演示种子
├── tools/                   # 契约同步/校验、架构门禁、演示库构建与离线 GEPA 优化脚本
├── CONTEXT.md               # 全仓领域词典与模块边界总览
└── docs/                    # ADR、架构设计、指南、配图与只读归档
```

---

## 🛠️ 常用命令

| 命令 | 说明 |
|---|---|
| `pnpm dev` | 单命令启动 Electron 桌面端开发环境（`electron-vite dev`） |
| `pnpm dev:desktop` | `pnpm dev` 的等价别名 |
| `pnpm build` | 按拓扑顺序构建 `packages/*` 与 `apps/desktop`（`main / preload / utility / renderer`） |
| `pnpm build:desktop` | 构建桌面端产物并打包演示数据库 |
| `pnpm package:desktop:linux` | 打包 Linux 安装包（AppImage / deb / pacman） |
| `pnpm --filter @cbr-maw/desktop package:win` | 打包 Windows 安装包 |
| `pnpm --filter @cbr-maw/desktop package:mac` | 打包 macOS dmg |
| `pnpm test` | 运行全仓 Vitest 单元测试 |
| `pnpm typecheck` | 运行全仓 TypeScript 类型检查 |
| `pnpm check` | 运行 Biome 代码规范与格式化检查 |
| `pnpm knip` | 检查未使用的依赖、文件与导出 |
| `pnpm arch:check` | 架构门禁（单文件 ≤ 600 行、禁止业务页直调 `localStorage` 与原始 `fetch` 等） |
| `pnpm contracts:sync` | 从 `packages/contracts` 同步导出 JSON Schema 到 `contracts/generated/` |
| `pnpm verify:contracts` | 校验 `contracts/` Schema、导出物与示例一致性 |
| `pnpm prompts:lint` | 校验 Prompt Registry 结构、片段引用与变量一致性 |
| `pnpm prompts:test` | Prompt 渲染快照与禁用表述断言 |
| `pnpm smoke:desktop` | 真 Electron 桌面端 oRPC `MessagePort` 端到端烟测（`SMOKE_DRY=1` 只验链路） |
| `pnpm smoke:gateway` | 内网网关 Function Calling 四用例闭环冒烟 |
| `pnpm smoke:aci` | ACI 动词、tool_search、门卫、污点传播与信封落盘冒烟 |
| `pnpm eval:gates` | 扫描决策卡 traces，执行 PIT/数值/证据绑定/越权四项硬门槛 |
| `pnpm eval:gepa` | 离线运行 `@ax-llm/ax` GEPA Prompt/Skill 优化（产出待审提案） |
| `pnpm build:demo` | 构建演示用 DuckDB 数据工作区 |
| `pnpm seed:workspace` | 初始化本地工作区种子数据 |

---

## 📚 文档索引

- **完整文档导航**：[`docs/INDEX.md`](docs/INDEX.md)
- **代理硬约束与技术栈台账**：[`AGENTS.md`](AGENTS.md)
- **全仓领域词典**：[`CONTEXT.md`](CONTEXT.md)
- **架构决策记录（ADR）**：[`docs/adr/`](docs/adr)
- **架构与产品终稿设计**：[`docs/architecture/final-design.md`](docs/architecture/final-design.md)
- **Agent 编排设计**：[`docs/architecture/harness-redesign.md`](docs/architecture/harness-redesign.md)
- **前端设计系统规范**：[`docs/architecture/frontend-design-system.md`](docs/architecture/frontend-design-system.md)
- **界面文案规范**：[`docs/architecture/copy-style.md`](docs/architecture/copy-style.md)
- **开发指南**：[`docs/guides/development.md`](docs/guides/development.md)
- **发布指南**：[`docs/guides/release.md`](docs/guides/release.md)
- **排障**：[`docs/guides/troubleshooting.md`](docs/guides/troubleshooting.md)
- **Rust 内核文档**：[`services/kernel/README.md`](services/kernel/README.md)
- **Go 采集器文档**：[`services/collector/README.md`](services/collector/README.md)
- **契约总纲**：[`contracts/README.md`](contracts/README.md)
- **Prompt 模板说明**：[`configs/prompts/README.md`](configs/prompts/README.md)
- **环境变量模板**：[`.env.example`](.env.example)

---

<div align="center">
  <sub>Built with precision for Cross-Border Financial Risk Research · <a href="#top">返回顶部 ↑</a></sub>
</div>
