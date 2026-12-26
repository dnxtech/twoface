import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import { hashSource, type Fetched, type Hash, type StrangerView } from './verdict.ts';

export type Fetcher = (url: string) => Promise<Fetched>;

const JAVASCRIPT = new Set(['', 'module', 'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript']);

export function pageAddress(pageUrl: string): string {
  const url = new URL(pageUrl);
  url.search = '';
  url.hash = '';
  return url.href;
}

export function readScripts(html: string, pageUrl: string): { srcs: Set<string>; inline: Set<Hash> } {
  const srcs = new Set<string>();
  const inline = new Set<Hash>();
  let base = pageUrl;
  const walk = (node: DefaultTreeAdapterTypes.Node): void => {
    if ('tagName' in node) {
      const attr = (name: string) => node.attrs.find((a) => a.name === name)?.value;
      if (node.tagName === 'base' && attr('href')) base = new URL(attr('href')!, pageUrl).href;
      if (node.tagName === 'script' && JAVASCRIPT.has((attr('type') ?? '').trim().toLowerCase())) {
        const src = attr('src');
        if (src !== undefined) {
          const url = new URL(src, base);
          url.hash = '';
          srcs.add(url.href);
        } else {
          inline.add(hashSource(node.childNodes.map((c) => ('value' in c ? c.value : '')).join('')));
        }
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(walk);
  };
  walk(parse(html));
  return { srcs, inline };
}

export async function strangerView(fetcher: Fetcher, pageUrl: string): Promise<StrangerView> {
  const address = pageAddress(pageUrl);
  let page: Fetched;
  try {
    page = await fetcher(address);
  } catch (error) {
    return { ok: false, reason: `stranger could not fetch the page: ${String(error)}` };
  }
  if (page.status !== 200) return { ok: false, reason: `stranger got HTTP ${page.status} for the page` };
  const cache = new Map<string, Promise<Fetched>>();
  return {
    ok: true,
    ...readScripts(page.body, address),
    fetch: (url) => {
      let hit = cache.get(url);
      if (!hit) cache.set(url, (hit = fetcher(url)));
      return hit;
    },
  };
}
