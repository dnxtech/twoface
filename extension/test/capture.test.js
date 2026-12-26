// Needs Google Chrome (set CHROME to another Chromium binary if needed). Local server, throwaway profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createCapture } from '../capture.js';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// a single-page app rewrites its address while the page is still loading
const SPA = `<!doctype html><body><script>history.replaceState({},'','/swap/bnb')</script>
<script>window.afterRoute=1</script></body>`;
const server = http.createServer((req, res) => {
  if (req.url === '/spa') {
    res.setHeader('content-type', 'text/html');
    return res.end(SPA);
  }
  if (req.url.startsWith('/page')) {
    res.setHeader('content-type', 'text/html');
    return res.end(`<!doctype html><body><script>window.inlineRan=1</script><script src="/app.js"></script>
<script>setTimeout(()=>{const s=document.createElement('script');s.src='/lazy.js';document.body.append(s)},100);
fetch('/payload.txt').then(r=>r.text()).then(t=>eval(t));
setTimeout(()=>eval('window.disguised=1//# sourceURL=chrome-extension://x/y.js'),150);debugger;</script></body>`);
  }
  res.setHeader('content-type', 'text/javascript');
  if (req.url === '/app.js') return res.end(req.headers['sec-fetch-dest'] === 'script' ? 'window.drain=1' : 'window.clean=1');
  if (req.url === '/lazy.js') return res.end('window.lazyRan=1');
  if (req.url === '/payload.txt') return res.end('window.evalRan=1');
  res.statusCode = 404;
  res.end();
});

let base, chrome, profile, ws;
const pending = new Map();
let onEvent = () => {};
let nextId = 0;
const cdp = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  profile = mkdtempSync(join(tmpdir(), 'twoface-capture-'));
  chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank']);
  const url = await new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error(`Chrome did not start: ${log.slice(-500)}`)), 20_000);
    chrome.stderr.on('data', (data) => {
      log += data;
      const found = log.match(/DevTools listening on (ws:\/\/\S+)/);
      if (found) {
        clearTimeout(timer);
        resolve(found[1]);
      }
    });
  });
  ws = new WebSocket(url);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      pending.get(m.id)?.(m);
      pending.delete(m.id);
    } else onEvent(m);
  };
});

after(async () => {
  ws?.close();
  const exited = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await exited;
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
});

async function open() {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  const capture = createCapture((method, params) => cdp(method, params, sessionId));
  onEvent = (m) => m.sessionId === sessionId && capture.onEvent(m.method, m.params);
  return { sessionId, capture };
}
const find = (scripts, text) => scripts.find((s) => s.source.startsWith(`window.${text}`));

test('captures what the tab ran: parser, inline, lazy, eval and disguised eval', async () => {
  const { sessionId, capture } = await open();
  await capture.start();
  await cdp('Page.navigate', { url: `${base}/page?q=1#frag` }, sessionId);
  await sleep(1500);
  const { pageUrl, scripts, complete } = await capture.snapshot();
  assert.equal(complete, true);
  assert.equal(pageUrl, `${base}/page?q=1`);
  assert.deepEqual([find(scripts, 'drain=1').kind, find(scripts, 'drain=1').fromParser], ['external', true]);
  assert.equal(find(scripts, 'inlineRan=1').kind, 'inline');
  assert.deepEqual([find(scripts, 'lazyRan=1').kind, find(scripts, 'lazyRan=1').fromParser], ['external', false]);
  assert.equal(find(scripts, 'evalRan=1').kind, 'eval');
  assert.equal(find(scripts, 'disguised=1').kind, 'eval');
  assert.equal(scripts.length, 6);
});

test('a second navigation forgets the first page, and a late attach still sees its scripts', async () => {
  const { sessionId, capture } = await open();
  await cdp('Page.navigate', { url: `${base}/page` }, sessionId);
  await sleep(1500);
  await capture.start();
  const late = await capture.snapshot();
  assert.ok(find(late.scripts, 'drain=1'));
  assert.equal(late.complete, false, 'scripts that ran before the debugger may be missing');
  await cdp('Page.navigate', { url: 'about:blank' }, sessionId);
  await sleep(300);
  const next = await capture.snapshot();
  assert.equal(next.scripts.length, 0);
  assert.equal(next.complete, true);
});

test('an inline script that runs after the app rewrites its address is still inline', async () => {
  const { sessionId, capture } = await open();
  await capture.start();
  await cdp('Page.navigate', { url: `${base}/spa` }, sessionId);
  await sleep(800);
  const { pageUrl, scripts } = await capture.snapshot();
  assert.equal(pageUrl, `${base}/spa`);
  assert.equal(find(scripts, 'afterRoute=1').kind, 'inline');
});
