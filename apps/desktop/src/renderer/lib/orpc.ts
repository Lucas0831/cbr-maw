import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/message-port';
import type { RouterClient } from '@orpc/server';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import type { AppRouter } from '../../utility/router.js';

let currentPort: MessagePort | null = null;
let currentClient: RouterClient<AppRouter> | null = null;

function connectPort(): RouterClient<AppRouter> {
  currentPort?.close();
  const { port1, port2 } = new MessageChannel();
  currentPort = port1;
  port1.start();
  window.postMessage({ type: 'cbr:orpc:connect' }, '*', [port2]);
  const link = new RPCLink({ port: port1 });
  currentClient = createORPCClient<RouterClient<AppRouter>>(link);
  return currentClient;
}

if (typeof window !== 'undefined') {
  connectPort();
  window.addEventListener('cbr:bridge:status', (event) => {
    const status = (event as CustomEvent<string>).detail;
    if (status === 'restarting') {
      connectPort();
    }
  });
}

export function getOrpcClient(): RouterClient<AppRouter> {
  if (!currentClient) {
    return connectPort();
  }
  return currentClient;
}

export const orpcClient = new Proxy({} as RouterClient<AppRouter>, {
  get(_target, prop, receiver) {
    return Reflect.get(getOrpcClient(), prop, receiver);
  },
});

if (typeof window !== 'undefined') {
  (window as unknown as { __cbrOrpc?: RouterClient<AppRouter> }).__cbrOrpc = orpcClient;
}

export const orpc = createTanstackQueryUtils(orpcClient);
