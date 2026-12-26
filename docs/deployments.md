# Deployments (BSC testnet, chain 97)

Deployed 2026-12-26 with a testnet-only key. Solidity 0.8.28, optimiser on. Source is not yet verified on the explorer.

| Contract | Address | Deploy transaction |
|---|---|---|
| TwofaceRegistry | [0xe7f3Be296734f850Eb65C120D3e3463540f48B8E](https://testnet.bscscan.com/address/0xe7f3Be296734f850Eb65C120D3e3463540f48B8E) | [0xe16dc2ef…](https://testnet.bscscan.com/tx/0xe16dc2ef7a91df880c050c2b0a4736b4379a9e22cb8368c538248b439de20257) |
| MemeToken (demo, worthless) | [0x4CA161822e8e89f5c27A2a2C280c911cdFc19885](https://testnet.bscscan.com/address/0x4CA161822e8e89f5c27A2a2C280c911cdFc19885) | [0x38c8f7fa…](https://testnet.bscscan.com/tx/0x38c8f7faf4bbae5353847e849914f5e8f5315d066f6d3c9e4d20974190a78454) |

Publisher address for releases: `0xcCea8CF07421d5fce2e5Ff0ba3245f138Aa18f13`.

| Release | Scripts | Transaction |
|---|---|---|
| `http://localhost:3000` | `app.js`, `page.js` | [0x86733ce0…](https://testnet.bscscan.com/tx/0x86733ce05df4c7306c8e2bb8fc5e3f272d577b21acd188c1a3a62d7cba87b3f1) |
| `https://demo-production-bcbf3921.up.railway.app` | `app.js`, `page.js` | [0x28fd6152…](https://testnet.bscscan.com/tx/0x28fd6152fc67fae1773915166c32acabfe8627fa8f295f02077dfe2613b9598b) |

A live purchase sent through the companion: [0x508388ac…](https://testnet.bscscan.com/tx/0x508388ac401b61daa8ee6d1765dcc6d915d006ad33883aabb77acc091b311c9b).

## Demo host

https://demo-production-bcbf3921.up.railway.app (Railway, `demo/` folder only). The attack on it is a simulation: it targets only a visitor who presses
"Target me", for 10 minutes, and `/updated/` serves the bad release to everyone who opens it.

`scripts/host-demo.sh` repeats the upload. For a new address, publish its release and add it to
`companion/twoface.config.json`; the script prints both commands.
