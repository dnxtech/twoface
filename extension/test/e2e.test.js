// The real extension in headless Chrome against the real companion server. A direct fetch without browser
// headers stands in for the mixnet stranger, so nothing leaves this machine. Needs Chrome and port 8787.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTwofaceServer } from '../../companion/src/server.ts';
import { createSessions } from '../../companion/src/session.ts';
import { strangerView } from '../../companion/src/stranger.ts';
import { judge } from '../../companion/src/verdict.ts';
import { createDemo } from '../../demo/server.mjs';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

const verdicts = [];
const captured = [];
const demo = createDemo();
const companion = createTwofaceServer({
  token: 'e2e',
  chainId: 97,
  sessions: createSessions(),
  check: async ({ pageUrl, scripts }) => {
    captured.push(scripts);
    const result = await judge(scripts, {
      view: () => strangerView(async (url) => {
        const response = await fetch(url);
        return { status: response.status, body: await response.text() };
      }, pageUrl),
      published: async () => null,
      seen: new Set(),
    });
    verdicts.push(result);
    return result;
  },
  forwardRpc: async () => ({ jsonrpc: '2.0', id: 1, result: '0xsent' }),
  report: () => '',
  broadcastTimeoutMs: 2000,
});

let chrome, profile, base, extensionId;
let nextId = 0;
const pending = new Map();
const cdp = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    chrome.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
async function until(what, probe, timeout = 15_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await probe();
    if (value) return value;
    assert.ok(Date.now() < end, `timed out waiting for ${what}`);
    await sleep(100);
  }
}
const attach = async (targetId) => (await cdp('Target.attachToTarget', { targetId, flatten: true })).sessionId;
const html = async (session, selector) => {
  const { root } = await cdp('DOM.getDocument', {}, session);
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector }, session);
  return nodeId ? (await cdp('DOM.getOuterHTML', { nodeId }, session)).outerHTML : '';
};
// real input, so the test adds no script of its own to the page
async function click(session, selector) {
  const { root } = await cdp('DOM.getDocument', {}, session);
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector }, session);
  const { model } = await cdp('DOM.getBoxModel', { nodeId }, session);
  const [x, y] = [(model.content[0] + model.content[4]) / 2, (model.content[1] + model.content[5]) / 2];
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, session);
  }
}
const broadcast = async () =>
  (await fetch('http://127.0.0.1:8787/rpc', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_sendRawTransaction' }) })).json();

before(async () => {
  await new Promise((resolve, reject) => companion.once('error', reject).listen(8787, '127.0.0.1', resolve));
  await new Promise((r) => demo.listen(0, r));
  base = `http://localhost:${demo.address().port}`;
  profile = mkdtempSync(join(tmpdir(), 'twoface-e2e-'));
  chrome = spawn(
    CHROME,
    ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
  let buffer = '';
  chrome.stdio[4].on('data', (data) => {
    const parts = (buffer + data).split('\0');
    buffer = parts.pop();
    for (const part of parts) {
      const m = JSON.parse(part);
      pending.get(m.id)?.(m);
      pending.delete(m.id);
    }
  });
  await cdp('Extensions.loadUnpacked', { path: path('./fake-wallet') });
  ({ id: extensionId } = await cdp('Extensions.loadUnpacked', { path: path('..') }));
  const { targetId } = await cdp('Target.createTarget', { url: `chrome-extension://${extensionId}/options.html` });
  const options = await attach(targetId);
  await sleep(500);
  await cdp('Runtime.evaluate', { expression: `chrome.storage.local.set(${JSON.stringify({ token: 'e2e', origins: [base] })})`, awaitPromise: true }, options);
  await cdp('Target.closeTarget', { targetId });
});

after(async () => {
  if (chrome) {
    const exited = new Promise((r) => chrome.once('exit', r));
    chrome.kill();
    await exited;
  }
  companion.close();
  demo.close();
  demo.closeAllConnections();
  companion.closeAllConnections();
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
});

let tab, targetId;

test('clean page: verdict is match and the purchase reaches the wallet', async () => {
  ({ targetId } = await cdp('Target.createTarget', { url: 'about:blank' }));
  tab = await attach(targetId);
  await cdp('Page.navigate', { url: `${base}/` }, tab);
  await until('the check on load', () => verdicts.length);
  assert.equal(verdicts[0].state, 'match', JSON.stringify(verdicts[0].findings));
  // the very first load was watched from its start, so the extension knows the HTML asked for this script
  assert.equal(captured[0].find((s) => s.url.endsWith('/app.js')).fromParser, true);
  await click(tab, '#buy');
  await until('the purchase', async () => (await html(tab, '#status')).includes('Bought'));
  assert.match(await html(tab, 'html'), /data-wallet="[^"]*eth_sendTransaction/);
  assert.equal((await broadcast()).result, '0xsent');
});

test('targeted page: tab is replaced, nothing reaches the wallet, broadcast is refused', async () => {
  const before = verdicts.length;
  await click(tab, '#arm');
  await until('the targeted verdict', () => verdicts.slice(before).some((v) => v.state === 'targeted'));
  await until('the block page', async () => {
    const { targetInfos } = await cdp('Target.getTargets');
    return targetInfos.find((t) => t.targetId === targetId)?.url.includes('blocked.html');
  });
  const blocked = await attach(targetId);
  await until('the injected code on the block page', async () => (await html(blocked, 'body')).includes('0x095ea7b3'));
  assert.match((await broadcast()).error.message, /Twoface blocked/);
});
