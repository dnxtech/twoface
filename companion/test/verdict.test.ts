import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedPart, hashSource, judge, type JudgeDeps, type Script, type StrangerView } from '../src/verdict.ts';

const APP = 'https://dapp.test/app.js';
const app = (source: string): Script => ({ url: APP, kind: 'external', source, fromParser: true });
const view = (body: string, inline: string[] = [], status = 200): StrangerView => ({
  ok: true,
  srcs: new Set([APP]),
  inline: new Set(inline.map(hashSource)),
  fetch: async () => ({ status, body }),
});
const deps = (v: StrangerView, published: boolean[] | null = null): JudgeDeps => ({
  view: async () => v,
  published: async () => published,
  seen: new Set(),
});

test('capturing no scripts at all is never a match', async () => {
  const r = await judge([], deps(view('')));
  assert.equal(r.state, 'unconfirmed');
  assert.equal(r.findings.length, 1);
});

test('identical bytes match', async () => {
  const r = await judge([app('a()')], deps(view('a()')));
  assert.equal(r.state, 'match');
});

test('line endings and BOM do not count as a difference', () => {
  assert.equal(hashSource('\uFEFFa\r\nb'), hashSource('a\nb'));
});

test('other bytes at the same address is targeted and shows the added code', async () => {
  const r = await judge([app('swap();drain()')], deps(view('swap();')));
  assert.equal(r.state, 'targeted');
  assert.equal(r.findings[0]!.changed, 'drain()');
});

test('a script only your HTML loads is targeted even if the file is public', async () => {
  const extra: Script = { url: 'https://dapp.test/x.js', kind: 'external', source: 'a()', fromParser: true };
  const r = await judge([extra], deps(view('a()')));
  assert.equal(r.state, 'targeted');
});

test('a lazy script absent from the HTML is compared by bytes', async () => {
  const lazy: Script = { url: 'https://dapp.test/chunk.js', kind: 'external', source: 'a()', fromParser: false };
  assert.equal((await judge([lazy], deps(view('a()')))).state, 'match');
});

test('unknown inline script and eval are held, not blocked', async () => {
  const inline: Script = { url: 'https://dapp.test/', kind: 'inline', source: 'evil()', fromParser: true };
  const evald: Script = { url: '', kind: 'eval', source: 'evil()', fromParser: false };
  assert.equal((await judge([inline], deps(view('', ['good()'])))).state, 'unconfirmed');
  assert.equal((await judge([evald], deps(view('')))).state, 'unconfirmed');
});

test('a challenge page or failed stranger view is never a match', async () => {
  assert.equal((await judge([app('a()')], deps(view('', [], 403)))).state, 'unconfirmed');
  assert.equal((await judge([app('a()')], deps({ ok: false, reason: 'HTTP 403' }))).state, 'unconfirmed');
});

test('all published skips the stranger fetch', async () => {
  const r = await judge([app('a()')], {
    view: async () => assert.fail('stranger must not be fetched'),
    published: async () => [true],
    seen: new Set(),
  });
  assert.equal(r.state, 'match');
});

test('changed for everyone on a pinned site is unpublished', async () => {
  const r = await judge([app('drain()')], deps(view('drain()'), [false]));
  assert.equal(r.state, 'unpublished');
});

test('unpublished and different for you is targeted', async () => {
  const r = await judge([app('drain()')], deps(view('a()'), [false]));
  assert.equal(r.state, 'targeted');
});

test('changedPart trims the shared head and tail', () => {
  assert.equal(changedPart('abcXYZdef', 'abcdef'), 'XYZ');
  assert.equal(changedPart('abc', 'abc'), '');
});

test('when the stranger cannot be asked, the user still gets to read the code being held', async () => {
  const script = { url: 'https://dapp.test/app.js', kind: 'external' as const, source: 'drain()', fromParser: true };
  const none = async () => null;
  const offline = await judge([script], { view: async () => ({ ok: false, reason: 'offline' }), published: none, seen: new Set() });
  assert.equal(offline.findings[0]!.changed, 'drain()');
  for (const fetch of [async () => Promise.reject(new Error('x')), async () => ({ status: 503, body: '' })]) {
    const view = async () => ({ ok: true as const, srcs: new Set([script.url]), inline: new Set<`0x${string}`>(), fetch });
    const result = await judge([script], { view, published: none, seen: new Set() });
    assert.equal(result.findings[0]!.state, 'unknown');
    assert.equal(result.findings[0]!.changed, 'drain()');
  }
});
