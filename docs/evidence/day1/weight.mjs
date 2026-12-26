// How much script does a real BNB dApp page reference, and is it stable between two direct fetches?
import { createHash } from 'node:crypto';
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const H = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0 Safari/537.36' };
const page = async (u) => { const r = await fetch(u, { headers: H }); return [r.url, await r.text()]; };
const srcs = (html, base) => [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g)].map((m) => new URL(m[1].replaceAll('&amp;', '&'), base).href);
const inline = (html) => [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => sha(m[1]));
const [url, a] = await page('https://pancakeswap.finance/swap');
const [, b] = await page('https://pancakeswap.finance/swap');
console.log('final url', url, 'html bytes', a.length, 'html stable across two direct fetches:', a === b);
const sa = srcs(a, url), sb = srcs(b, url);
console.log('script srcs', sa.length, 'same set:', JSON.stringify(sa) === JSON.stringify(sb));
const ia = inline(a), ib = inline(b);
console.log('inline scripts', ia.length, 'differing between fetches:', ia.filter((h) => !ib.includes(h)).length);
let total = 0, gz = 0;
const hosts = new Set();
for (const s of sa) {
  const r = await fetch(s, { headers: H });
  total += (await r.arrayBuffer()).byteLength;
  hosts.add(new URL(s).host);
}
console.log('decoded bytes of referenced scripts', total, 'hosts', [...hosts].join(', '));
