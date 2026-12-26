# Nym routing report

Source IP without the mixnet: 110.x.x.x. Through the mixnet: 185.x.x.x (latency run below; only the first octet is shown).
In the live session tabled next, the mixnet address was 37.221.x.x.

| Flow | Host | Route | Reason | Count | Median ms | Failed |
|---|---|---|---|---|---|---|
| source IP check | api.ipify.org | clearnet | with and without proof for this report | 1 | 336 | 0 |
| source IP check | api.ipify.org | mixnet | with and without proof for this report | 1 | 5470 | 0 |
| RPC eth_blockNumber | data-seed-prebsc-1-s1.bnbchain.org:8545 | mixnet | wallet or registry JSON-RPC | 1 | 13343 | 0 |
| RPC eth_call | data-seed-prebsc-1-s1.bnbchain.org:8545 | mixnet | wallet or registry JSON-RPC | 6 | 799 | 0 |
| stranger page fetch | news.ycombinator.com | mixnet | the check itself | 1 | 23546 | 0 |
| stranger script fetch | news.ycombinator.com | mixnet | the check itself | 1 | 4495 | 0 |
| RPC eth_sendRawTransaction | data-seed-prebsc-1-s1.bnbchain.org:8545 | mixnet | wallet or registry JSON-RPC | 1 | 2338 | 0 |
| RPC eth_getTransactionReceipt | data-seed-prebsc-1-s1.bnbchain.org:8545 | mixnet | wallet or registry JSON-RPC | 1 | 586 | 0 |
| stranger page fetch | demo-production-bcbf3921.up.railway.app | mixnet | the check itself | 3 | 2589 | 0 |
| stranger script fetch | demo-production-bcbf3921.up.railway.app | mixnet | the check itself | 2 | 3038 | 0 |
| reach the mixnet (Nym API, gateway) | validator.nymtech.net, nym-exit.nl-20.silentriver.foo | clearnet | needed to build the tunnel | | | |
| extension to companion, wallet to RPC proxy | 127.0.0.1 | loopback | never leaves this machine | | | |
| the browser loading the dApp | the dApp's hosts | clearnet | it is the thing under test, not a Twoface request | | | |
| the wallet extension's own services | wallet vendor | clearnet | outside Twoface's control | | | |

## Latency with and without the mixnet

Same requests, same machine, 2026-12-26. Median of 5 after one warm-up request. `node companion/src/latency.ts` repeats it.

| Flow | Without mixnet, ms | Through mixnet, ms |
|---|---|---|
| RPC `eth_blockNumber` (BSC testnet) | 176 | 688 |
| RPC `eth_getCode`, the registry (BSC testnet) | 175 | 1275 |
| stranger page fetch, hosted demo | 341 | 920 |
| stranger script fetch, hosted demo | 342 | 1107 |
| stranger page fetch, news.ycombinator.com | 249 | 10794 |

Direct requests are made first, because the guard below refuses new direct connections once the tunnel is up. They are
measurements only; Twoface itself never sends these flows outside the mixnet. One run on one network: indicative.

## Bypass prevention

After tunnel set-up the companion destroys any new TCP socket to a host or address it did not use during set-up
(Node's `net.client.socket` diagnostics channel). UDP is not covered.
Blocked attempts in this run: 0, and 0 in the latency run.
The guard is shown refusing a new connection in `companion/test/flows.test.ts`
("the guard allows set-up peers and destroys anything new afterwards").

## How this run was produced

2026-12-26, BSC testnet. The companion was `node src/main.ts`, unmodified, on the public Nym mixnet. The extension ran
unpacked in headless Chrome with a copy of the test wallet in `extension/test/fake-wallet` (not MetaMask). The sites
checked were the hosted demo (https://demo-production-bcbf3921.up.railway.app) and `news.ycombinator.com`.

- One real testnet purchase was signed by a script and handed to the companion's `/rpc`, which broadcast it over the
  mixnet. The script looked up the nonce and gas price directly, which a wallet pointed at the proxy would not.
- Publishing the release, deploying the contracts and uploading the demo are the publisher's own steps and used the
  ordinary internet.
- The first `eth_blockNumber` is the warm-up: the first request to a new host over the mixnet is slow.
