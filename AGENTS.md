# AGENTS.md

给在本仓库工作的 AI 代理看的约束。和 [CONTRIBUTING.md](CONTRIBUTING.md) 重复的部分不赘述。

## 先读什么

1. 根目录 [README.md](README.md)：项目是什么、怎么跑。
2. [docs/architecture/final-design.md](docs/architecture/final-design.md)：进程划分与 R0–R5。
3. [docs/architecture/frontend-design-system.md](docs/architecture/frontend-design-system.md)：改 UI 前必读。
4. [contracts/README.md](contracts/README.md)：改协议前必读。

## 硬约束

- **不伪造数据**。内核缺失数据时显式失败（`E_DATA_MISSING`），不要加默认值、均值填充或插值兜底。
- **LLM 不产数值**。所有数值由确定性工具计算后回填；prompt 中的阈值只用于解释。
- **契约优先**。改方法、字段、错误码的顺序是：`contracts/README.md` → Schema → 三语言实现 → `pnpm verify:contracts`。
- **UI 只用设计系统**。业务页不直接引用 `radix-ui` 或 `ui/*`；不写 hex，不用 `text-[13px]` 等任意值；一个视图只保留一个高对比主操作。
- **权限默认拒绝**。新增工具或主体时同步更新 `configs/roles.json` 的 `tool_permissions`，门卫按 `default_deny=true` 工作。
- **桌面端安全基线不回退**：`sandbox`、`contextIsolation`、`nodeIntegration: false`、权限全拒、导航按源精确比对。

## 常用命令

```bash
pnpm dev            # server(3847) + web(5173)
pnpm dev:desktop    # Electron，需先跑 pnpm dev
pnpm typecheck && pnpm check && pnpm test
pnpm verify:contracts
pnpm build:demo     # 生成 data/demo（构建产物，不入库）
```

Node 项目启动用现成的 dev server，不要为了「干净」反复 build 破坏缓存；真出问题时再按框架惯例清缓存重来。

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

## 文档同步

改了架构、命令、端口、版本号或目录结构，必须同步更新 README 与 `docs/` 下的对应文件。移动 `docs/` 内文件后跑一次：

```bash
grep -rn "docs/" --include='*.md' . --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=build
```

## 不要做

- 不要提交 `build/`、`data/demo/`、`.local-workspace/`、`.env`。
- 不要为了通过检查而放宽 `biome.json` 或 `tsconfig` 规则。
- 不要在没有代码改动的情况下重复发同一个版本号；发布流程见 [docs/guides/release.md](docs/guides/release.md)。
