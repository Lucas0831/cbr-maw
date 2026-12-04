# 发布指南

版本号只有一个真源：根目录 `VERSION`。`package.json`、桌面端安装包名、GitHub Release 都从它派生（当前由 `electron-builder.yml` 的 `${version}` 读取 `apps/desktop/package.json`，发版时两者要一致）。

## 发布流程

1. 改 `VERSION`，同步 `package.json`、`apps/*/package.json`、`packages/*/package.json`、`services/kernel/Cargo.toml` 的 `version`。
2. 在 `CHANGELOG.md` 顶部写本次变更。
3. 本地跑 `pnpm typecheck && pnpm check && pnpm test && pnpm verify:contracts`。
4. 提交并推送 `main`。
5. 打 tag 并推送：

```bash
git tag -a v1.0.0 -m "CBR-MAW v1.0.0"
git push origin v1.0.0
```

push tag 会触发 [`.github/workflows/release.yml`](../../.github/workflows/release.yml)，依次完成：

- 三平台矩阵构建：`ubuntu-latest`、`windows-latest`、`macos-latest`
- 每个平台编译 Rust 内核与 Go 采集器到 `build/bin/`
- `pnpm build` → `pnpm build:demo` → `electron-builder`
- 产物上传到同一个 GitHub Release

流水线是幂等的：重复跑同一个 tag 只会覆盖同名产物。

## 产物命名

安装包按 `electron-builder.yml` 的 `artifactName` 生成：

```text
CBR-MAW-<version>-<os>-<arch>.<ext>
```

| 平台 | 格式 |
| --- | --- |
| Linux | AppImage、deb、pacman |
| Windows | nsis、portable |
| macOS | dmg |

Linux 桌面包不包含签名，首次运行需要手动信任；macOS 未做公证，Gatekeeper 会要求右键打开。这两项要正式分发时再补证书与公证流程。

## Release 正文

正文直接从 `CHANGELOG.md` 对应版本的段落生成，工作流用 `gh release create --notes-file` 读取。写变更时分三类：新增、修复、破坏性变更。

## 回滚

问题出在发布产物而不是代码时，删除 Release 与 tag 即可，`main` 不动：

```bash
gh release delete v1.0.0 --yes
git push origin :refs/tags/v1.0.0
git tag -d v1.0.0
```

代码本身有问题就回滚 `main` 后重新打 tag，不要复用已发布的版本号。

## 旧版本清理

历史 Python 架构的 `v0.8.0`、`v1.0.0`、`v2.0.0` 已从 Releases 与远端 tag 移除，代码保留在 `legacy/python` 分支。需要查阅时切到该分支，不要再基于它发版。

## 日常 CI

不带 tag 的 push 与 PR 只跑 [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)：依赖安装、类型检查、Biome、单测、契约校验，加上 Rust/Go 的编译与测试。CI 失败时不进入发布环节。
