# Live run evidence

2026-12-26, real Nym mixnet, BSC testnet, hosted demo at https://demo-production-bcbf3921.up.railway.app. Times are seconds since the companion started.
The browser was headless Chrome with the unpacked extension and a test wallet, not MetaMask.

| t | Step | Result |
|---|---|---|
| 30.6 | companion up, mixnet tunnel open | |
| 36.2 | hosted demo, clean page | **match** in 4.4 s; `app.js` and `page.js` are in the publisher's on-chain release |
| 37.3 | purchase | reached the wallet |
| 69.1 | a real public site we do not control | **match** in 30.3 s; the stranger got identical bytes of `hn.js` |
| 74.3 | real testnet purchase | broadcast through the mixnet in 2.3 s, [0x508388ac…](https://testnet.bscscan.com/tx/0x508388ac401b61daa8ee6d1765dcc6d915d006ad33883aabb77acc091b311c9b) |
| 75.1 | its receipt, read through the mixnet | status `0x1`, block 150718666 |
| 91.0 | `/updated/`: a bad release served to everyone | **unpublished** in 15.9 s; the stranger saw the same code, the registry did not have it |
| 96.0 | signing request, then broadcast | held, wallet not reached; broadcast refused |
| 107.0 | **this visitor targeted** | **targeted** in 3.3 s: the stranger, over the mixnet, was served different bytes; the tab was replaced by the block page |
| 107.6 | broadcast afterwards | refused: "a protected tab was sent code that strangers do not get" |

The attack is a simulation: the demo server is ours and its drainer requests an approval of a worthless demo token. The
detection is not simulated: the stranger in the targeted row is a real fetch over the mixnet.

## Found by earlier runs and fixed

1. A local address would have been sent to a Nym exit node. It is now refused.
2. The "held" page offered to allow code it did not show.
3. On a tab's first load the debugger attached late and could miss scripts; such a capture is now discarded and the page reloaded once.

## Not covered

MetaMask with the installed extension, and pages with megabytes of script.
