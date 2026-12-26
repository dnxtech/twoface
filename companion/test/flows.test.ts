import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { createFlowLog } from '../src/flows.ts';
import { createLeakGuard, publicOnly } from '../src/mixnet.ts';

function socket(remoteAddress: string) {
  const s = Object.assign(new EventEmitter(), { remoteAddress, destroyed: false, destroy: () => ((s.destroyed = true), s) });
  return s;
}

test('the guard allows set-up peers and destroys anything new afterwards', () => {
  const blocked: string[] = [];
  const hosts: string[] = [];
  const guard = createLeakGuard((p) => blocked.push(p), (h) => hosts.push(h));
  const gateway = socket('1.1.1.1');
  guard.observe(gateway as any);
  gateway.emit('lookup', null, '1.1.1.1', 4, 'gw.test');
  gateway.emit('connect');
  guard.seal();

  const reconnect = socket('2.2.2.2');
  guard.observe(reconnect as any);
  reconnect.emit('lookup', null, '2.2.2.2', 4, 'gw.test');
  reconnect.emit('connect');
  assert.equal(reconnect.destroyed, false);

  const byName = socket('3.3.3.3');
  guard.observe(byName as any);
  byName.emit('lookup', null, '3.3.3.3', 4, 'dapp.test');
  const byAddress = socket('4.4.4.4');
  guard.observe(byAddress as any);
  byAddress.emit('connect');
  assert.equal(byName.destroyed, true);
  assert.equal(byAddress.destroyed, true);
  assert.deepEqual(blocked, ['dapp.test', '4.4.4.4']);
  assert.deepEqual(hosts, ['gw.test']);
});

test('the report names each flow, its route, and masks source addresses', async () => {
  const log = createFlowLog();
  const ok = log.logged(async () => new Response('{}'), 'mixnet');
  await ok('https://dapp.test/app.js');
  await ok('https://dapp.test/buy');
  await ok('https://rpc.test', { method: 'POST', body: JSON.stringify({ method: 'eth_call' }) });
  await assert.rejects(log.logged(async () => Promise.reject(new Error('x')), 'mixnet')('https://dapp.test/b.js'));
  log.ips.direct = '198.51.100.2';
  log.ips.mixnet = '203.0.113.4';
  const report = log.report();
  assert.match(report, /198\.51\.x\.x\. Through the mixnet: 203\.0\.x\.x/);
  assert.match(report, /\| RPC eth_call \| rpc\.test \| mixnet \|/);
  assert.match(report, /\| stranger script fetch \| dapp\.test \| mixnet \| the check itself \| 2 \| \d+ \| 1 \|/);
  assert.match(report, /\| stranger page fetch \|/);
  assert.match(report, /Blocked attempts in this run: 0\./);
  assert.doesNotMatch(report, /198\.51\.100\.2/);
});

test('an address only this computer or its network can reach is never sent over the mixnet', async () => {
  const sent: string[] = [];
  const guarded = publicOnly(async (url) => {
    sent.push(url);
    return new Response('ok');
  });
  const inside = [
    'http://localhost:3000/', 'http://demo.localhost/', 'http://127.0.0.1:8787/rpc', 'http://10.0.0.4/a.js',
    'http://172.20.1.1/', 'http://192.168.1.1/', 'http://169.254.169.254/', 'http://[::1]:3000/', 'http://[fd00::1]/',
    'http://[::ffff:127.0.0.1]/', 'http://printer.local/', 'http://intranet/', 'http://localhost./',
  ];
  for (const url of inside) await assert.rejects(guarded(url), /not sent over the mixnet/, url);
  assert.deepEqual(sent, []);
  for (const url of ['https://dapp.test/app.js', 'https://172.32.0.1/', 'https://8.8.8.8/']) await guarded(url);
  assert.equal(sent.length, 3);
});
