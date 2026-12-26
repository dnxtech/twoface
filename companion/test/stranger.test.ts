import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageAddress, readScripts, strangerView } from '../src/stranger.ts';
import { hashSource } from '../src/verdict.ts';

test('query and fragment never reach the stranger fetch', () => {
  assert.equal(pageAddress('https://dapp.test/buy?session=abc#x'), 'https://dapp.test/buy');
});

test('reads external and inline scripts and skips data blocks, comments and templates', () => {
  const html = `<!doctype html><head><!-- <script src="/no.js"></script> --></head><body>
    <script src="app.js?v=1&amp;b=2"></script><script type="module" src="https://cdn.test/m.js"></script>
    <script>a > b && run("</scr" + "ipt>")</script><script type="application/ld+json">{}</script>
    <template><script src="/no2.js"></script></template>`;
  const { srcs, inline } = readScripts(html, 'https://dapp.test/x/');
  assert.deepEqual([...srcs], ['https://dapp.test/x/app.js?v=1&b=2', 'https://cdn.test/m.js']);
  assert.deepEqual([...inline], [hashSource('a > b && run("</scr" + "ipt>")')]);
});

test('base href changes how relative script addresses resolve', () => {
  const { srcs } = readScripts('<base href="/static/"><script src="a.js"></script>', 'https://dapp.test/');
  assert.deepEqual([...srcs], ['https://dapp.test/static/a.js']);
});

test('non-200 and thrown fetches give an unusable view, and files are fetched once', async () => {
  const blocked = await strangerView(async () => ({ status: 403, body: '' }), 'https://dapp.test/');
  assert.equal(blocked.ok, false);
  const down = await strangerView(async () => Promise.reject(new Error('no route')), 'https://dapp.test/');
  assert.equal(down.ok, false);
  let calls = 0;
  const view = await strangerView(async () => (calls++, { status: 200, body: '' }), 'https://dapp.test/');
  assert.ok(view.ok);
  await Promise.all([view.fetch('https://dapp.test/a.js'), view.fetch('https://dapp.test/a.js')]);
  assert.equal(calls, 2);
});
