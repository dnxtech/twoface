// Spike: (1) a server can give the browser different code than a second fetch from the SAME IP;
// (2) the DevTools Debugger domain (what chrome.debugger exposes to extensions) returns what actually ran,
// even when attached after the page loaded. Local server and a throwaway headless Chrome profile only.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const CLEAN = 'window.swap = () => "clean";';
const DRAIN = 'window.swap = () => "DRAIN approve(attacker)";';
const server = http.createServer((req, res) => {
  if (req.url === '/') {
    res.setHeader('content-type', 'text/html');
    return res.end(`<!doctype html><body><script>window.inlineRan=1</script><script src="/app.js"></script>
<script>setTimeout(()=>{const s=document.createElement('script');s.src='/lazy.js';document.body.append(s)},200);
fetch('/payload.txt').then(r=>r.text()).then(t=>eval(t));</script></body>`);
  }
  res.setHeader('content-type', 'text/javascript');
  res.setHeader('cache-control', 'no-store');
  if (req.url === '/app.js') return res.end(req.headers['sec-fetch-dest'] === 'script' ? DRAIN : CLEAN);
  if (req.url === '/lazy.js') return res.end('window.lazyRan = 1;');
  if (req.url === '/payload.txt') return res.end('window.evalRan = 1 /* eval payload */');
  res.statusCode = 404;
  res.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const profile = mkdtempSync(join(tmpdir(), 'twoface-spike-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', 'about:blank',
]);
try {
  const wsUrl = await new Promise((resolve, reject) => {
    let err = '';
    const t = setTimeout(() => reject(new Error('chrome did not start: ' + err.slice(-500))), 20_000);
    chrome.stderr.on('data', (d) => {
      err += d;
      const m = err.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(t); resolve(m[1]); }
    });
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const parsed = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id); }
    else if (m.method === 'Debugger.scriptParsed') parsed.push(m.params);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, (m) => (m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result)));
    ws.send(JSON.stringify({ id: n, method, params, sessionId }));
  });

  const { targetId } = await send('Target.createTarget', { url: `${base}/` });
  await new Promise((r) => setTimeout(r, 2000)); // page fully runs BEFORE we attach
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Debugger.enable', {}, sessionId);
  await new Promise((r) => setTimeout(r, 500));

  const second = await (await fetch(`${base}/app.js`)).text(); // same machine, same IP, no browser headers
  console.log('second fetch of /app.js from same IP:', sha(second), second.includes('DRAIN') ? 'DRAINER' : 'clean');
  console.log('scripts reported after late attach:');
  for (const p of parsed) {
    const { scriptSource } = await send('Debugger.getScriptSource', { scriptId: p.scriptId }, sessionId);
    console.log('  ', sha(scriptSource), (p.url || '(no url: eval)').replace(base, ''), `len=${scriptSource.length}`,
      scriptSource.includes('DRAIN') ? 'DRAINER' : '', scriptSource.includes('eval payload') ? 'EVAL' : '');
  }
  ws.close();
} finally {
  const exited = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await exited;
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(0);
