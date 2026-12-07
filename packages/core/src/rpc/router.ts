import { os } from '@orpc/server';
import type { CoreRpcContext } from './router-context.js';
import { agentRouter } from './routers/agent.js';
import { campaignsRouter } from './routers/campaigns.js';
import { collabRouter } from './routers/collab.js';
import { investigationsRouter } from './routers/investigations.js';
import { knowledgeRouter } from './routers/knowledge.js';
import { monitorRouter } from './routers/monitor.js';
import { researchRouter } from './routers/research.js';
import { situationRouter } from './routers/situation.js';
import { systemRouter } from './routers/system.js';

const base = os.$context<CoreRpcContext>();

export const appRouter = base.router({
  system: systemRouter,
  campaigns: campaignsRouter,
  situation: situationRouter,
  investigations: investigationsRouter,
  agent: agentRouter,
  knowledge: knowledgeRouter,
  collab: collabRouter,
  research: researchRouter,
  monitor: monitorRouter,
});

export type AppRouter = typeof appRouter;
export type { CoreRpcContext } from './router-context.js';
export type { LiveUiSnapshot, UiBridgeAdapter, UiCommandPayload } from './ui-bridge.js';
