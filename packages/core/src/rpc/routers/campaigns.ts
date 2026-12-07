import { os } from '@orpc/server';
import { z } from 'zod';
import {
  activateCampaign,
  finishTutorialSession,
  getTutorialStatus,
  listCampaigns,
  startTutorialSession,
} from '../../index.js';
import type { CoreRpcContext } from '../router-context.js';

const base = os.$context<CoreRpcContext>();

export const campaignsRouter = base.router({
  list: base.handler(({ context }) => listCampaigns(context.runtime)),
  activate: base
    .input(z.object({ id: z.string() }))
    .handler(({ input, context }) => activateCampaign(context.runtime, input.id)),
  tutorialStatus: base.handler(({ context }) => getTutorialStatus(context.runtime)),
  tutorialStart: base.handler(({ context }) => startTutorialSession(context.runtime)),
  tutorialFinish: base.handler(({ context }) => finishTutorialSession(context.runtime)),
});
