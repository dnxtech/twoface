// Collects every script the main page ran, from DevTools protocol events.
// `send(method, params)` is chrome.debugger.sendCommand in the extension and a raw CDP call in tests.
const EXTENSION_URL = /^(chrome-extension|moz-extension|extensions):/;
const noHash = (url) => url.split('#')[0];

export function createCapture(send) {
  const parsed = new Map();
  const sources = new Map();
  const requested = new Set();
  const fromParser = new Set();
  let mainFrame = '';
  let documentUrl = '';
  // Only a document loaded while every domain was already on is known to be complete: V8 may never report a script
  // that ran earlier, and the network events saying who asked for it are gone.
  let watching = false;
  let complete = false;

  return {
    onEvent(method, params) {
      if (method === 'Debugger.scriptParsed') parsed.set(params.scriptId, params);
      else if (method === 'Network.requestWillBeSent' && params.type === 'Script') {
        const url = noHash(params.request.url);
        requested.add(url);
        if (params.initiator?.type === 'parser') fromParser.add(url);
      } else if (method === 'Page.frameNavigated' && !params.frame.parentId) {
        mainFrame = params.frame.id;
        documentUrl = noHash(params.frame.url);
        for (const set of [parsed, sources, requested, fromParser]) set.clear();
        // a page restored from the back/forward cache runs no scripts again, so none are reported
        complete = watching && params.type !== 'BackForwardCacheRestore';
      }
    },

    async start() {
      await send('Page.enable', {});
      await send('Network.enable', {});
      const { frameTree } = await send('Page.getFrameTree', {});
      mainFrame = frameTree.frame.id;
      documentUrl = noHash(frameTree.frame.url);
      await send('Debugger.enable', {});
      await send('Debugger.setSkipAllPauses', { skip: true });
      watching = true;
    },

    async snapshot() {
      const scripts = new Map();
      for (const [id, script] of [...parsed]) {
        const context = script.executionContextAuxData ?? {};
        if (context.isDefault === false) continue; // extension content scripts
        if (!script.hasSourceURL && EXTENSION_URL.test(script.url)) continue; // wallet's injected provider
        if (!sources.has(id)) {
          const source = await send('Debugger.getScriptSource', { scriptId: id }).then(
            (r) => r.scriptSource,
            () => null,
          );
          sources.set(id, source);
        }
        const source = sources.get(id);
        const url = noHash(script.url);
        let kind = 'external';
        // Anything a stranger cannot be asked for is "eval": run-time code, sourceURL tricks, frames, data: and blob:.
        if (source === null || script.hasSourceURL || (context.frameId && context.frameId !== mainFrame) || !/^https?:/.test(url)) kind = 'eval';
        // Only a script written inside the HTML starts part-way into its file. Its address is not a safe test:
        // a single-page app can rewrite the address while the page is still loading.
        else if (!requested.has(url) && (script.startLine > 0 || script.startColumn > 0)) kind = 'inline';
        const entry = { url, kind, source: source ?? `[source of script ${id} is unavailable]`, fromParser: kind === 'external' && fromParser.has(url) };
        scripts.set(`${kind} ${url} ${entry.source}`, entry);
      }
      return { pageUrl: documentUrl, scripts: [...scripts.values()], complete };
    },
  };
}
