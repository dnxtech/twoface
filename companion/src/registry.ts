import { keccak256, parseAbi, stringToBytes, type Address, type Hex } from 'viem';

export const registryAbi = parseAbi([
  'function publish(bytes32 originHash, bytes32[] scriptHashes)',
  'function revoke(bytes32 originHash, bytes32[] scriptHashes)',
  'function check(address publisher, bytes32 originHash, bytes32[] scriptHashes) view returns (bool[])',
]);

export const originHash = (origin: string): Hex => keccak256(stringToBytes(origin));

export type ReadCheck = (args: readonly [Address, Hex, Hex[]]) => Promise<readonly boolean[]>;

export function createPublishedLookup(read: ReadCheck, publishers: Record<string, Address>) {
  return async (origin: string, hashes: Hex[]): Promise<boolean[] | null> => {
    const publisher = publishers[origin];
    if (!publisher) return null;
    return [...(await read([publisher, originHash(origin), hashes]))];
  };
}
