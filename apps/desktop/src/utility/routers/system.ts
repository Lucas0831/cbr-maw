import { type CoreRuntime, computeUsageSummary, maskSecret } from '@cbr-maw/core';
import { os } from '@orpc/server';
import { z } from 'zod';

const base = os.$context<{ runtime: CoreRuntime }>();

export const systemRouter = base.router({
  health: base.handler(async ({ context }) => ({
    ok: true,
    ts: new Date().toISOString(),
    dataHome: context.runtime.dataHome,
    repoRoot: context.runtime.repoRoot,
  })),
  initStatus: base.handler(async ({ context }) => {
    const key =
      (await context.runtime.secrets.get('DEEPSEEK_API_KEY')) ??
      (await context.runtime.secrets.get('CBR_API_KEY'));
    const cfg = context.runtime.slotRouter.getConfig();
    let wsInfo: Record<string, unknown> = {};
    let kernelReady = false;
    try {
      wsInfo = (await context.runtime.kernel.workspaceInfo()) as Record<string, unknown>;
      kernelReady = true;
    } catch {
      kernelReady = false;
    }
    let collectorReady = false;
    try {
      await context.runtime.collector.raw.ensureStarted();
      collectorReady = context.runtime.collector.raw.isReady;
    } catch {
      collectorReady = false;
    }
    return {
      kernel_ready: kernelReady,
      collector_ready: collectorReady,
      llm_configured: Boolean(key),
      llm_masked_key: maskSecret(key),
      llm_provider: cfg.provider,
      llm_model: cfg.model,
      jev_available: Boolean(await context.runtime.secrets.get('TYPESAFE_API_KEY')),
      embedding_mode: 'fts_fallback' as 'fastembed' | 'fts_fallback',
      workspace_obs_count: Number(wsInfo.obs_count ?? 0),
      workspace_series_count: Number(wsInfo.series_count ?? 0),
      campaigns_ready: true,
    };
  }),
  verifyKey: base
    .input(
      z.object({
        apiKey: z.string().optional(),
        provider: z.string().optional(),
        baseUrl: z.string().optional(),
        model: z.string().optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      if (input.apiKey) await context.runtime.secrets.set('DEEPSEEK_API_KEY', input.apiKey);
      if (input.provider || input.baseUrl || input.model) {
        context.runtime.slotRouter.updateConfig({
          ...(input.provider ? { provider: input.provider } : {}),
          ...(input.baseUrl ? { baseUrl: input.baseUrl } : {}),
          ...(input.model ? { model: input.model } : {}),
        });
      }
      return await context.runtime.slotRouter.testConnection();
    }),
  settingsGet: base.handler(async ({ context }) => {
    const key =
      (await context.runtime.secrets.get('DEEPSEEK_API_KEY')) ??
      (await context.runtime.secrets.get('CBR_API_KEY'));
    const jevKey = await context.runtime.secrets.get('TYPESAFE_API_KEY');
    const cfg = context.runtime.slotRouter.getConfig();
    return {
      provider: cfg.provider,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      lockModels: cfg.lockModels,
      maskedApiKey: maskSecret(key),
      maskedJevKey: maskSecret(jevKey),
    };
  }),
  settingsUpdate: base
    .input(
      z.object({
        provider: z.string().optional(),
        baseUrl: z.string().optional(),
        model: z.string().optional(),
        lockModels: z.boolean().optional(),
        apiKey: z.string().optional(),
        jevKey: z.string().optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      context.runtime.slotRouter.updateConfig({
        provider: input.provider,
        baseUrl: input.baseUrl,
        model: input.model,
        lockModels: input.lockModels,
      });
      if (input.apiKey && input.apiKey.trim()) {
        await context.runtime.secrets.set('DEEPSEEK_API_KEY', input.apiKey.trim());
      }
      if (input.jevKey && input.jevKey.trim()) {
        await context.runtime.secrets.set('TYPESAFE_API_KEY', input.jevKey.trim());
      }
      return { ok: true };
    }),
  usage: base.handler(({ context }) => computeUsageSummary(context.runtime)),
  a2uiAction: base
    .input(
      z.object({
        action_id: z.string(),
        idempotency_key: z.string(),
        payload: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .handler(({ input, context }) => {
      if (context.runtime.a2uiIdempotency.has(input.idempotency_key)) {
        return { ok: true, deduplicated: true, action_id: input.action_id };
      }
      context.runtime.a2uiIdempotency.add(input.idempotency_key);
      return {
        ok: true,
        deduplicated: false,
        action_id: input.action_id,
        executed_at: new Date().toISOString(),
      };
    }),
  diagnostics: base.handler(async ({ context }) => {
    const info = await context.runtime.kernel.workspaceInfo().catch((e) => ({ error: String(e) }));
    const sources = await context.runtime.collector.sourcesHealth().catch((e) => ({ error: String(e) }));
    return {
      kernel: info,
      collector: sources,
      kernel_ready: context.runtime.kernel.raw.isReady,
      collector_ready: context.runtime.collector.raw.isReady,
      kernel_logs: context.runtime.kernel.raw.stderrLogs.slice(-30),
      collector_logs: context.runtime.collector.raw.stderrLogs.slice(-30),
      data_home: context.runtime.dataHome,
    };
  }),
});
