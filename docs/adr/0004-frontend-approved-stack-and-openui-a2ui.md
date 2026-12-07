# ADR-0004: 前端技术栈与 OpenUI 统一 A2UI 目录

- 状态：生效

## 决策

1. 动态生成式 UI 唯一实现为 `packages/design-system/src/a2ui/`，基于 `@openuidev/react-lang` 构建全部 16 个领域组件与对话结构组件，并强制执行 `ref("ev_xxx")` 数值引用拦截。
2. 全量启用已安装的前端基础库，禁止手写替代品：
   - 面板拖拽：`react-resizable-panels`
   - 数据表格：`@tanstack/react-table`
   - 长列表虚拟化：`@tanstack/react-virtual`
   - 表单校验：`react-hook-form` + `@hookform/resolvers/zod`
   - Markdown 渲染：`streamdown`
   - 状态持久化：`zustand/middleware` `persist`
3. 动效职责划分：`motion` 负责声明式 React 布局与入场过渡；`gsap`（`@gsap/react`）负责命令式时间线与 SVG/画布编排；`tw-animate-css` 仅用于 Radix 轻弹层。
