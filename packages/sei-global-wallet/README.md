<div align="center">

# @sei-js/sei-global-wallet

[![npm version](https://badge.fury.io/js/@sei-js%2Fsei-global-wallet.svg)](https://badge.fury.io/js/@sei-js%2Fsei-global-wallet)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](https://opensource.org/licenses/ISC)
[![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Sei Network](https://img.shields.io/badge/Sei-Network-red)](https://sei.io)

**Universal wallet connections using the EIP-6963 standard**

[GitHub](https://github.com/sei-protocol/sei-js) • [NPM](https://www.npmjs.com/package/@sei-js/sei-global-wallet) • [Telegram](https://t.me/+LPW_1djQwRQwMzlk)

</div>

> [!WARNING]
> **Temporary consumer security waiver:** Dynamic Global Wallet Client transitively pins vulnerable `axios`, `sharp`, `uuid`, and `zod` as of 4.96.3, the current floor.
> Dependency overrides are root-only in both npm and Bun; this package cannot propagate them to your application. Add the overrides below before installing, and drop them once your install resolves a Dynamic release that corrects those pins.

## Required consumer overrides

Dependency overrides are root-only; this package cannot propagate them to an application. npm and Bun require different policies.

Complete npm root overrides when the optional AA path is not enabled:
```json
{
	"overrides": {
		"axios": "1.20.0",
		"sharp": "0.35.5",
		"uuid": "11.1.1",
		"viem": {
			"ws": "8.23.1"
		},
		"zod": "4.6.7"
	}
}
```

Complete Bun root overrides. The block is the same with or without the optional AA path, because Bun cannot do nested overrides and must not globally override `bn.js` or `ws`:
```json
{
	"overrides": {
		"axios": "1.20.0",
		"sharp": "0.35.5",
		"uuid": "11.1.1",
		"zod": "4.6.7"
	}
}
```

The Axios, Sharp, UUID, and Zod overrides are temporary until Dynamic updates its exact transitive pins:

- Dynamic pins `axios@1.16.0` exactly, and `1.20.0` is the first release outside every advisory reported against it. The high-severity Axios issues are in Node-only transports (the HTTP adapter, opt-in HTTP/2, and `NO_PROXY` handling) or are prototype-pollution gadgets that need a separate pollution primitive in the same process. Browser wallet paths do not use the Node transports, which reduces exploitability but does not make the vulnerable install acceptable; the `toFormData` and fetch-adapter gadgets apply in browsers too.
- `@dynamic-labs/iconic` pins `sharp@0.35.0` exactly, and `0.35.5` is the first release outside both high-severity Sharp advisories against it: the bundled libheif heap overflow `GHSA-rgj7-g3m4-5g8c`, triggered by decoding untrusted HEIF input, and the bundled librsvg memory bug `GHSA-wq5f-xc86-pv6w` (CVE-2026-96889), triggered by decoding untrusted SVG input, which can lead to remote code execution on glibc-based Linux. No wallet path decodes images, and `sharp` is a build-time image dependency that never reaches a browser bundle. The override is a patch-level move within `0.35.x`, so it carries no API change.
- The UUID issue affects the v3, v5, and v6 buffer APIs. Dynamic's observed call sites use UUID v4, which reduces exploitability but does not clear the audit finding.
- `@dynamic-labs-sdk/client` and `@dynamic-labs/wallet-book` pin `zod@4.0.5` exactly, inside the high-severity `GHSA-mrhx-c7xc-m3w5` (CVSS 7.5): an array schema without a length constraint records an issue for every failing element, so one large array can exhaust memory. `4.6.6` is the first fixed release, and the override uses `4.6.7`, the current one, which stays on Zod 4. Because the override is global, it also moves any Zod 3 dependency of your application onto Zod 4, such as the `zod@3.22.4` that `@reown/appkit-wallet` pins under wagmi's WalletConnect connector. If you have one, scope the override on npm to the two Dynamic packages instead, as `"@dynamic-labs-sdk/client": { "zod": "4.6.7" }` and `"@dynamic-labs/wallet-book": { "zod": "4.6.7" }`; Bun cannot scope overrides.

Applications using the optional `./zerodev` / Dynamic account-abstraction path must also replace the vulnerable exact `bn.js@4.11.6` copies used by `ethjs-unit` and `number-to-bn`. The complete npm root override block is:
```json
{
	"overrides": {
		"axios": "1.20.0",
		"ethjs-unit": {
			"bn.js": "4.12.5"
		},
		"number-to-bn": {
			"bn.js": "4.12.5"
		},
		"sharp": "0.35.5",
		"uuid": "11.1.1",
		"viem": {
			"ws": "8.23.1"
		},
		"zod": "4.6.7"
	}
}
```

Bun 1.3.14 does not support nested overrides. Do **not** globally override `bn.js` or `ws`: Solana/borsh require bn5 while Jayson requires ws7. Bun's complete root override block is therefore the same with or without the optional AA path.

For npm, scoped `bn.js@4.12.5` stays on the legacy dependencies' expected major while Solana resolves `bn.js@5.2.5`. Viem pins `ws` exactly, and every release before 2.58.10, back to 2.7.12 (the floor of this package's `viem` peer range), pins one inside the high-severity `GHSA-37g9-w4hg-h9qr` (CVSS 7.5), memory exhaustion through unbounded automatic pong responses in `ws` 8.0.0 through 8.22.2. That includes `ws@8.21.0`, which every Viem from 2.54.2 until 2.58.10 pins, and Dynamic 4.104.0 and later accept any of those releases. Scoped `ws@8.23.1` moves the ws8 subtree of those Viem releases out of it, while Jayson keeps a ws7 release from its `^7.5.10` range. Viem 2.58.10 pins `ws@8.23.1` itself, so there the override changes nothing. The override is exact, so it would also hold a later Viem that pins a newer `ws` back on `8.23.1`; raise or drop it when you upgrade to one. With the overrides above, a wallet-only npm install audits clean; the optional AA path carries the three `stream-json` advisories described below, on npm and Bun alike.

The verifier builds its browser consumer against `viem@2.58.10`. Dynamic 4.104.0 raised its `viem` peer to `^2.54.2`, and 2.58.10 is the first release in that range that pins a `ws` outside `GHSA-37g9-w4hg-h9qr`, which matters on Bun, where the scoped `ws` override is unavailable. Every Viem in that range depends on an Ox whose Tempo `VirtualMaster` miner loads `node:worker_threads` for its Node worker pool, so Vite warns that it externalized `node:worker_threads` for `ox/_esm/tempo/internal/virtualMasterPool.js`. No wallet path reaches the miner, and it is tree-shaken out of the bundle. The verifier tolerates that one warning, and still fails if Vite externalizes `node:worker_threads` for any other module or if a browser or edge bundle contains a `worker_threads` path. The published `viem` peer range stays `^2.7.12`. If your own Vite build prints the same warning, it comes from Viem's Ox dependency rather than this package.

Three advisories on the optional AA path have no fix any override can reach, on either package manager. All three are on `stream-json@1.9.1`, which the Solana RPC client's `jayson` requires as CommonJS. Every release outside them is ESM-only under a moved `src/` layout (`3.5.0` onward for the first, `3.6.0` onward for the other two), so overriding `stream-json` to a fixed version replaces the advisories with a `MODULE_NOT_FOUND` on `jayson`'s own require. `jayson` loads `stream-json` only in its TCP and TLS transports, and the Solana RPC client uses `jayson/lib/client/browser`, which never does:

- `GHSA-528h-pc64-c93x` — moderate, CVSS 6.2. An `O(depth²)` slowdown in the `pick`/`ignore`/`filter`/`replace` filters, reachable only by feeding crafted deeply nested JSON through them, which no wallet path does.
- `GHSA-hqr4-qq8f-hg3x` — moderate, CVSS 6.2. A quadratic re-scan of long comments in the JSONC parser and verifier. `stream-json@1.9.1` ships no JSONC parser, so the advisory matches it by version range only.
- `GHSA-mjw6-4jj6-33hc` — moderate, CVSS 5.1. A `__proto__` key in streamed JSON replaces the prototype of the object `Assembler` builds. `jayson` parses streams that way only in its TCP and TLS transports.

For Bun, scoped overrides are unavailable, so the waiver also accepts this advisory that npm resolves with the scoped blocks above, while preserving compatible majors:

- `GHSA-378v-28hj-76wf` on `bn.js@4.11.6` — moderate, CVSS 5.3.

Viem's `ws` advisories `GHSA-58qx-3vcg-4xpx`, `GHSA-96hv-2xvq-fx4p`, and `GHSA-37g9-w4hg-h9qr` are not waived, because the verified Viem 2.58.10 pins the fixed `ws@8.23.1`. A Bun application that holds an older Viem should upgrade it rather than override `ws` globally: Jayson remains on ws7, and globally forcing ws8 would violate that major contract. The verifier fails on any advisory outside each waiver, and reports rather than fails when one of them stops being reported, so an upstream fix or a withdrawn advisory never turns an unrelated pull request red. The wallet-only npm consumer is held to a strictly clean audit with no waiver at all, so nothing here excuses a finding that a default install would hand an application.

## Quick start

```bash
npm install @sei-js/sei-global-wallet
```

Then import the side-effect entrypoint to register with EIP-6963:

```javascript
import '@sei-js/sei-global-wallet/eip6963';
```

This single import enables Sei Global Wallet across all compatible wallet libraries (RainbowKit, ConnectKit, Web3-React, Wagmi, etc.).

The entrypoint dispatches the required initial `eip6963:announceProvider` event and re-announces for every `eip6963:requestProvider` event. It is safe to import during SSR; registration occurs only in a browser.

## Entrypoints

- `@sei-js/sei-global-wallet` exports the configured wallet client and Dynamic wallet features.
- `@sei-js/sei-global-wallet/eip6963` registers the EIP-6963 provider and exports registration, cleanup, and stable provider-info helpers.
- `@sei-js/sei-global-wallet/ethereum` exports `createEIP1193Provider`.
- `@sei-js/sei-global-wallet/solana` registers the wallet-standard provider and exports `createSolanaWallet` and `registerSolanaStandard`.
- `@sei-js/sei-global-wallet/zerodev` exports `createKernelClient`.

All entrypoints are ESM-only. Consumers do not need Vite, esbuild, or other bundler shims.

### Globals installed on import

Dynamic 4.x reads Node-style globals, so importing any entrypoint of this package defines them on `globalThis` when they are absent:

- `globalThis.global`, aliased to `globalThis`.
- `globalThis.process`, set to a copy of the `process/browser.js` shim with `env.NODE_ENV` set to `production` (the `process/browser.js` module singleton is left unchanged).

Both are `configurable` and `writable`, and neither is installed when the consumer or runtime already defines it. `NODE_ENV` is set because the browser shim ships an empty `env`, and libraries that branch on `process.env.NODE_ENV !== 'production'` would otherwise take their development path inside a production bundle. These are true globals, so every library loaded afterwards observes them; if your application needs different values, define `global` and `process` before importing this package and they will be left alone.

## Optional peer versions

Install only the peers needed by the subpaths your application uses. The declared ranges stay deliberately wide, because an optional peer still fails `npm install` with `ERESOLVE` once your application has the package at a version outside the range. The **verified** column is the version set the release checks install; the Dynamic AA entry tracks the client version resolved from the registry.

| Peer | Declared range | Verified against | Needed by |
| --- | --- | --- | --- |
| `viem` | `^2.7.12` | `2.58.10` | `./zerodev`, Dynamic AA |
| `@dynamic-labs/ethereum-aa` | `^4.15.0` | `4.96.3+` (exact client match) | `./zerodev` |
| `@zerodev/sdk` | `^5.4.36` | `5.5.7` | `./zerodev` |
| `@solana/web3.js` | `^1.92.1` | `1.98.1` | `./solana` |
| `@solana/wallet-standard-features` | `^1.2.0` | `^1.2.0` | `./solana` |
| `@wallet-standard/base` | `^1.0.1` | `^1.0.1` | `./solana` |
| `@wallet-standard/features` | `^1.0.3` | `^1.0.3` | `./solana` |
| `@wallet-standard/wallet` | `^1.1.0` | `^1.1.0` | `./solana` |

> [!NOTE]
> Dynamic pins several of these exactly for itself, so a version outside the verified column can still be rejected by Dynamic's own peer contract during install, and is not covered by this package's checks. Prefer the verified versions; the wide ranges exist so that upgrading this package never breaks an install on its own.
>
> `@dynamic-labs/ethereum-aa` is the strictest of them, because Dynamic pins it to its client's exact version. Since `@dynamic-labs/global-wallet-client` is a range here, pinning an older `@dynamic-labs/ethereum-aa` than the client npm resolves does not fail the install: npm cannot place that exact peer beside your older copy, so it nests a second Dynamic runtime under this package instead. Keep it on the exact version the resolved client asks for; `bun run test:sei-global-wallet-release` prints both versions at startup.
>
> Dynamic also declares an optional `zksync-sso@0.2.0` peer for its zkSync path. This package does not redeclare it, so npm surfaces that requirement from Dynamic directly.

Two dependencies exist for transitive resolution rather than for this package's own source, so neither is removable despite nothing here importing them:

- `@wallet-standard/wallet`, because Dynamic's `./solana` module imports it, so `@sei-js/sei-global-wallet/solana` needs it present at runtime.
- `events`, because `@zerodev/sdk` imports the bare `events` specifier. Bundling the `./zerodev` path for the browser fails with `Could not resolve "events"` unless that polyfill is in the tree. This only helps hoisted layouts (npm, Bun). Under pnpm's default isolated `node_modules` or Yarn PnP, `events` installed for `@sei-js/sei-global-wallet` is not on `@zerodev/sdk`'s resolution path, so those users still need a bundler alias or an application-level `events` dependency.

The root, `./eip6963`, and `./ethereum` entrypoints need no optional peer at all, including for type resolution. The release verifier typechecks them with `skipLibCheck: false` in a consumer that installs nothing but this package, so a published declaration that referenced a type from an uninstalled peer would fail the check.

`@dynamic-labs/global-wallet-client` is a `^4.96.3` dependency rather than an exact pin, so applications inherit Dynamic's transitive fixes without waiting for a release here. This repository's lockfile pins the exact version it tests. The consumer checks instead resolve that range against the registry on every run, so a Dynamic patch published inside it is exercised the way an application would actually receive it.

A full Bun lockfile regeneration showed that the previous isolated Dynamic 4.96.1 subtree beneath `@dynamic-labs-wallet/browser-wallet-client@1.0.92` was stale: its `^4.81.0` ranges resolve compatibly without it. The verifier now asserts that no `@dynamic-labs/*` package resolves to more than one version, in npm and Bun graphs and in browser bundles, which stays meaningful across Dynamic upgrades.

## Brand asset

The EIP-6963 and wallet-standard icon is an exact, unrecolored data-URI encoding of the square black
[official Sei mark](https://github.com/sei-protocol/sei-docs/blob/8710d6078058bdf67ec704b346f75ee9883e25ea/assets/brand/logo/sei-mark.svg)
from the [Sei brand kit](https://brand.sei.io/). Its proportions, paths, and `#000000` fill are unchanged.
The pinned source includes its terminal newline and has SHA-256 `e288cd08b510afbc19f1ea85c990397de2cad2077459a6833d64e26f86b761fa`.

## Release verification

The dedicated `Sei Global Wallet Consumer Smoke` workflow runs on wallet-related paths for pull requests and for pushes to `main` (so the publishing commit is gated too), daily on a schedule to catch registry and advisory drift, and on demand with `workflow_dispatch`. It executes `bun run test:sei-global-wallet-release`, including an audit-clean wallet-only npm consumer, waiver-aware full npm and Bun consumers, the override blocks documented above matching the sets it installs, declarations that resolve with no optional peer installed, native and bundled edge-like SSR, real local ZeroDev provider operations in esbuild/Vite, dependency graphs, and package contents. Regular package tests remain deterministic and do not perform clean consumer installs.

`SEI_GLOBAL_WALLET_FAST_CHECK=1` shortens the local loop by skipping the two clean npm consumers and the entire Bun consumer path, so a green run under that flag covers neither the strictly clean wallet-only audit nor the Bun waiver. Release verification must run without it, which is what CI does.
