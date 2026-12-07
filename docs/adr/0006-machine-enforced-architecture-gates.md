# ADR-0006: 机器强制架构门禁

- 状态：生效

## 决策

为防止巨石回潮、未用依赖与第二套轮子，CI 强制阻断以下门禁：
1. `pnpm arch:check`：TS/TSX 单文件硬上限 600 行、禁止渲染层裸 `fetch`、禁止跨 feature 私有导入、禁止绕过 `design-system` 直引 `radix-ui`、禁止散落 `localStorage` 与 `element.animate`。
2. `pnpm knip`：零未用文件、零未登记未用依赖、零未用导出。
3. `pnpm check`（Biome）+ `pnpm typecheck` + `pnpm verify:contracts` + `pnpm prompts:lint` + `pnpm prompts:test`。
