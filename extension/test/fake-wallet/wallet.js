// Stands in for a wallet extension's injected provider; records what reaches it in the DOM.
window.ethereum = {
  request: async ({ method }) => {
    const seen = document.documentElement.dataset;
    seen.wallet = `${seen.wallet ?? ''} ${method}`;
    return method === 'eth_requestAccounts' ? ['0x1111111111111111111111111111111111111111'] : '0xfeed';
  },
};
