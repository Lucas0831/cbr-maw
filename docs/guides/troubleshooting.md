# 排障

按现象找条目。每条先给判断依据，再给处理动作。

## 启动即退出：`缺少内核可执行体`

`apps/server` 与桌面端都只读 `build/bin/cbr-kernel`，不替你编译。确认文件存在：

```bash
ls build/bin
```

没有就按 [开发指南](development.md#编译两个-sidecar) 编译。Windows 下文件名要带 `.exe`。

## 内核编译卡很久或报 C++ 错误

DuckDB 以 `bundled` 特性静态链接，第一次编译要编完整个 DuckDB。缺工具链时会在 `duckdb` 的 build script 阶段报错。Linux 装 `build-essential` 与 `clang`，macOS 装 Xcode Command Line Tools，再重试。已编译过的情况下清掉 `services/kernel/target` 会回到首次编译的耗时。

## 页面能开，数据全是空

三种常见原因：

1. 没构建演示库：跑 `pnpm build:demo`，确认 `data/demo/demo.duckdb` 存在。
2. 种子没灌进工作区：`pnpm seed:workspace` 会读 `data/seed/pit_primary_obs.jsonl.gz`。
3. 数据根不对：服务端的数据根是 `CBR_DATA_HOME`，未设置时开发态用仓库内 `.local-workspace`，生产态用 `~/.cbr`。`pnpm dev` 与桌面端不是同一个数据根，切过去看不到之前的会话。

## 端口被占用

- 服务端默认 `3847`，用 `CBR_SERVER_PORT` 改。
- Web 默认 `5173`，改端口要同时改 `apps/web/vite.config.ts` 的 `server.port` 与代理目标。

`pnpm dev` 里的两个进程都会占用端口，先确认没有残留进程再重启。

## 桌面端窗口空白

开发态 Electron 加载 `CBR_DEV_URL`（默认 `http://localhost:5173`），Vite 没起来就是白屏。先 `pnpm dev`，看到 Vite 输出本地地址后再 `pnpm dev:desktop`。控制台出现 `页面加载失败` 也是这个原因。

## Wayland 下 Electron 闪退

Electron 45 在 Wayland + Vulkan 组合下 GPU 进程不可用。`pnpm dev:desktop` 已经通过 `--ozone-platform=x11` 走 XWayland；如果你手动执行 `electron .`，需要自己加这个参数。

## 契约校验失败

`pnpm verify:contracts` 对比 `contracts/` 下的 Schema、示例与 `contracts/VERSION`。失败通常是改了字段没升版本，或示例里多了 Schema 未声明的键。按输出里给出的文件与字段定位，不要直接改校验脚本。

## 上传或采集显示成功但没有数据

先看服务端日志里 `pit.ingest` 的返回行数。上传、采集、历史档案三条路径都经过 `DataPipeline`，任何一条返回 0 行都说明落库被拒绝。常见原因是把内核派生序列（`term_spread`、`cgb_index` 等）当原始序列提交，内核会以 `E_INVALID_PARAMS` 拒绝。

## 安装依赖时 Electron 下载失败

网络受限时给 pnpm 配镜像：

```bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
pnpm install
```

`pnpm-workspace.yaml` 里的 `allowBuilds` 已放行 `electron`、`esbuild`、`electron-winstaller`，不需要额外确认构建脚本。

## 改了 Prompt 不生效

Prompt 从 `configs/prompts/` 读取，由 `packages/core` 的编排器在每次运行时加载。确认改的是当前数据根与资源根下的那份文件；桌面端打包后读的是安装目录内的 `resources/configs/`，改仓库文件对已安装的包无效。
