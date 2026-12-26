import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, before, test } from 'node:test';
import { createDemo } from '../server.mjs';

let clock = 0;
const server = createDemo({ ipHeader: 'x-forwarded-for', ttlMs: 1000, now: () => clock });
let port;
before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => server.close());

const call = (path, ip, headers = {}, method = 'GET', to = port) =>
  new Promise((resolve) => {
    request({ host: '127.0.0.1', port: to, path, method, headers: { ...(ip && { 'x-forwarded-for': ip }), ...headers } }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve(body));
    }).end();
  });
const browser = { 'sec-fetch-dest': 'script' };
const drained = (body) => body.includes('SIMULATED DRAINER');

test('only the armed visitor, loading as a browser, gets the drainer', async () => {
  await call('/arm', '9.9.9.9', {}, 'POST');
  assert.equal(drained(await call('/app.js', '9.9.9.9', browser)), true);
  assert.equal(drained(await call('/app.js', '9.9.9.9')), false);
  assert.equal(drained(await call('/app.js', '8.8.8.8', browser)), false);
});

test('whoami reports the address the proxy added', async () => {
  assert.equal(await call('/whoami', '1.1.1.1, 7.7.7.7'), '7.7.7.7');
});

test('a forged first X-Forwarded-For entry does not count', async () => {
  assert.equal(drained(await call('/app.js', '9.9.9.9, 7.7.7.7', browser)), false);
});

test('targeting expires and can be stopped', async () => {
  clock = 2000;
  assert.equal(drained(await call('/app.js', '9.9.9.9', browser)), false);
  await call('/arm', '9.9.9.9', {}, 'POST');
  await call('/disarm', '9.9.9.9', {}, 'POST');
  assert.equal(drained(await call('/app.js', '9.9.9.9', browser)), false);
});

test('the bad release is the same for everyone and the config is filled in', async () => {
  assert.equal(drained(await call('/updated/app.js', '8.8.8.8')), true);
  assert.doesNotMatch(await call('/app.js', '8.8.8.8'), /__CONFIG__/);
});

test('on a host that names the visitor in X-Real-IP, targeting one visitor leaves the others alone', async (t) => {
  const hosted = createDemo({ ipHeader: 'x-real-ip' });
  await new Promise((r) => hosted.listen(0, '127.0.0.1', r));
  const to = hosted.address().port;
  t.after(() => hosted.close());
  // the last X-Forwarded-For entry is the host's own proxy, the same for every visitor
  const me = { 'x-real-ip': '9.9.9.9' };
  const other = { 'x-real-ip': '8.8.8.8' };
  await call('/arm', '9.9.9.9, 10.0.0.1', me, 'POST', to);
  assert.equal(drained(await call('/app.js', '9.9.9.9, 10.0.0.1', { ...browser, ...me }, 'GET', to)), true);
  assert.equal(drained(await call('/app.js', '8.8.8.8, 10.0.0.1', { ...browser, ...other }, 'GET', to)), false);
  assert.equal(await call('/whoami', '8.8.8.8, 10.0.0.1', other, 'GET', to), '8.8.8.8');
});

test('if the named header is missing, nobody can be targeted', async (t) => {
  const hosted = createDemo({ ipHeader: 'x-real-ip' });
  await new Promise((r) => hosted.listen(0, '127.0.0.1', r));
  const to = hosted.address().port;
  t.after(() => hosted.close());
  // falling back to the socket address would give every visitor the proxy's, and target them all
  assert.match(await call('/arm', undefined, {}, 'POST', to), /x-real-ip/);
  assert.equal(drained(await call('/app.js', undefined, browser, 'GET', to)), false);
});

test('the simulated drainer moves the wallet to BSC testnet before it asks for anything', async () => {
  const code = await call('/updated/app.js', '8.8.8.8');
  const attack = code.slice(code.indexOf('SIMULATED DRAINER'));
  const switched = attack.indexOf("wallet_switchEthereumChain', params: [{ chainId: '0x61' }]");
  assert.ok(switched > 0 && switched < attack.indexOf('eth_sendTransaction'));
});

test('the page says that the bad release attacks every visitor', async () => {
  assert.match(await call('/updated/', '8.8.8.8'), /\/updated\//);
});

test('out of the box the demo sells the token deployed on BSC testnet', async () => {
  const code = await call('/app.js', '8.8.8.8');
  assert.match(code, /"token":"0x4CA161822e8e89f5c27A2a2C280c911cdFc19885"/);
});
