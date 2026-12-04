# configs/prompts — 角色 Prompt 模板

本目录存放角色智能体的 prompt 模板，由 [`packages/core/src/agents/orchestrator.ts`](../../packages/core/src/agents/orchestrator.ts) 在运行时读取，并与 [`configs/roles.json`](../roles.json) 的角色定义合并。

| 文件 | 用途 |
|------|------|
| `common_rules.md` | 三角色共享的证据规则、JSON 输出结构、反幻觉约束 |
| `regulator.md` | 监管主体 system prompt（`In / Watch / Out`） |
| `institution.md` | 机构主体 system prompt（`Discount / Hedge / Equilibrium`） |
| `financing.md` | 机构主体的旧别名版本，`roles.json` 仍兼容 `financing` 键 |
| `investor.md` | 投资主体 system prompt（`Buy / Hold / Sell`） |
| `cross_validation.md` | R2 交叉验证轮 system prompt（复核 peer 证据） |
| `single_agent.md` | 单智能体基线（消融对照）system prompt |

## 约定

- 改本目录的文件即可调整 prompt，不需要改代码。编排器直接读文件，文件缺失时按空串处理，不内置兜底模板。
- 桌面端打包后读的是安装目录内的 `resources/configs/prompts/`，改仓库文件对已安装的包无效。
- prompt 只负责解释与建议。数值一律由确定性工具计算后回填，prompt 里的阈值仅用于解释，不得作为生成数字的依据。
- 权限不在这里控制。可用工具来自 `roles.json` 的 `tool_permissions`，由 `packages/core/src/agents/gate/permission-gate.ts` 强制执行。
- 改完跑 `pnpm test`，覆盖角色配置与门卫的用例在 `packages/core/src/core.test.ts`。
