import { z } from 'zod';

/**
 * Typed JSON-RPC 2.0 contracts for `cbr-kernel` and `cbr-collector`.
 * Single source of truth for `SidecarSupervisor` typed clients and JSON Schema export.
 */

export const KernelInitializeParamsSchema = z.object({
  contract_version: z.string(),
  client_version: z.string(),
  workspace: z.string(),
  data_home: z.string(),
  resource_home: z.string(),
  capabilities: z.array(z.string()).default([]),
});

export const KernelInitializeResultSchema = z.object({
  sidecar: z.string(),
  version: z.string(),
  contract_version: z.string(),
  schema_version: z.number().int(),
  capabilities: z.array(z.string()),
});

export const DbQueryParamsSchema = z.object({
  view: z.string(),
  filters: z.record(z.string(), z.unknown()).optional(),
  as_of: z.string().optional(),
  limit: z.number().int().positive().optional(),
  offset: z.number().int().nonnegative().optional(),
});

export const KbSearchParamsSchema = z.object({
  query: z.string(),
  as_of: z.string(),
  top_k: z.number().int().positive().optional(),
  filters: z.record(z.string(), z.unknown()).optional(),
});

export const ToolsInvokeParamsSchema = z.object({
  tool: z.string(),
  params: z.record(z.string(), z.unknown()),
  idempotency_key: z.string().optional(),
});

export const EvalWilsoCiParamsSchema = z.object({
  k: z.number().int().nonnegative(),
  n: z.number().int().nonnegative(),
  z: z.number().positive().optional(),
});

export const EvalMeanCiParamsSchema = z.object({
  values: z.array(z.number()),
  z: z.number().positive().optional(),
});

export const CollectorSourcesProbeParamsSchema = z.object({
  source_id: z.string(),
  timeout_s: z.number().positive().optional(),
});

export const CollectorRunParamsSchema = z.object({
  source_id: z.string(),
  range: z.record(z.string(), z.unknown()).optional(),
  dry_run: z.boolean().optional(),
});

export const KERNEL_RPC_SCHEMAS = {
  initialize: { params: KernelInitializeParamsSchema, result: KernelInitializeResultSchema },
  'db.query': { params: DbQueryParamsSchema },
  'kb.search': { params: KbSearchParamsSchema },
  'tools.invoke': { params: ToolsInvokeParamsSchema },
  'eval.wilson_ci': { params: EvalWilsoCiParamsSchema },
  'eval.mean_ci': { params: EvalMeanCiParamsSchema },
} as const;

export const COLLECTOR_RPC_SCHEMAS = {
  'sources.probe': { params: CollectorSourcesProbeParamsSchema },
  'collect.run': { params: CollectorRunParamsSchema },
} as const;
