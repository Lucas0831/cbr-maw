# ADR-0002: Monorepo 拓扑与深模块边界

- 状态：生效

## 决策

1. 工作区收敛为单一桌面应用 `apps/desktop`（内含 `src/{main,preload,utility,renderer}`）与三个核心包：`packages/contracts`、`packages/core`、`packages/design-system`。
2. 全部业务编排、会话存储、研判、态势聚合与研究验证逻辑下沉为 `packages/core` 的深模块；`apps/desktop/src/utility/routers/` 只做输入校验与分发。
3. 统计置信区间（Wilson CI / Mean CI 等）下沉至 `cbr-kernel` 的 `eval` 模块，不在 TypeScript 层手写统计计算。
