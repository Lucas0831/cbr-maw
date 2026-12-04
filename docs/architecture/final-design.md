# CBR-MAW 终稿架构与产品设计文档（`X-AlertAgent`）

- 日期：2026-12-02
- 状态：已定稿（Phase 0 → Phase 1 Web 优先端实施中）
- 只读基线：`/mnt/shared/recently/CBR` · `/mnt/shared/recently/commorcial`

## 1. 核心架构
- **本地三进程**：复用 `CBR` 的 Rust `kernel`（DuckDB + 嵌入式 LanceDB + fastembed + 9 确定性工具 + 黄金哈希）与 Go `collector`（35 源台账 + 五态探测 + 限流抓取 + Inbox 清洗 4 铁律），通过 `stdio NDJSON`（JSON-RPC 2.0）通信；新建 TypeScript 编排与契约核心（`packages/core`、`packages/contracts`）。
- **双传输层无缝演进**：Phase 1 Web 优先期由 `apps/server`（Hono HTTP + SSE）承载；Phase 2 桌面终稿期合入 `apps/desktop`（Electron Main IPC + `safeStorage`），`apps/web` 前端 100% 复用。

## 2. 产品范围与研究机制
- **PRD v3.5 全量 `FR-01`–`FR-14`**：分 M1（核心闭环 + 完整工业级 UI）与 M2（四专家 MoE、8 维语义化、双路径 VaR/ES、MediaTone、音视频 API、复盘改写权重）两阶段落地；预留夜光/ABM/计量插件槽。
- **三主体统一口径**：`regulator`（监管：`In/Watch/Out`）、`institution`（机构，兼容别名 `financing`：`Discount/Hedge/Equilibrium`）、`investor`（投资者：`Buy/Hold/Sell`）+ `crossValidator`。
- **FR-11 行动映射损失**：R4 事实/方向裁决触发受影响主体重新评估离散行动，保留偏好分歧；分主体核算真实行动损失 `L_action`，分项报告治理与协同成本（`μ·C`），并保留旧 CBR 信号级损失对照列；FR-05 无定量工具上限封顶置信度。

## 3. 前端设计与交互（Vercel × Linear × Codex）
- **技术栈**：React 19 + TypeScript + Vite + Tailwind CSS v4（原生 OKLCH 中性灰阶，明暗双套 WCAG 2.2 AA）+ shadcn/ui (Radix) + Apache ECharts + TanStack Router / Query / Table + Zustand + `cmdk` + `motion/react`。
- **严格 A2UI + 确定性工作台**：共用唯一白名单组件目录 `packages/a2ui-catalog`；`packages/a2ui-react` 严格校验 `createSurface/updateComponents/updateDataModel` 与 `userAction` 门卫路由。
- **四空间 + 底部设置**：`研判`（默认 Codex 三栏：左会话+档案 / 中五步协同链+A2UI+拖拽对话 / 右固定 R5 决策与证据抽屉）、`态势`、`资料库`、`论文实验`、`设置`。
- **开局仪式与游戏级引导**：极简单密钥仪式 → 5 大真实历史危机档案（2024 日元套息逆转、2022 美联储加息、2020 疫情冲击、2019 汇率破 7、2018 贸易摩擦）→ 5 步交互式聚光灯新手引导。
