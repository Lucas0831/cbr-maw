import {
  activateCampaign,
  type CoreRuntime,
  finishTutorialSession,
  getTutorialStatus,
  listCampaigns,
  startTutorialSession,
} from '@cbr-maw/core';
import { os } from '@orpc/server';
import { z } from 'zod';

const base = os.$context<{ runtime: CoreRuntime }>();

export const campaignsRouter = base.router({
  list: base.handler(({ context }) => listCampaigns(context.runtime)),
  activate: base
    .input(z.object({ id: z.string() }))
    .handler(({ input, context }) => activateCampaign(context.runtime, input.id)),
  tutorialStatus: base.handler(({ context }) => getTutorialStatus(context.runtime)),
  tutorialStart: base.handler(({ context }) => startTutorialSession(context.runtime)),
  tutorialFinish: base.handler(({ context }) => finishTutorialSession(context.runtime)),
});
