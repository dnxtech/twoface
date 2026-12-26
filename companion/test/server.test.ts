import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createTwofaceServer } from '../src/server.ts';
import { createSessions } from '../src/session.ts';
import type { Judgement, PageState } from '../src/verdict.ts';

const EXT = 'chrome-extension://abc';
const finding = { url: 'u', kind: 'inline', hash: '0x01', state: 'differs', why: '' } as const;
const result = (state: PageState): Judgement => ({ state, findings: state === 'match' ? [] : [finding] });

let next: () => Promise<Judgement> = async () => result('match');
const forwarded: string[] = [];
const server = createTwofaceServer({
  token: 't',
  chainId: 97,
  sessions: createSessions(),
  check: () => next(),
  forwardRpc: async (call) => (forwarded.push((call as { method: string }).method), { jsonrpc: '2.0', id: 1, result: '0xok' }),
  report: () => '# report',
  broadcastTimeoutMs: 200,
});
let port = 0;
before(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
after(() => server.close());

function post(path: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'POST', headers }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}
const api = (path: string, body: unknown) => post(path, body, { origin: EXT, 'x-twoface-token': 't' });
const broadcast = () => post('/rpc', { jsonrpc: '2.0', id: 1, method: 'eth_sendRawTransaction', params: ['0x'] });

test('web pages and wrong tokens are refused', async () => {
  assert.equal((await post('/v1/check', {}, { origin: 'https://evil.test', 'x-twoface-token': 't' })).status, 401);
  assert.equal((await post('/v1/check', {}, { origin: EXT, 'x-twoface-token': 'no' })).status, 401);
  assert.equal((await post('/rpc', {}, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await post('/rpc', {}, { origin: 'null' })).status, 403);
  assert.equal((await post('/rpc', {}, { host: 'evil.test' })).status, 403);
});

test('chain id is answered locally and batches work', async () => {
  const res = await post('/rpc', [{ jsonrpc: '2.0', id: 1, method: 'eth_chainId' }, { jsonrpc: '2.0', id: 2, method: 'eth_blockNumber' }]);
  assert.equal(res.json[0].result, '0x61');
  assert.equal(res.json[1].result, '0xok');
});

test('a pending check holds the broadcast until it resolves', async () => {
  let release!: (j: Judgement) => void;
  next = () => new Promise((r) => (release = r));
  const checking = api('/v1/check', { tabId: 1 });
  await new Promise((r) => setTimeout(r, 30));
  const sending = broadcast();
  await new Promise((r) => setTimeout(r, 30));
  release(result('match'));
  assert.equal((await sending).json.result, '0xok');
  await checking;
});

test('a check that never finishes refuses the broadcast', async () => {
  let release!: (j: Judgement) => void;
  next = () => new Promise((r) => (release = r));
  const checking = api('/v1/check', { tabId: 2 });
  await new Promise((r) => setTimeout(r, 30));
  assert.match((await broadcast()).json.error.message, /still running/);
  release(result('match'));
  await checking;
});

test('unconfirmed is held until that exact code is approved', async () => {
  next = async () => result('unconfirmed');
  await api('/v1/check', { tabId: 3 });
  assert.equal((await broadcast()).json.error.code, -32003);
  assert.equal((await api('/v1/override', { tabId: 3 })).json.ok, true);
  assert.equal((await api('/v1/check', { tabId: 3 })).json.held, false);
  assert.equal((await broadcast()).json.result, '0xok');
  next = async () => ({ state: 'unconfirmed', findings: [{ ...finding, hash: '0x02' }] });
  await api('/v1/check', { tabId: 3 });
  assert.equal((await broadcast()).json.error.code, -32003);
  await api('/v1/close', { tabId: 3 });
  assert.equal((await broadcast()).json.result, '0xok');
});

test('unpublished is held although the stranger saw the same code', async () => {
  next = async () => ({ state: 'unpublished', findings: [{ ...finding, kind: 'external', state: 'same' }] });
  assert.equal((await api('/v1/check', { tabId: 6 })).json.held, true);
  assert.equal((await broadcast()).json.error.code, -32003);
  await api('/v1/override', { tabId: 6 });
  assert.equal((await broadcast()).json.result, '0xok');
  await api('/v1/close', { tabId: 6 });
});

test('a thrown check is unconfirmed, not a match', async () => {
  next = async () => Promise.reject(new Error('tunnel down'));
  assert.equal((await api('/v1/check', { tabId: 4 })).json.state, 'unconfirmed');
  await api('/v1/dismiss', { tabId: 4 });
});

test('targeted cannot be overridden, survives closing the tab and later matches', async () => {
  next = async () => result('targeted');
  await api('/v1/check', { tabId: 5 });
  assert.equal((await api('/v1/override', { tabId: 5 })).json.ok, false);
  next = async () => result('match');
  await api('/v1/check', { tabId: 5 });
  await api('/v1/close', { tabId: 5 });
  const before = forwarded.length;
  assert.match((await broadcast()).json.error.message, /strangers do not get/);
  assert.equal(forwarded.length, before);
  await api('/v1/dismiss', { tabId: 5 });
  assert.equal((await broadcast()).json.result, '0xok');
});
