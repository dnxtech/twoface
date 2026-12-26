// Publisher's release step: node src/publish.ts <registry> <pageOrigin> <scriptUrl...>   (key in RELEASE_PK)
import { createPublicClient, createWalletClient, http, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { originHash, registryAbi } from './registry.ts';
import { hashSource } from './verdict.ts';

const [registry, origin, ...urls] = process.argv.slice(2);
const key = process.env['RELEASE_PK'] as Hex | undefined;
if (!registry || !origin || !urls.length || !key) throw new Error('usage: RELEASE_PK=... node src/publish.ts <registry> <origin> <scriptUrl...>');

const hashes: Hex[] = [];
for (const url of urls) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  hashes.push(hashSource(await response.text()));
}
const account = privateKeyToAccount(key);
const wallet = createWalletClient({ account, chain: bscTestnet, transport: http() });
const hash = await wallet.writeContract({
  address: registry as Address,
  abi: registryAbi,
  functionName: 'publish',
  args: [originHash(new URL(origin).origin), hashes],
});
await createPublicClient({ chain: bscTestnet, transport: http() }).waitForTransactionReceipt({ hash });
console.log(`published ${hashes.length} script hashes for ${new URL(origin).origin} as ${account.address}: ${hash}`);
