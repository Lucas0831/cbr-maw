import { os } from '@orpc/server';
import { z } from 'zod';
import {
  addInvestigationAnnotation,
  addInvestigationReview,
  buildInvestigationCaseFile,
  exportInvestigationBrief,
  getInvestigationCard,
  getInvestigationEvents,
  getInvestigationSnapshots,
  listInvestigationAnnotations,
  listInvestigations,
  streamInvestigation,
  updateInvestigationHitl,
  verifyInvestigationCaseFile,
} from '../../index.js';
import type { CoreRpcContext } from '../router-context.js';

const base = os.$context<CoreRpcContext>();

export const investigationsRouter = base.router({
  list: base.handler(({ context }) => listInvestigations(context.runtime)),
  get: base.input(z.object({ id: z.string() })).handler(({ input, context }) => {
    const card = getInvestigationCard(context.runtime, input.id);
    if (!card) throw new Error('未找到研判记录');
    return card;
  }),
  snapshots: base
    .input(z.object({ id: z.string() }))
    .handler(({ input, context }) => getInvestigationSnapshots(context.runtime, input.id)),
  events: base
    .input(z.object({ id: z.string() }))
    .handler(({ input, context }) => getInvestigationEvents(context.runtime, input.id)),
  hitl: base
    .input(z.object({ id: z.string(), status: z.enum(['approved', 'rejected', 'overridden']) }))
    .handler(({ input, context }) => updateInvestigationHitl(context.runtime, input.id, input.status)),
  annotationsList: base
    .input(z.object({ id: z.string() }))
    .handler(({ input, context }) => listInvestigationAnnotations(context.runtime, input.id)),
  annotationsAdd: base
    .input(
      z.object({
        id: z.string(),
        target: z.enum(['card', 'role', 'evidence']),
        target_id: z.string(),
        text: z.string(),
        author: z.string().optional(),
      }),
    )
    .handler(({ input, context }) =>
      addInvestigationAnnotation(context.runtime, {
        runId: input.id,
        target: input.target,
        targetId: input.target_id,
        text: input.text,
        author: input.author,
      }),
    ),
  reviewAdd: base
    .input(
      z.object({
        id: z.string(),
        decision: z.enum(['approved', 'rejected', 'overridden']),
        comment: z.string().optional(),
        reviewer: z.string().optional(),
      }),
    )
    .handler(({ input, context }) =>
      addInvestigationReview(context.runtime, {
        runId: input.id,
        decision: input.decision,
        comment: input.comment,
        reviewer: input.reviewer,
      }),
    ),
  brief: base
    .input(z.object({ runId: z.string(), format: z.enum(['md', 'json', 'jsonl']).optional() }))
    .handler(({ input, context }) => {
      const res = exportInvestigationBrief(context.runtime, input.runId, input.format ?? 'md');
      if (!res) throw new Error('未找到研判记录');
      return res;
    }),
  caseFile: base
    .input(z.object({ id: z.string() }))
    .handler(({ input, context }) => buildInvestigationCaseFile(context.runtime, input.id)),
  verifyCaseFile: base
    .input(z.object({ file: z.unknown() }))
    .handler(({ input }) => verifyInvestigationCaseFile(input.file)),
  run: base
    .input(
      z.object({
        asOf: z.string(),
        campaignId: z.string().optional(),
        threadId: z.string().optional(),
        mode: z.enum(['single', 'independent', 'collaborative']).optional(),
        weak_evidence: z.boolean().optional(),
        flags: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .handler(async function* ({ input, context, signal }) {
      for await (const ev of streamInvestigation(context.runtime, {
        ...input,
        abortSignal: signal,
      })) {
        yield ev;
      }
    }),
});
