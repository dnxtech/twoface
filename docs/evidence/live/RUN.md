# Live run evidence

Run started 2026-12-26T08:50:11.727Z (UTC), committed code, real Nym mixnet, BSC testnet. Times are seconds since start.

| t | Step | Result |
|---|---|---|
| 26.2 | companion up, mixnet tunnel open |  |
| 28.2 | clean demo checked | seconds: 0.772, state: match, held: False; app.js = published; page.js = published |
| 29.7 | clean purchase reached the fake wallet | seconds: 1.267 |
| 50.5 | real public site checked | site: https://news.ycombinator.com, seconds: 19.271, state: match, held: False; hn.js = same |
| 54.2 | purchase broadcast through the mixnet | seconds: 0.806, tx: 0x7da5eae3db8d23401ffaf240f6126f2432a082df5128440db60e8c890a88fb1e |
| 55.3 | receipt read through the mixnet | status: 0x1, block: 150697917 |
| 57.4 | hostile demo checked (local demo, real mixnet) | seconds: 1.016, state: unconfirmed, held: True; app.js = unknown; page.js = published |
| 58.4 | signing request held | page: Twoface held this request: this site sent you code that could not be confirmed, wallet: not reached |
| 58.4 | broadcast while held | answer: Twoface blocked this transaction: code in a protected tab is not confirmed |

## The targeted case

The demo is not hosted, so no mixnet exit can reach it. In a separate run, a direct local fetch without browser headers stood in for the stranger (**simulated stranger**): the verdict was targeted, the tab was replaced by the block page, and `eth_sendRawTransaction` was refused with "a protected tab was sent code that strangers do not get".

## Found by these runs and fixed

1. A local address would have been sent to a Nym exit node. It is now refused.
2. The "held" page offered to allow code it did not show.
3. On a tab's first load the debugger attached late and could miss scripts; such a capture is now discarded and the page reloaded once.

## Not covered

MetaMask, the hosted demo, the targeted case over the real mixnet, and pages with megabytes of script.
