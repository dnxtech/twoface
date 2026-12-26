import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

function page(order, reply) {
  const window = new EventTarget();
  Object.assign(window, { CustomEvent, crypto });
  const calls = [];
  const asked = [];
  const provider = {
    request: async (args) => (calls.push(args.method), 'signed'),
    sendAsync: (payload, cb) => (calls.push(payload.method), cb(null, 'sent')),
  };
  const chrome = { runtime: { sendMessage: async (m) => (asked.push(m.method), reply) } };
  const globals = {
    window,
    chrome,
    CustomEvent,
    addEventListener: window.addEventListener.bind(window),
    dispatchEvent: window.dispatchEvent.bind(window),
  };
  for (const name of order) vm.runInNewContext(read(name), { ...globals });
  return { window, provider, calls, asked };
}

for (const order of [['gate.js', 'bridge.js'], ['bridge.js', 'gate.js']]) {
  test(`holds signing until allowed (${order[0]} first)`, async () => {
    const p = page(order, { ok: true });
    p.window.ethereum = p.provider;
    assert.equal(await p.window.ethereum.request({ method: 'eth_chainId' }), 'signed');
    assert.deepEqual(p.asked, []);
    assert.equal(await p.window.ethereum.request({ method: 'eth_sendTransaction' }), 'signed');
    assert.deepEqual(p.asked, ['eth_sendTransaction']);
  });
}

test('a refusal never reaches the wallet, including a provider announced by EIP-6963', async () => {
  const p = page(['gate.js', 'bridge.js'], { ok: false, why: 'different code' });
  p.window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { provider: p.provider } }));
  await assert.rejects(p.provider.request({ method: 'eth_signTypedData_v4' }), /different code/);
  const error = await new Promise((done) => p.provider.sendAsync({ method: 'personal_sign' }, done));
  assert.match(error.message, /different code/);
  assert.deepEqual(p.calls, []);
});

test('a method that changes between reads cannot slip past', async () => {
  const p = page(['gate.js', 'bridge.js'], { ok: false, why: 'held' });
  p.window.ethereum = p.provider;
  let reads = 0;
  const sly = { get method() { return reads++ ? 'eth_sendTransaction' : 'eth_chainId'; } };
  await p.provider.request(sly);
  assert.deepEqual(p.calls, ['eth_chainId']);
});

test('the page cannot replace the wrapped methods or obtain the secret later', () => {
  const p = page(['gate.js', 'bridge.js'], { ok: true });
  p.window.ethereum = p.provider;
  const wrapped = p.provider.request;
  assert.throws(() => Object.defineProperty(p.provider, 'request', { value: () => 1 }), TypeError);
  assert.equal(p.provider.request, wrapped);
  let leaked;
  p.window.addEventListener('twoface-secret', (e) => (leaked = e.detail));
  p.window.dispatchEvent(new CustomEvent('twoface-ready'));
  assert.equal(leaked, undefined);
});
