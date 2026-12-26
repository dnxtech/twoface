import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPublishedLookup, originHash } from '../src/registry.ts';

test('no pinned publisher means no chain read', async () => {
  const lookup = createPublishedLookup(async () => assert.fail('must not read'), {});
  assert.equal(await lookup('https://dapp.test', ['0x01']), null);
});

test('reads with the pinned publisher and the origin hash', async () => {
  const publisher = '0x1111111111111111111111111111111111111111';
  const lookup = createPublishedLookup(
    async ([who, origin, hashes]) => {
      assert.equal(who, publisher);
      assert.equal(origin, originHash('https://dapp.test'));
      return hashes.map((h) => h === '0x01');
    },
    { 'https://dapp.test': publisher },
  );
  assert.deepEqual(await lookup('https://dapp.test', ['0x01', '0x02']), [true, false]);
});
