<!-- readme-schema: R1-web-app v1 -->
# Twoface

Blocks a dApp that sends you code strangers don't get.

## Demo

![The block page: code sent only to you](docs/images/block-page.png)

*The block page on the hosted demo: the stranger, over the real Nym mixnet, was served different code.*

**Live demo:** https://demo-production-bcbf3921.up.railway.app (a simulation on BSC testnet; [how to try it](#try-the-demo)).
Recorded results from the real mixnet and BSC testnet are in the [live run evidence](docs/evidence/live/RUN.md) and the
[Nym routing report](docs/routing-report.md).

## What it does

A compromised server can send wallet-draining code to one visitor only. Everyone else sees a clean site, so nobody can
warn that visitor. Twoface is a browser extension that compares the code your tab actually ran with what an anonymous
visitor gets over the Nym mixnet. If they differ, the page is replaced, the wallet is not asked, and the transaction is
not broadcast.

## Quickstart

You need Node 22.18 or newer, Chrome 125 or newer, and a wallet set to BSC testnet. Testnet only: do not use a wallet
that holds real funds.

**1. Start the companion.** It opens the Nym tunnel (4 to 30 seconds) and prints an extension token.

```bash
npm ci --prefix companion
```

```bash
npm --prefix companion start
```

**2. Install the extension.**

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension/` folder.
3. Open the extension's **Details**, then **Extension options**.
4. Paste the token, add the sites to protect (one per line, for example `http://localhost:3000`), and click **Save**.

While a protected tab is open, Chrome shows a banner saying the extension is debugging the browser. That is how Twoface
reads the code the tab ran.

**3. Point your wallet at the companion.** In the wallet's BSC testnet network (chain id 97), set the RPC URL to
`http://127.0.0.1:8787/rpc`. Transactions then go over the mixnet, and Twoface can refuse to broadcast them.

Stop the companion with Ctrl+C. It writes a routing report for the session to `companion/routing-report.md`.

### Try the demo

Protect `https://demo-production-bcbf3921.up.railway.app` in the extension options and open it. The clean page matches the
release recorded on BSC testnet. Press **Target me**: the server now sends the drainer to you and only you, Twoface
asks as a stranger over Nym, gets the clean code, and replaces the page. `/updated/` shows the other case, a bad
release served to everyone, which only the on-chain record can catch.

To run the demo yourself, `npm start --prefix demo` serves it on `http://localhost:3000`. A local demo cannot show the
targeted verdict, because a mixnet visitor cannot reach your `localhost`; the request is held instead.

The first time a protected page is opened in a tab, Twoface may reload it once so that it sees every script.

## Who it is for

Buyers on meme-token launch pages, who connect a wallet to a new site in a hurry and have no way to tell that the code
they were served differs from everyone else's.

## Why it matters

For BNB Chain and launch platforms such as Four.Meme, a hacked or cloned launch page drains the buyers and costs the
platform their trust. Twoface protects the buyer without the site having to enrol, and lets a launchpad that does enrol
publish its release hashes on BSC.

## What is new

Publishing code hashes is not new (see [Prior art](#prior-art)). What Twoface adds: it compares the code your tab
actually ran with what an anonymous stranger is served over a mixnet, and ties the result to wallet signing and
broadcast.

## Credits

Built on [`@nymproject/mix-fetch`](https://www.npmjs.com/package/@nymproject/mix-fetch) (Apache-2.0),
[viem](https://viem.sh) (MIT), [parse5](https://github.com/inikulin/parse5) (MIT) and, for development,
TypeScript (Apache-2.0) and `@types/node` (MIT). Contracts are built and tested with Foundry.

## Built at BNB Privacy Hackathon

Tracks: Nym and Four.meme. All code was written during the event, from 2026-12-25. There is no prior work.

## How it works

1. The extension records every script a protected tab ran, using the DevTools debugger.
2. The companion fetches the same page and scripts over Nym as a stranger: no cookies, another address.
3. A publisher can also record release hashes in `TwofaceRegistry` on BSC testnet.
4. Verdicts: **targeted** (blocked), **unconfirmed** or **unpublished** (held, you decide), **match**.

### Architecture

```
 browser tab ──scripts──▶ extension ──127.0.0.1──▶ companion ──Nym mixnet──▶ the dApp (as a stranger)
      │                       │                        │                 └─▶ BSC testnet RPC, registry
      │ signing request ──held until the verdict──▶    │
 wallet extension ──JSON-RPC, including broadcast──────┘
```

| Part | Does |
|---|---|
| [`extension/`](extension) (Manifest V3, plain JavaScript, no build step) | Records every script the page ran, holds wallet signing requests, shows the block page |
| [`companion/`](companion) (TypeScript, run directly by Node) | Fetches the stranger's view over Nym, reads the registry, decides the verdict, proxies wallet RPC, logs every outbound flow |
| [`contracts/`](contracts) (Foundry) | `TwofaceRegistry` (release hashes) and `MemeToken` for the demo |
| [`demo/`](demo) (Node, no framework) | A meme-token buy page on a server that can turn hostile for the visitor who asks |

The extension stays thin: every decision is made in the companion, where it is tested.

### How a check works

1. The extension records each parsed script (external, inline, eval) and whether the HTML itself requested it. A
   capture that started after the page had already run is thrown away and the page is reloaded once.
2. It sends the list to the companion on load and again at every signing request.
3. If the site has a pinned publisher, the companion asks the registry (one `eth_call` over Nym). All published: allow.
4. Otherwise it fetches the page (query and fragment removed, no cookies) and the unpublished scripts over Nym and
   compares SHA-256 of the text, newlines normalised.

| Page verdict | When | Effect |
|---|---|---|
| `targeted` | an external script differs from the stranger's | block page replaces the tab; broadcasts refused; no override |
| `unconfirmed` | an inline script differs, or anything could not be checked | signing held; you may allow it after seeing the code |
| `unpublished` | a publisher is pinned, the code is not published, the stranger gets the same | signing held; you may allow it; "changed for everyone" |
| `match` | otherwise | signing allowed |

If no script at all was captured, the verdict is `unconfirmed`: a failed capture must not read as clean. If the tunnel
is down or the companion is not running, signing on protected sites is held. There is no clearnet fallback.

### Enforcement, strongest first

1. **RPC proxy (hard, for transactions).** `eth_sendRawTransaction` waits while a check is pending and is refused after
   `targeted`, or while an `unconfirmed` or `unpublished` verdict is not allowed by you. A page cannot change the
   wallet's RPC silently.
2. **Block page.** On `targeted` the extension navigates the tab away, ending the hostile page.
3. **Wallet hold (best effort).** A script that runs before the page wraps the wallet provider's signing methods. A page
   that talks to the wallet extension directly can get around it, so off-chain signatures are protected less than
   transactions.

The proxy is a second lock, not a standalone firewall: if the extension reports nothing, it forwards.

### What goes over the mixnet

| Flow | Route | Why |
|---|---|---|
| Stranger fetch of page and scripts | mixnet | the check itself |
| Registry reads | mixnet | would otherwise reveal which site you use |
| Wallet JSON-RPC sent to the companion, including broadcast | mixnet | your address is not exposed to the RPC provider |
| Extension to companion | loopback | never leaves the computer |
| Nym API and gateway connection | clearnet | needed to reach the mixnet |
| One IP echo at start-up | clearnet and mixnet | shows the source address with and without |
| The browser loading the dApp | clearnet | it is the thing under test, not a Twoface request |
| The wallet extension's own services | clearnet | outside Twoface's control |

After the tunnel is up, the companion destroys and records any new TCP socket to a destination not used during set-up.
UDP is not covered. Local and private addresses are never sent to the mixnet. The measured report is in
[docs/routing-report.md](docs/routing-report.md).

### Privacy model

| Who | Learns | Does not learn |
|---|---|---|
| The dApp's server | your normal browser visit, plus a second, cookie-less visit from a Nym exit | that the second visit is yours, unless it links the two by timing |
| The BSC RPC provider | the calls and the signed transaction, arriving from a Nym exit | your network address, for calls sent through the companion |
| The Nym gateway | your network address | where your requests go |
| The Nym exit | which host is contacted | your network address |
| The IP echo service | your network address, once at start-up | what you do afterwards |

The extension sends the text of scripts only to the companion on your own computer. Check requests need the token the
companion printed. The wallet RPC path takes no token; it listens on this computer only and refuses calls from web pages.

**Threat caught:** code served only to you, chosen by address, cookies, wallet session or browser fingerprint; and code
changed for everyone on a site with a pinned publisher.

### What it does not catch

- Data-only attacks, such as a swapped address in an API reply while the code is unchanged.
- Code that is the same for everyone but acts on your address, on a site with no publisher.
- An attacker who also serves the drainer to Nym exits, on a site with no publisher.
- An attacker who sees the mixnet fetch arrive after your visit and adapts.
- Code in cross-origin frames or workers; HTML event-handler attributes are not verified.
- A site with a pinned publisher and inline scripts is always held as unpublished: `publish.ts` records files only.
- Off-chain signatures from a page that talks to the wallet extension directly.
- A compromised browser, extension, computer or release key.

It is not claimed that Twoface would have stopped the 2025 Safe/Bybit attack. The contracts are unaudited.

### Misuse and privacy

The debugger permission can read everything in a tab it attaches to. Twoface attaches only to sites you list. The
demo's hostile server is a simulation on testnet with a worthless token, and it attacks only a visitor who presses
"Target me" or opens the bad release at `/updated/`.

### Performance

Measured over the public mixnet on 2026-12-26: the tunnel opens in about 30 seconds; a release match took 1 to 5
seconds; the targeted verdict on the demo took 3 seconds; comparing a small public site took 20 to 30 seconds; a
broadcast or a registry read takes 1 to 2 seconds once warm, and the first request to a new host far longer. Throughput is about 8 KB/s, so a large dApp with several megabytes
of script takes many minutes unless its publisher records releases.

### Evidence

- [Live run over the real mixnet](docs/evidence/live/RUN.md): matches, a testnet purchase broadcast through the mixnet,
  a targeted visitor blocked, a bad release held, and the faults the runs found
- [Nym routing report](docs/routing-report.md): each flow, its route and latency
- [First-day probes](docs/evidence/day1/RESULTS.md): why Twoface compares the code the tab ran instead of fetching twice
- [Deployments](docs/deployments.md): contracts and transactions on BSC testnet

Not yet tested: the whole flow with a real wallet and the installed extension, and pages with megabytes of script.
MetaMask's provider was checked to accept the wallet hold.

### Prior art

Meta's Code Verify and WEBCAT check web code against published hashes, and FadeLink Verify does so against a
transparency log. They need the site to enrol. Twoface adds the stranger comparison, which needs nothing from the site,
and ties it to wallet signing. The search behind this comparison was short, not exhaustive.

### For launchpad operators

An OpenFour Boost style launchpad can publish its release hashes as a deploy step with `companion/src/publish.ts`.
Twoface does not yet integrate with OpenFour contracts.

## Tech stack

Chrome extension (Manifest V3, plain JavaScript) · Node 22.18+ and TypeScript · `@nymproject/mix-fetch` · viem ·
parse5 · Solidity 0.8.28 with Foundry · BSC testnet.

## Run locally

Every test, in one command. It needs Node 22.18+, Chrome and [Foundry](https://getfoundry.sh); port 8787 must be free.

```bash
scripts/test.sh
```

It runs the companion, demo and wallet-hold tests, the browser tests in headless Chrome, and the contract tests. None
of them use the mixnet. In the end-to-end test a direct fetch stands in for the mixnet stranger, and a small test
extension stands in for the wallet.

| Variable | Used by | Purpose |
|---|---|---|
| `TWOFACE_TOKEN` | companion | fixed extension token instead of a random one |
| `RELEASE_PK` | `publish.ts` | publisher's testnet release key |
| `PORT`, `CLIENT_IP_HEADER` | demo | port; header your host puts the visitor's address in (`x-real-ip` on Railway) |
| `TOKEN_ADDRESS`, `ATTACKER_ADDRESS` | demo | token contract; address the simulated drainer approves |
| `CHROME` | tests | path to Chrome if not in the default place |

To publish a release for your own site, with the key of the address pinned in `companion/twoface.config.json`:

```bash
node companion/src/publish.ts 0xe7f3Be296734f850Eb65C120D3e3463540f48B8E https://your.site https://your.site/app.js
```

## Contract addresses

| network | address | explorer |
|---|---|---|
| BSC testnet, TwofaceRegistry | `0xe7f3Be296734f850Eb65C120D3e3463540f48B8E` | [BscScan](https://testnet.bscscan.com/address/0xe7f3Be296734f850Eb65C120D3e3463540f48B8E) |
| BSC testnet, MemeToken | `0x4CA161822e8e89f5c27A2a2C280c911cdFc19885` | [BscScan](https://testnet.bscscan.com/address/0x4CA161822e8e89f5c27A2a2C280c911cdFc19885) |

## Roadmap

- Check event-handler attributes and frames.
- Several tunnels and a shared cache of stranger hashes for large dApps.
- Random delay and more than one exit, so the stranger fetch is harder to spot.

## License

MIT
