# ADR-0003: Agent 编排底座与核心库规范

- 状态：生效

## 决策

1. 双轨编排保留 `ai`（Vercel AI SDK）`ToolLoopAgent` 与 `@langchain/langgraph` `StateGraph`（R0–R5 确定性图）。
2. 重试退避统一使用 `p-retry`；流式局部 JSON 解析与提取使用 `ai` 内置 `parsePartialJson` 与 `extractJsonMiddleware`。
3. JEV 统一收口为单一 `DecisionPort`，实现 `ai` `Experimental_DecisionModelV4` 并通过 `experimental_decide` 调用。
4. `@ax-llm/ax`（GEPA 离线优化）通过 `tools/gepa_optimize.mjs` 独立运行，不打包进桌面端运行产物。
5. OSINT 浏览器抓取通过 `Main ↔ utilityProcess` 的 oRPC 通道直接接入 ACI `fetch(browser)`。
