import { os } from '@orpc/server';
import { z } from 'zod';
import {
  evaluateStoredTraceGates,
  exportStoredExperiment,
  getBacktestSummary,
  getCrisisSeries,
  getMediaTonePreview,
  getResearchValidation,
  importMultimodalPack,
  listStoredExperiments,
  previewMoeAndSemantic,
  runAndStoreExperiment,
  runReflectionPreview,
} from '../../index.js';
import type { CoreRpcContext } from '../router-context.js';

const base = os.$context<CoreRpcContext>();

export const researchRouter = base.router({
  backtest: base
    .input(z.object({ asOf: z.string().optional() }).optional())
    .handler(({ input, context }) => getBacktestSummary(context.runtime, input?.asOf)),
  validation: base
    .input(z.object({ asOf: z.string().optional() }).optional())
    .handler(({ input, context }) => getResearchValidation(context.runtime, input?.asOf)),
  crisisSeries: base
    .input(z.object({ seriesId: z.string(), start: z.string().optional(), end: z.string().optional() }))
    .handler(({ input, context }) =>
      getCrisisSeries(context.runtime, input.seriesId, input.start, input.end),
    ),
  experimentsList: base.handler(({ context }) => listStoredExperiments(context.runtime)),
  experimentsRun: base
    .input(
      z.object({
        preset: z.enum(['P1', 'P2', 'P3']),
        arms: z.array(z.enum(['single', 'independent', 'collaborative'])),
        weak_evidence: z.boolean(),
        enable_mi_memory: z.boolean(),
        lock_models: z.boolean(),
        dates: z.array(z.string()),
      }),
    )
    .handler(({ input, context }) => runAndStoreExperiment(context.runtime, input)),
  experimentsExport: base
    .input(z.object({ id: z.string(), format: z.enum(['md', 'csv', 'latex']).optional() }))
    .handler(({ input, context }) => {
      const content = exportStoredExperiment(context.runtime, input.id, input.format ?? 'md');
      if (!content) throw new Error('未找到实验记录');
      return { content };
    }),
  evaluationGates: base
    .input(z.object({ runId: z.string().optional() }).optional())
    .handler(({ input, context }) => evaluateStoredTraceGates(context.runtime, input?.runId)),
  mediatone: base
    .input(z.object({ agg: z.enum(['mean', 'weighted', 'median']).optional() }).optional())
    .handler(({ input, context }) => getMediaTonePreview(context.runtime, input?.agg ?? 'mean')),
  moePreview: base
    .input(
      z.object({
        authorityScore: z.number().nullable().optional(),
        sentimentScore: z.number().nullable().optional(),
        activityScore: z.number().nullable().optional(),
        divergenceScore: z.number().nullable().optional(),
      }),
    )
    .handler(({ input }) => previewMoeAndSemantic(input)),
  reflectionRun: base
    .input(
      z.object({
        caseId: z.string().optional(),
        oldWeight: z.number().optional(),
        predictedProb: z.number().optional(),
        realizedHighStress: z.boolean().optional(),
      }),
    )
    .handler(({ input }) => runReflectionPreview(input)),
  multimodalImport: base
    .input(
      z.object({
        rawJson: z.string(),
        modality: z.enum(['audio', 'image', 'video']),
        asOf: z.string().optional(),
      }),
    )
    .handler(({ input }) => importMultimodalPack(input)),
});
