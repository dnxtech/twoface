// Speed probe: usage: node speed.mjs <default|fast>
// "fast" turns off Poisson and cover traffic (weaker against traffic analysis) and sends more reply SURBs.
import { setupMixTunnel, mixFetch, disconnectMixTunnel } from '@nymproject/mix-fetch';

const mode = process.argv[2] ?? 'default';
const opts = { connectTimeoutMs: 60_000 };
if (mode === 'fast') Object.assign(opts, { disablePoissonTraffic: true, disableCoverTraffic: true, openReplySurbs: 20, dataReplySurbs: 50 });
console.log = ((log) => (...a) => { if (String(a[0]).startsWith('R ')) log(...a); })(console.log);
console.info = console.debug = console.warn = () => {};

const get = async (label, url, init) => {
  const s = performance.now();
  try {
    const r = await mixFetch(url, { ...init, signal: AbortSignal.timeout(150_000) });
    const n = (await r.arrayBuffer()).byteLength;
    const ms = performance.now() - s;
    console.log(`R ${mode} ${label}: ${r.status} ${n}B ${Math.round(ms)}ms ${(n / 1024 / (ms / 1000)).toFixed(1)}KB/s`);
  } catch (e) {
    console.log(`R ${mode} ${label}: ERROR ${e?.message ?? e} after ${Math.round(performance.now() - s)}ms`);
  }
};
const rpc = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }) };
const RPC = 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';

let s = performance.now();
await setupMixTunnel(opts);
console.log(`R ${mode} setup: ${Math.round(performance.now() - s)}ms`);
for (let i = 1; i <= 4; i++) await get(`rpc#${i}`, RPC, rpc);
await get('script 650KB', 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js');
s = performance.now();
await Promise.all(['react-dom@18.2.0/umd/react-dom.production.min.js', 'lodash@4.17.21/lodash.min.js', 'jquery@3.7.1/dist/jquery.min.js'].map((p) => get(`parallel ${p.split('@')[0]}`, `https://cdn.jsdelivr.net/npm/${p}`)));
console.log(`R ${mode} parallel wall: ${Math.round(performance.now() - s)}ms`);
await disconnectMixTunnel();
process.exit(0);
