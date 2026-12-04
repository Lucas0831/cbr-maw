# 开发指南

## 环境

| 工具 | 版本 | 用途 |
| --- | --- | --- |
| Node.js | 22 及以上 | 前端、服务端、桌面端构建 |
| pnpm | 12.23.0（仓库已锁定） | 工作区依赖与脚本 |
| Rust | stable | 编译 `services/kernel` |
| Go | 1.27 | 编译 `services/collector` |

Rust 第一次编译 DuckDB 需要本地 C/C++ 工具链（Linux 上的 `clang`/`gcc`，macOS 的 Xcode Command Line Tools）。这一步会持续几分钟，之后增量编译很快。

## 安装与配置

```bash
pnpm install
cp .env.example .env
```

`.env` 只被 `apps/server` 读取，键值会注入主进程。至少填一个模型密钥（`DEEPSEEK_API_KEY` 或 `TYPESAFE_API_KEY`）才能跑通研判；不填也能启动，只是模型相关功能不可用。

## 编译两个 sidecar

主控进程不在运行时自行编译 sidecar，它只认 `build/bin/` 下的可执行体：

```bash
mkdir -p build/bin

# Rust 内核
(cd services/kernel && cargo build --release)
cp services/kernel/target/release/cbr-kernel build/bin/

# Go 采集器
(cd services/collector && go build -o ../../build/bin/cbr-collector ./cmd/collector)
```

Windows 上两个产物都要带 `.exe` 后缀，主控进程按 `process.platform` 拼接文件名。

## 准备数据

演示库由内核离线构建，约 2 分钟：

```bash
pnpm build:demo
```

`data/demo/` 是构建产物，已被 `.gitignore` 忽略。仓库自带 `data/seed/pit_primary_obs.jsonl.gz`（23 条序列、约 4.9 万条观测），全新克隆也能直接构建。

## 启动

```bash
pnpm dev
```

这条命令并行启动：

- `apps/server` → `http://127.0.0.1:3847`
- `apps/web` → `http://localhost:5173`，`/api` 代理到 3847

桌面端开发需要先让上面两个进程跑起来，再另开一个终端：

```bash
pnpm dev:desktop
```

Electron 读取 `CBR_DEV_URL`（默认 `http://localhost:5173`）加载页面，接口仍走 Vite 代理。生产打包后页面改由 `cbr-app://local/` 提供，API 在 Electron 主进程内直接调用，不再占用端口。

Wayland 会话下 Electron 45 会因 Vulkan 不可用崩溃，`apps/desktop/scripts/dev.mjs` 已自动切到 XWayland。

## 校验

```bash
pnpm typecheck        # 全仓 TypeScript
pnpm check            # Biome 规范与格式
pnpm test             # Vitest
pnpm verify:contracts # contracts/ 的 Schema 与示例一致性
```

提交前至少跑 `typecheck` 与 `check`。`knip` 只用于发现未使用导出，不作为阻断项。

## 目录速查

| 路径 | 职责 |
| --- | --- |
| `apps/web` | React 19 + Vite 前端，七个空间共用一套设计系统 |
| `apps/server` | Hono HTTP + SSE，Web 模式的宿主 |
| `apps/desktop` | Electron 壳、安全存储与本地协议 |
| `packages/core` | 编排、R0–R5、权限门卫、数据管线 |
| `packages/contracts` | 契约类型与校验 |
| `packages/design-system` | 设计令牌与基础组件 |
| `packages/a2ui-catalog` / `a2ui-react` | A2UI 白名单目录与渲染器 |
| `services/kernel` | DuckDB、PIT 查询、确定性工具 |
| `services/collector` | 数据源台账、探测与抓取 |
| `configs` | 角色、数据源、Prompt |
| `tools` | 演示库、种子、契约校验脚本 |
