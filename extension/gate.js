// MAIN world, document_start. Best-effort hold on wallet signing requests; the RPC proxy is the hard lock.
((win) => {
  const SIGNING = new Set([
    'eth_sendTransaction', 'eth_sendRawTransaction', 'eth_signTransaction', 'eth_sign', 'personal_sign',
    'eth_signTypedData', 'eth_signTypedData_v3', 'eth_signTypedData_v4', 'wallet_sendCalls',
  ]);
  // taken before any page script runs, so the page cannot swap them
  const dispatch = win.dispatchEvent.bind(win);
  const listen = win.addEventListener.bind(win);
  const Custom = win.CustomEvent;
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const secret = win.crypto.randomUUID();
  const waiting = new Map();
  const wrapped = new WeakSet();
  let nextId = 0;
  let sealed = false;

  const offer = () => sealed || dispatch(new Custom('twoface-secret', { detail: secret }));
  listen('twoface-ready', offer);
  listen(`twoface-ack-${secret}`, () => (sealed = true));
  listen(`twoface-answer-${secret}`, (event) => {
    const answer = parse(event.detail);
    waiting.get(answer.id)?.(answer);
    waiting.delete(answer.id);
  });
  offer();

  const guard = async (method) => {
    const answer = await new Promise((resolve) => {
      const id = ++nextId;
      waiting.set(id, resolve);
      dispatch(new Custom(`twoface-ask-${secret}`, { detail: stringify({ id, method }) }));
    });
    if (!answer.ok) throw Object.assign(new Error(`Twoface held this request: ${answer.why}`), { code: 4001 });
  };
  const lock = (object, name, value) => {
    try {
      Object.defineProperty(object, name, { value, writable: false, configurable: false });
    } catch {
      /* the provider does not allow it; the RPC proxy still applies */
    }
  };

  const wrap = (provider) => {
    if (!provider || typeof provider !== 'object' || wrapped.has(provider)) return;
    wrapped.add(provider);
    const request = provider.request?.bind(provider);
    if (request) {
      lock(provider, 'request', async (args) => {
        // read the method once: a getter must not answer differently after the check
        const call = { method: String(args?.method), params: args?.params };
        if (SIGNING.has(call.method)) await guard(call.method);
        return request(call);
      });
    }
    for (const name of ['send', 'sendAsync']) {
      const original = provider[name]?.bind(provider);
      if (!original) continue;
      lock(provider, name, (payload, second) => {
        const method = String(typeof payload === 'string' ? payload : payload?.method);
        if (!SIGNING.has(method)) return original(payload, second);
        const call = typeof payload === 'string' ? method : { ...payload, method };
        const held = guard(method);
        if (typeof second === 'function') return void held.then(() => original(call, second), second);
        return held.then(() => original(call, second));
      });
    }
  };

  let current = win.ethereum;
  wrap(current);
  const descriptor = Object.getOwnPropertyDescriptor(win, 'ethereum');
  if (!descriptor || descriptor.configurable) {
    Object.defineProperty(win, 'ethereum', {
      configurable: true,
      enumerable: true,
      get: () => current,
      set: (value) => {
        current = value;
        wrap(value);
      },
    });
  }
  listen('eip6963:announceProvider', (event) => wrap(event.detail?.provider), true);
})(window);
