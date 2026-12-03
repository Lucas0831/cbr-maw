<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="./assets/logo-light.svg">
  <img alt="CBR-MAW Logo" src="./assets/logo-light.svg" width="360">
</picture>

<h3>跨境金融风险多模态多智能体协同预警系统</h3>

<p>
  <strong>Cross-Border Financial Risk Multi-Modal Multi-Agent Early Warning System (<code>X-AlertAgent</code>)</strong><br>
  基于确定性数值内核、时点防未来（PIT）数据治理与三主体博弈推演的工业级风险研判工作台
</p>

<p>
  <a href="./VERSION"><img src="https://img.shields.io/badge/version-1.0.0-09090B?style=flat-square" alt="Version 1.0.0"></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/TypeScript-7.x-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript"></a>
  <a href="./services/kernel/Cargo.toml"><img src="https://img.shields.io/badge/Kernel-Rust%20%2B%20DuckDB-DEA584?style=flat-square&logo=rust&logoColor=black" alt="Rust Kernel"></a>
  <a href="./services/collector/go.mod"><img src="https://img.shields.io/badge/Collector-Go-00ADD8?style=flat-square&logo=go&logoColor=white" alt="Go Collector"></a>
  <a href="./apps/web/package.json"><img src="https://img.shields.io/badge/Web-React%2019%20%2B%20Tailwind%20v4-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19"></a>
  <a href="./apps/desktop/package.json"><img src="https://img.shields.io/badge/Desktop-Electron-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron"></a>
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

<img src="./docs/report_assets/new_ui_workbench.png" alt="CBR-MAW Workbench" width="100%">

</div>

---

## ✨ 核心特性

### 1. 三主体多智能体协同推演（R0–R5）
- **三方视角博弈**：内置 [`regulator`](configs/prompts/regulator.md)（监管：`In / Watch / Out`）、[`institution`](configs/prompts/institution.md)（机构：`Discount / Hedge / Equilibrium`）、[`investor`](configs/prompts/investor.md)（投资者：`Buy / Hold / Sell`）三大主体与 [`cross_validation`](configs/prompts/cross_validation.md) 交叉验证器。
- **FR-11 行动映射损失**：R4 事实与方向裁决触发受影响主体重新评估离散行动，保留偏好分歧；分主体核算真实行动损失 $L_{\text{action}}$ 与协同治理成本 $\mu \cdot C$，并保留传统信号级损失对照。
- **确定性置信度约束**：无定量工具支撑时自动封顶置信度（FR-05），杜绝纯文本幻觉。

### 2. 本地三进程确定性架构
- **TypeScript 编排与契约层**（[`packages/core`](packages/core) · [`packages/contracts`](packages/contracts)）：统一管理多智能体状态机、实验调度与 JSON-RPC 2.0 契约校验。
- **Rust 数值内核**（[`services/kernel`](services/kernel)）：静态链接 DuckDB（bundled）与嵌入式 LanceDB，提供 PIT（Point-in-Time）防未来函数查询、CFSI 压力指数计算、特征工程与黄金哈希校验，绝不伪造或静默填充缺失数据。
- **Go 采集引擎**（[`services/collector`](services/collector)）：管理 35 源台账、五态健康探测、串行限流抓取与 Inbox 规范化清洗，通过 `stdio NDJSON` 与主控进程通信。

### 3. 严格 A2UI 协议与双端工作台
- **双端 100% 前端复用**：Phase 1 由 [`apps/server`](apps/server)（Hono HTTP + SSE）承载 Web 工作台；Phase 2 无缝合入 [`apps/desktop`](apps/desktop)（Electron Main IPC + `safeStorage`）。
- **设计系统与协议门卫**：基于 [`packages/design-system`](packages/design-system)（React 19 + Tailwind CSS v4 原生 OKLCH 灰阶，明暗双套 WCAG 2.2 AA），通过 [`packages/a2ui-catalog`](packages/a2ui-catalog) 与 [`packages/a2ui-react`](packages/a2ui-react) 严格校验生成式界面组件。

### 4. 五大历史危机档案与论文实验闭环
- 开局即载入五大真实历史危机档案：**2024 日元套息逆转**、**2022 美联储加息**、**2020 疫情冲击**、**2019 汇率破 7**、**2018 贸易摩擦**。
- 内置消融实验、回测对比与可复现基准流水线（`tools/build_campaigns.mjs`、`tools/build_demo_db.mjs`）。

---

## 🖥️ 界面预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/report_assets/feat_investigation.png" alt="研判工作台" width="100%">
      <br><sub><b>研判工作台</b> · 三栏协同链、A2UI 卡片与 R5 决策抽屉</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/report_assets/feat_situation.png" alt="态势监控" width="100%">
      <br><sub><b>态势监控</b> · 跨境压力指数（CFSI）与多维风险热力图</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/report_assets/feat_library.png" alt="资料库与数据源" width="100%">
      <br><sub><b>资料库</b> · 35 源台账健康探测、知识库索引与文档检索</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/report_assets/feat_experiments.png" alt="论文实验" width="100%">
      <br><sub><b>论文实验</b> · 多智能体 vs 单智能体消融对照与回测指标</sub>
    </td>
  </tr>
</table>

<details>
<summary>展开查看更多界面与基准对比图</summary>
<br>
<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/report_assets/feat_settings.png" alt="系统设置" width="100%">
      <br><sub><b>系统设置</b> · 密钥管理、模型路由与采集策略</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/report_assets/ui_comparison.png" alt="界面演进对比" width="100%">
      <br><sub><b>界面演进</b> · 架构升级前后工作台对比</sub>
    </td>
  </tr>
</table>
</details>

---

## 🏗️ 系统架构

```mermaid
flowchart LR
    subgraph UI["前端交互层 (100% 复用)"]
        W["apps/web<br/>React 19 + Vite + ECharts"]
        D["apps/desktop<br/>Electron Main IPC + safeStorage"]
    end

    subgraph ORCH["TypeScript 编排与契约层"]
        S["apps/server<br/>Hono HTTP + SSE"]
        C["packages/core<br/>R0-R5 协同链 · A2UI 门卫"]
        K["packages/contracts<br/>JSON Schema 契约真源"]
    end

    subgraph SIDECAR["本地确定性 Sidecar (stdio NDJSON · JSON-RPC 2.0)"]
        RK["services/kernel (Rust)<br/>DuckDB + LanceDB + PIT + CFSI"]
        GC["services/collector (Go)<br/>35 源台账 + 五态探测 + Inbox 清洗"]
    end

    W <-->|"HTTP / SSE"| S
    D <-->|"IPC"| C
    S <--> C
    C --- K
    C <-->|"stdio NDJSON"| RK
    C <-->|"stdio NDJSON"| GC
```

<details>
<summary>查看四层架构与 R0–R5 推演流程详解图</summary>
<br>
<p align="center">
  <img src="./docs/report_assets/arch_simple_4layer.png" alt="四层架构图" width="85%">
</p>
<p align="center">
  <img src="./docs/report_assets/arch_r0_r5_flow.png" alt="R0-R5 协同推演流程" width="85%">
</p>
</details>

---

## 🚀 快速开始

### 环境要求
- **Node.js** `>= 20` & **pnpm** `12.23.0`
- **Rust** (`cargo`) — 用于编译 `services/kernel`
- **Go** `>= 1.22` — 用于编译 `services/collector`

### 1. 克隆与安装依赖

```bash
git clone https://github.com/Thecnfor/cbr-maw.git
cd cbr-maw
pnpm install
```

### 2. 配置环境变量

```bash
cp .env.example .env
# 编辑 .env，填入 DEEPSEEK_API_KEY 或 TYPESAFE_API_KEY 等模型密钥
```

### 3. 编译本地 Sidecar（Rust Kernel & Go Collector）

```bash
# 编译 Rust 数值内核
(cd services/kernel && cargo build --release)

# 编译 Go 采集引擎
(cd services/collector && go build -o bin/collector ./cmd/collector)
```

### 4. 初始化演示数据并启动

```bash
# 生成演示 DuckDB 工作区
pnpm run build:demo

# 启动 Web 端（同时启动 apps/server 与 apps/web）
pnpm dev

# 或启动 Electron 桌面端
pnpm dev:desktop
```

---

## 📁 项目结构

```text
CBR-MAW/
├── apps/
│   ├── web/                 # React 19 + Vite + Tailwind v4 前端工作台
│   ├── server/              # Hono HTTP + SSE 服务端
│   └── desktop/             # Electron 桌面端壳与安全存储
├── packages/
│   ├── core/                # 多智能体编排、实验调度与核心逻辑
│   ├── contracts/           # TypeScript 契约类型与校验器
│   ├── a2ui-catalog/        # A2UI 白名单组件目录
│   ├── a2ui-react/          # A2UI React 渲染器与门卫路由
│   └── design-system/       # OKLCH 设计令牌与基础 UI 组件库
├── services/
│   ├── kernel/              # Rust 数值内核（DuckDB + LanceDB + PIT）
│   └── collector/           # Go 采集引擎（35 源台账 + 五态探测）
├── configs/                 # 角色配置、数据源台账与 R0-R5 Prompt 模板
├── contracts/               # JSON-RPC 2.0 Schema 与示例真源
├── tools/                   # 契约校验、演示库构建与实验脚本
└── docs/                    # 架构设计文档、PRD 与汇报素材
```

---

## 🛠️ 常用命令

| 命令 | 说明 |
|---|---|
| `pnpm dev` | 并行启动 `apps/server` 与 `apps/web` 开发服务 |
| `pnpm dev:desktop` | 启动 Electron 桌面端开发环境 |
| `pnpm build` | 按拓扑顺序构建所有 `packages/*` 与 `apps/*` |
| `pnpm build:desktop` | 构建桌面端产物并打包演示数据库 |
| `pnpm package:desktop:linux` | 打包 Linux 桌面端安装包 |
| `pnpm test` | 运行全仓 Vitest 单元测试 |
| `pnpm typecheck` | 运行全仓 TypeScript 类型检查 |
| `pnpm check` | 运行 Biome 代码规范与格式化检查 |
| `pnpm verify:contracts` | 校验 `contracts/` JSON Schema 与示例一致性 |
| `pnpm build:demo` | 构建演示用 DuckDB 数据工作区 |
| `pnpm seed:workspace` | 初始化本地工作区种子数据 |

---

## 📚 文档索引

- **架构与产品终稿设计**：[`docs/specs/2026-12-02-cbr-maw-final-design.md`](docs/specs/2026-12-02-cbr-maw-final-design.md)
- **前端设计系统规范**：[`docs/specs/2026-12-03-frontend-design-system.md`](docs/specs/2026-12-03-frontend-design-system.md)
- **Rust 内核文档**：[`services/kernel/README.md`](services/kernel/README.md)
- **Go 采集器文档**：[`services/collector/README.md`](services/collector/README.md)
- **Prompt 模板说明**：[`configs/prompts/README.md`](configs/prompts/README.md)
- **环境变量模板**：[`.env.example`](.env.example)

---

<div align="center">
  <sub>Built with precision for Cross-Border Financial Risk Research · <a href="#top">返回顶部 ↑</a></sub>
</div>
