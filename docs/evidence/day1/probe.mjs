// Day-1 check for Twoface: does a mixFetch leave from a different source IP than a direct fetch?
// Read-only GETs/POSTs to public endpoints. No keys, no funds. IPs are masked in the output.
import diagnostics from 'node:diagnostics_channel';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { setupMixTunnel, mixFetch, disconnectMixTunnel } from '@nymproject/mix-fetch';

const t0 = Date.now();
const sockets = [];
let phase = 'direct';
diagnostics.subscribe('net.client.socket', ({ socket }) => {
  const at = phase;
  socket.once('connect', () => sockets.push({ phase: at, peer: `${socket.remoteAddress}:${socket.remotePort}` }));
  socket.once('lookup', (_e, _a, _f, host) => sockets.push({ phase: at, lookup: host }));
});

const mask = (ip) => ip.replace(/^(\d+)\.(\d+)\..*/, '$1.$2.x.x').replace(/^([0-9a-f]+:[0-9a-f]+):.*/i, '$1:…');
const timed = async (fn) => { const s = performance.now(); const v = await fn(); return [v, Math.round(performance.now() - s)]; };
const IP_ECHO = 'https://api.ipify.org?format=json';

const [directIp, directMs] = await timed(async () => (await (await fetch(IP_ECHO)).json()).ip);
console.log(`direct  ip=${mask(directIp)} ${directMs}ms`);

phase = 'setup';
const [, setupMs] = await timed(() => setupMixTunnel({ connectTimeoutMs: 60_000 }));
console.log(`tunnel ready in ${setupMs}ms`);

phase = 'mix';
const [mixIp, mixMs] = await timed(async () => (await (await mixFetch(IP_ECHO)).json()).ip);
console.log(`mixnet  ip=${mask(mixIp)} ${mixMs}ms`);
console.log(`DIFFERENT_SOURCE_IP=${directIp !== mixIp}`);

const targets = [
  ['bsc testnet rpc', 'https://data-seed-prebsc-1-s1.bnbchain.org:8545', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }) }],
  ['script ~650KB', 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js'],
  ['real dApp html', 'https://pancakeswap.finance/'],
];
for (const [name, url, init] of targets) {
  const run = async (f) => {
    try {
      const [out, ms] = await timed(async () => {
        const r = await f(url, init ? { ...init } : { signal: AbortSignal.timeout(120_000) });
        const body = Buffer.from(await r.arrayBuffer());
        return { status: r.status, bytes: body.length, sha: createHash('sha256').update(body).digest('hex').slice(0, 12) };
      });
      return `${out.status} ${out.bytes}B sha=${out.sha} ${ms}ms`;
    } catch (e) {
      return `ERROR ${e?.message ?? e}`;
    }
  };
  phase = 'direct';
  console.log(`direct  ${name}: ${await run(fetch)}`);
  phase = 'mix';
  console.log(`mixnet  ${name}: ${await run(mixFetch)}`);
}

console.log('sockets opened by Node, by phase:');
for (const s of sockets) console.log('  ', s.phase, s.lookup ?? s.peer);
await disconnectMixTunnel();
console.log(`total ${Date.now() - t0}ms`);
process.exit(0);
