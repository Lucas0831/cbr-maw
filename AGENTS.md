# AGENTS.md

本文件是唯一强制入口。在本仓库工作的 AI 代理先读完本文件，再按需展开其他文档；其他文档只能补充细节，不能覆盖这里的约束。

## 开工前

| 目的 | 文档 |
| --- | --- |
| 项目是什么、怎么跑 | [README.md](README.md) |
| 文档地图 | [docs/INDEX.md](docs/INDEX.md) |
| 改 UI 前的硬规则 | [DESIGN.md](DESIGN.md) |
| 改 UI / 新增组件 | [frontend-design-system.md](docs/architecture/frontend-design-system.md) |
| 写界面文案、术语取舍 | [copy-style.md](docs/architecture/copy-style.md) |
| 改协议、字段、错误码 | [contracts/README.md](contracts/README.md) |
| 进程划分与 R0–R5 | [final-design.md](docs/architecture/final-design.md) |
| 编排、ACI、JEV、桌面拓扑 | [harness-redesign.md](docs/architecture/harness-redesign.md) |
| 态势 / 研判 / 研究三个空间 | [core-spaces-product-design.md](docs/architecture/core-spaces-product-design.md) |

## 硬约束

- **不伪造数据**。内核缺失数据时显式失败（`E_DATA_MISSING`），不加默认值、均值填充或插值。
- **LLM 不产数值**。数值由确定性工具计算后回填；prompt 里的阈值只用于解释。
- **契约优先**。改方法、字段、错误码的顺序：`contracts/README.md` → Schema → 三语言实现 → `pnpm verify:contracts`。
- **UI 只用设计系统**。业务页不直接引用 `radix-ui` 或 `ui/*`；不写 hex，不用 `text-[13px]` 等任意值；一个视图只保留一个高对比主操作。硬规则见 [DESIGN.md](DESIGN.md)。
- **权限默认拒绝**。新增工具或主体时同步更新 `configs/roles.json` 的 `tool_permissions`，门卫按 `default_deny=true` 工作。
- **桌面端安全基线不回退**：`sandbox`、`contextIsolation`、`nodeIntegration: false`、权限全拒、导航按源精确比对。

## 文档与注释纪律

- 只写当前事实。不写历史评价、失败尝试、旧方案对比、"为什么当初这样做"。
- 不写版本化架构字眼：`v1` / `v2` / `Phase N` / `§x.y` / 旧接口 / 已废弃。版本号只用于真实数据（契约版本、发布版本）。
- 不写无用日志与无信息量文案。日志只保留可操作信息：发生了什么、影响是什么、下一步做什么。
- 同一概念全仓只有一个叫法，以 [copy-style.md](docs/architecture/copy-style.md) 的术语表为准。
- 文档互相链接。新增文档先在 [docs/INDEX.md](docs/INDEX.md) 登记，再被引用。

## 改动落到哪

| 改动类型 | 位置 |
| --- | --- |
| 新界面 / 新交互 | `apps/web/src/features/<space>/`，复用 `@cbr-maw/design-system` |
| 新协议方法 | `contracts/` 先改，再改 `packages/contracts` 与两端实现 |
| 编排与业务逻辑 | `packages/core/src/` |
| 数值工具 / 查询 | `services/kernel/src/` |
| 数据源与抓取 | `services/collector/` 与 `configs/sources.json` |
| 角色与 Prompt | `configs/roles.json`、`configs/prompts/` |
| 文档 | 设计决策进 `docs/architecture/`，操作步骤进 `docs/guides/` |

## 验证

```bash
pnpm typecheck && pnpm check && pnpm test
pnpm verify:contracts
pnpm build:demo     # 生成 data/demo（构建产物，不入库）
```

提交前至少跑 `typecheck` 与 `check`。Node 项目启动用现成的 dev server，不要为了「干净」反复 build 破坏缓存；真出问题时再按框架惯例清缓存重来。

## 文档同步

改了架构、命令、端口、版本号或目录结构，同步更新 README 与 `docs/` 下对应文件。移动 `docs/` 内文件后跑一次：

```bash
grep -rn "docs/" --include='*.md' . --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=build
```

## 不要做

- 不提交 `build/`、`data/demo/`、`.local-workspace/`、`.env`。
- 不为通过检查而放宽 `biome.json` 或 `tsconfig` 规则。
- 不在没有代码改动的情况下重复发同一个版本号；发布流程见 [docs/guides/release.md](docs/guides/release.md)。
