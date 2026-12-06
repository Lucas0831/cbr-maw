# DESIGN.md

UI 硬规则。违反任意一条，评审直接拒绝。完整令牌与组件清单见 [前端设计规范](docs/architecture/frontend-design-system.md)，文案见 [界面文案规范](docs/architecture/copy-style.md)。

## 唯一实现源

- 组件一律从 `@cbr-maw/design-system` 导入。业务页禁止引用 `radix-ui`、`ui/*`，禁止另建按钮、标签页、下拉、开关、弹层。
- 新组件先进 `packages/design-system`；只有跨空间复用价值明确时才提升，不为单页新建抽象。
- 承载数值的结构化卡片进 `packages/design-system/src/a2ui/`（基于 `@openuidev/react-lang`），数值字段只接受 `ref("ev_xxx")`。

## 视觉常量

- 颜色只用 `var(--…)`。禁止 hex、rgb、Tailwind 调色板。
- 字号只用六档：`text-meta` / `text-dense` / `text-body` / `text-subtitle` / `text-title` / `text-display`。禁止 `text-[13px]` 等任意值。
- 间距、圆角、阴影、层级只用已声明令牌。禁止任意 z-index。
- 一个视图只保留一个高对比主操作。状态色只表达状态，不做装饰。

## 交互

- 焦点必须可见；禁止 `outline-none` 裸奔。
- 键盘行为用 Radix：Esc、方向键、焦点陷阱。禁止手写 `tabindex`。
- 按下只改底色/描边，不做缩放位移。动效只表达状态变化，尊重 `prefers-reduced-motion`。
- 空状态 = 一句现状 + 一个下一步。错误就地显示，并给出下一步动作。

## 文案

- 按 [界面文案规范](docs/architecture/copy-style.md) 执行：先删再写、业务词保留、工程词清退、一句话说清一件事。
- 主界面不出现协议名、进程名、内部实现名。术语全仓只有一个叫法。

## 改动流程

1. 先确认能否复用现有组件与令牌。
2. 需要新令牌或新基元时，先改 `packages/design-system`，再改业务页。
3. 跑 `pnpm typecheck && pnpm check`。
4. UI 改动附明暗两版截图。

## 不可协商

- 不新增第二套渲染器、第二套证据组件、第二套命令系统。
- 不在业务页手写面板拖拽（用 `react-resizable-panels`）、表格（用 `<DataTable>`）、Markdown（用 `streamdown`）、`localStorage`（用 Zustand `persist`）或 `element.animate`（用 `motion` / `gsap`）。
- 不在前端补全或伪造核心数值；缺数据显式失败。
- 不放宽 `biome.json`、`tsconfig` 或设计令牌来通过检查。
