# ADR-0007：统一环境变量系统、本地 UDS oRPC 桥与 Agent-Native CLI / MCP

## 决定

1. **Zod 单源环境变量系统**：
   - 全部环境变量在 `packages/contracts/src/env.ts`（`CbrEnvSchema`、`UiRuntimeFlagsSchema`、`SECRET_ENV_KEYS`）声明；
   - `packages/core/src/config/env.ts` 提供唯一解析入口 `parseCbrEnv` / `getCbrEnv` / `extractUiFlags` / `resolveIpcSocketPath` / `describeEnvState`；
   - 统一 `resolveDataHome` 为桌面端、CLI 与 MCP 的默认数据目录（`~/.cbr`，受 `CBR_DATA_HOME` 与 `CBR_PROFILE` 控制）；
   - `tools/arch_check.mjs` 禁止业务 TS/TSX 代码裸读 `process.env` 或 `import.meta.env`。

2. **零闪烁、不污染持久态的 UI / 开发开关**：
   - Electron `main` 解析脱敏 `uiFlags`（物理剔除全部密钥字段），通过 `preload` 同步 IPC 在首帧渲染前注入 `window.cbrDesktop.uiFlags`；
   - 渲染层 `useUiStore`、`WelcomeOverlay`、`router.tsx` 与 `useCaseStore` 以内存临时覆写模式消费 `CBR_WELCOME`、`CBR_WELCOME_STEP`、`CBR_TUTORIAL`、`CBR_SPACE`、`CBR_AS_OF`、`CBR_THEME`、`CBR_AGENT_DOCK`，不写坏持久化用户配置。

3. **双模 CLI + MCP（stdio）与本地 UDS / Named Pipe oRPC 桥**：
   - 桌面 `utilityProcess` 在 `CBR_IPC_SOCKET !== '0'` 时监听本地 UDS / Named Pipe（`<dataHome>/cbr.sock`，非 TCP/HTTP 端口，权限 `0o600`），复用 `@cbr-maw/core/rpc` 的 `appRouter`；
   - 新增 `@cbr-maw/cli`（`packages/cli`，二进制 `cbr`）提供 CLI 子命令与 `cbr mcp`（`@modelcontextprotocol/sdk` stdio Server）：桌面在线时经 UDS 直连活着的 `utilityProcess`（消除 DuckDB 单写者锁冲突并支持 `view://current` 与界面联动），桌面离线时直连无头 `CoreRuntime`；
   - `CBR_NON_INTERACTIVE=1` 与 MCP 工具严格遵守 L2 HITL 门卫，只把候选知识投递到提案箱，不自动晋升。

## 后果

- 开发者通过 `CBR_WELCOME=force CBR_WELCOME_STEP=model pnpm dev` 即可零修改代码反复打磨欢迎向导与任意空间；
- 外部 Agent（Antigravity / Claude Code）可通过 `cbr mcp` 与 `cbr` CLI 安全读写证据、发起研判、读取与联动当前桌面视图，同时不打破纯桌面无 HTTP 端口的安全边界。
