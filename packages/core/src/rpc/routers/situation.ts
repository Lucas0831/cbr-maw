import { os } from '@orpc/server';
import { z } from 'zod';
import {
  computeSituationFocus,
  getSeriesCatalog,
  getSituationOverview,
  getSituationSnapshot,
} from '../../index.js';
import type { CoreRpcContext } from '../router-context.js';

const base = os.$context<CoreRpcContext>();

export const situationRouter = base.router({
  snapshot: base
    .input(z.object({ asOf: z.string().optional() }).optional())
    .handler(({ input, context }) => getSituationSnapshot(context.runtime, input?.asOf)),
  overview: base
    .input(z.object({ asOf: z.string().optional() }).optional())
    .handler(({ input, context }) => getSituationOverview(context.runtime, input?.asOf)),
  focus: base
    .input(
      z.object({
        snapshotId: z.string(),
        subjects: z.array(z.string()),
        indicators: z.array(z.string()),
        horizons: z.array(z.number()),
        baseline: z.string().optional(),
        asOf: z.string().optional(),
      }),
    )
    .handler(({ input, context }) =>
      computeSituationFocus(
        context.runtime,
        input.snapshotId,
        {
          subjects: input.subjects,
          indicators: input.indicators,
          horizons: input.horizons,
          baseline: input.baseline,
        },
        input.asOf,
      ),
    ),
  seriesCatalog: base.handler(({ context }) => getSeriesCatalog(context.runtime)),
});
