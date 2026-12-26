const CONFIG = __CONFIG__;
const status = document.getElementById('status');
const say = (text) => (status.textContent = text);

document.getElementById('buy').onclick = async () => {
  try {
    const [from] = await window.ethereum.request({ method: 'eth_requestAccounts' });
    await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x61' }] });
    // buy() payable, 0.001 tBNB
    const hash = await window.ethereum.request({
      method: 'eth_sendTransaction',
      params: [{ from, to: CONFIG.token, value: '0x38d7ea4c68000', data: '0xa6f2ae3a' }],
    });
    say(`Bought: https://testnet.bscscan.com/tx/${hash}`);
  } catch (error) {
    say(error.message);
  }
};
