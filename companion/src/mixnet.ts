import { subscribe } from 'node:diagnostics_channel';
import type { Socket } from 'node:net';
import { disconnectMixTunnel, mixFetch, setupMixTunnel } from '@nymproject/mix-fetch';
import type { FetchLike, FlowLog } from './flows.ts';

const IP_ECHO = 'https://api.ipify.org?format=json';

const PRIVATE = [
  /^(localhost|.*\.localhost|.*\.local|[^.:\[]+)$/, // this computer, mDNS names and single-label intranet names
  /^(0|10|127)\./,
  /^(192\.168|169\.254)\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\[(::1?\]|::ffff:|f[cd]|fe80)/,
];

/** Refuses addresses that only this computer or its network can reach: an exit node must never be asked for them. */
export function publicOnly(fetchLike: FetchLike): FetchLike {
  return async (url, init) => {
    const host = new URL(url).hostname.replace(/\.$/, '');
    if (PRIVATE.some((rule) => rule.test(host))) throw new Error(`${host} is a local address; it was not sent over the mixnet`);
    return fetchLike(url, init);
  };
}

/** Learns every host and address used before `seal()`; afterwards destroys sockets to anything else. */
export function createLeakGuard(onBypass: (peer: string) => void, onSetupHost: (host: string) => void = () => {}) {
  const known = new Set<string>();
  let sealed = false;
  return {
    observe(socket: Pick<Socket, 'once' | 'destroy' | 'remoteAddress'>): void {
      const refuse = (peer: string) => {
        onBypass(peer);
        socket.destroy(new Error(`Twoface leak guard: ${peer}`));
      };
      socket.once('lookup', (_error: unknown, address: string, _family: unknown, host: string) => {
        if (!sealed) {
          known.add(host).add(address);
          onSetupHost(host);
        } else if (known.has(host)) known.add(address);
        else refuse(host);
      });
      socket.once('connect', () => {
        const address = socket.remoteAddress ?? 'unknown';
        if (!sealed) known.add(address);
        else if (!known.has(address)) refuse(address);
      });
    },
    seal(): void {
      sealed = true;
    },
  };
}

/** Opens the tunnel and returns the only fetch the companion is allowed to use afterwards. No clearnet fallback. */
export async function openMixnet(log: FlowLog): Promise<{ fetch: FetchLike; close: () => Promise<void> }> {
  const ipOf = async (f: FetchLike) => ((await (await f(IP_ECHO)).json()) as { ip: string }).ip;
  log.ips.direct = await ipOf(log.logged((url) => fetch(url), 'clearnet'));
  const guard = createLeakGuard(
    (peer) => log.bypasses.push(peer),
    (host) => log.setup.add(host),
  );
  subscribe('net.client.socket', (message) => guard.observe((message as { socket: Socket }).socket));
  await setupMixTunnel({ connectTimeoutMs: 60_000 });
  guard.seal();
  const mix = log.logged((url, init) => mixFetch(url, init), 'mixnet');
  log.ips.mixnet = await ipOf(mix);
  if (log.ips.mixnet === log.ips.direct) throw new Error('mixnet check failed: same source IP as a direct request');
  return { fetch: publicOnly(mix), close: () => disconnectMixTunnel() };
}
