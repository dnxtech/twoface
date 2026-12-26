# Day-1 check and feasibility probes, 2026-12-25

Run on macOS, Node 26.12.0, `@nymproject/mix-fetch` 3.1.2, BSC testnet public RPC.
One run each, so treat timings as indicative. IPs are masked.

## Day-1 check: PASS
`probe.mjs`: direct fetch left from the home connection's address, mixFetch from a different one (37.221.x.x) (IP echo: api.ipify.org).
The check called for one mixFetch of the demo server; none existed yet, so a public IP echo stood in.
Repeat against the demo server once it is deployed.

- Tunnel setup 7.8 s (7.3 s and 11.2 s in later runs).
- Clearnet sockets during setup: validator.nymtech.net and one gateway. During mixnet requests: none
  (seen through Node's `net.client.socket` diagnostics channel).

## Throughput (`speed.mjs`)
| Request | default profile | cover + Poisson traffic off, more reply SURBs |
|---|---|---|
| first RPC call | 9.4 s | 14.8 s |
| later RPC calls | 0.7 - 1.8 s | 0.73 - 0.82 s |
| 670 KB script | 81.7 s (8.0 KB/s) | 64.2 s (10.2 KB/s) |
| 3 scripts in parallel (292 KB) | 18.1 s wall | 20.5 s wall |

Weakening traffic-analysis protection buys little, so the design keeps the default profile.

## A real BNB dApp (`weight.mjs`)
pancake.xyz/swap references 23 external scripts, 6.9 MB decoded. At the measured 8 KB/s that is about 14 minutes.
Two direct fetches returned identical HTML and scripts. In `probe.mjs` the direct and mixnet HTML of
pancakeswap.finance had equal length and different hashes; cause not examined.

## Capture spike (`capture.mjs`, output in capture-output.txt): fetching twice misses a targeted attack
A local server sent the drainer only to requests carrying the browser's `Sec-Fetch-Dest: script` header.
- A second fetch from the same machine and IP got the clean file, so "fetch as you" reports no difference.
- Headless Chrome ran the drainer, and the DevTools `Debugger` domain returned it, plus the inline,
  lazy-loaded and eval'd scripts, even though it attached after the page had run.
- Not yet tested: the same calls through an extension's `chrome.debugger` API.
