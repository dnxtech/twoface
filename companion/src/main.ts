import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, http, type Address } from 'viem';
import { bscTestnet } from 'viem/chains';
import { createFlowLog } from './flows.ts';
import { openMixnet } from './mixnet.ts';
import { createPublishedLookup, registryAbi } from './registry.ts';
import { createTwofaceServer } from './server.ts';
import { createSessions } from './session.ts';
import { strangerView } from './stranger.ts';
import { judge } from './verdict.ts';

type Config = { port: number; rpcUrl: string; registry?: Address; publishers: Record<string, Address> };

const config = JSON.parse(readFileSync(new URL('../twoface.config.json', import.meta.url), 'utf8')) as Config;
const log = createFlowLog();
console.log('Opening the Nym tunnel (4 to 30 seconds)...');
const mix = await openMixnet(log);

const client = createPublicClient({
  chain: bscTestnet,
  transport: http(config.rpcUrl, { fetchFn: (url, init) => mix.fetch(String(url), init as Parameters<typeof mix.fetch>[1]), timeout: 60_000 }),
});
const published = createPublishedLookup(
  (args) => client.readContract({ address: config.registry!, abi: registryAbi, functionName: 'check', args }),
  config.registry ? config.publishers : {},
);
const fetcher = async (url: string) => {
  const response = await mix.fetch(url);
  return { status: response.status, body: await response.text() };
};
// The first request to a new host over the mixnet can take 20 s; pay that before the wallet does.
await client.getBlockNumber().catch((error: unknown) => console.warn(`RPC warm-up failed: ${String(error)}`));
const seen = new Set<string>();
const token = process.env['TWOFACE_TOKEN'] ?? randomBytes(16).toString('hex');

createTwofaceServer({
  token,
  chainId: bscTestnet.id,
  sessions: createSessions(),
  check: ({ pageUrl, scripts }) =>
    judge(scripts, {
      view: () => strangerView(fetcher, pageUrl),
      published: (hashes) => published(new URL(pageUrl).origin, hashes),
      seen,
    }),
  forwardRpc: async (call) =>
    (await mix.fetch(config.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(call) })).json(),
  report: () => log.report(),
}).listen(config.port, '127.0.0.1', () => {
  console.log(`Twoface companion on http://127.0.0.1:${config.port}`);
  console.log(`Wallet RPC URL: http://127.0.0.1:${config.port}/rpc (chain id ${bscTestnet.id})`);
  console.log(`Extension token: ${token}`);
});

process.on('SIGINT', () => {
  writeFileSync('routing-report.md', log.report());
  console.log('\nRouting report written to routing-report.md');
  process.exit(0);
});
