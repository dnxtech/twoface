// Times the same requests directly and over the Nym mixnet, for docs/routing-report.md.
// Direct requests run first: once the tunnel is up, the leak guard refuses new direct connections.
// Usage: node src/latency.ts
import { createFlowLog, type FetchLike } from './flows.ts';
import { openMixnet } from './mixnet.ts';

const RUNS = 5;
const RPC = 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';
const DEMO = 'https://demo-production-bcbf3921.up.railway.app';
const rpc = (method: string, params: unknown[]) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
});
const FLOWS: [string, string, Parameters<FetchLike>[1]?][] = [
  ['RPC eth_blockNumber (BSC testnet)', RPC, rpc('eth_blockNumber', [])],
  ['RPC eth_getCode, the registry (BSC testnet)', RPC, rpc('eth_getCode', ['0xe7f3Be296734f850Eb65C120D3e3463540f48B8E', 'latest'])],
  ['stranger page fetch, hosted demo', `${DEMO}/`],
  ['stranger script fetch, hosted demo', `${DEMO}/app.js`],
  ['stranger page fetch, news.ycombinator.com', 'https://news.ycombinator.com/'],
];

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
async function time(f: FetchLike) {
  const out: (number | null)[] = [];
  for (const [, url, init] of FLOWS) {
    const ms: number[] = [];
    for (let i = 0; i <= RUNS; i++) {
      const start = performance.now();
      try {
        const res = await f(url, init);
        await res.text();
        if (res.ok && i > 0) ms.push(performance.now() - start); // run 0 warms the connection up
      } catch (error) {
        console.warn(`${url}: ${String(error)}`);
      }
    }
    out.push(ms.length ? Math.round(median(ms)) : null);
  }
  return out;
}

const firstOctet = (ip = '') => ip.replace(/^(\d+)\..*/, '$1.x.x.x');
const direct = await time((url, init) => fetch(url, init));
const log = createFlowLog();
const mix = await openMixnet(log);
const mixed = await time(mix.fetch);
console.log(`Source IP: direct ${firstOctet(log.ips.direct)}, mixnet ${firstOctet(log.ips.mixnet)}`);
console.log(`| Flow | Without mixnet, median ms | Through mixnet, median ms |\n|---|---|---|`);
FLOWS.forEach(([name], i) => console.log(`| ${name} | ${direct[i] ?? 'failed'} | ${mixed[i] ?? 'failed'} |`));
console.log(`Bypass attempts blocked: ${log.bypasses.length}`);
await mix.close();
process.exit(0);
