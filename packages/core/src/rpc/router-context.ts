import type { CoreRuntime } from '../runtime/context.js';
import type { UiBridgeAdapter } from './ui-bridge.js';

export interface CoreRpcContext {
  runtime: CoreRuntime;
  uiBridge?: UiBridgeAdapter;
}
