// Isolated world, document_start: relays the gate's questions to the service worker.
(() => {
  let secret;
  addEventListener('twoface-secret', (first) => {
    if (secret) return;
    secret = first.detail;
    addEventListener(`twoface-ask-${secret}`, (event) => {
      const { id, method } = JSON.parse(event.detail);
      const answer = (reply) => dispatchEvent(new CustomEvent(`twoface-answer-${secret}`, { detail: JSON.stringify({ ...reply, id }) }));
      Promise.resolve()
        .then(() => chrome.runtime.sendMessage({ type: 'ask', method }))
        .then(
          (reply) => answer(reply ?? { ok: false, why: 'the extension did not answer' }),
          () => answer({ ok: false, why: 'Twoface was reloaded; reload this page' }),
        );
    });
    dispatchEvent(new CustomEvent(`twoface-ack-${secret}`));
  });
  dispatchEvent(new CustomEvent('twoface-ready'));
})();
