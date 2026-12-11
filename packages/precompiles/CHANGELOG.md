# @sei-js/precompiles

## 3.2.0

### Minor Changes

- 16e8e07: Deprecate the JSON precompile exports: `JSON_PRECOMPILE_ADDRESS`, `JSON_PRECOMPILE_ABI`, `ETHERS_JSON_PRECOMPILE_ABI` and `getJSONPrecompileEthersV6Contract`.

  Sei Chain v6.9 retires Sei's JSON precompile at `0x0000000000000000000000000000000000001003` ([sei-chain#5089](https://github.com/sei-protocol/sei-chain/pull/5089)). From the upgrade height, every call to it reverts with `json precompile is retired; parse JSON in the calling contract instead, see https://docs.sei.io/evm/precompiles/json`. That page is where `JsonParser.sol` gets published: a Solidity library with the precompile's four methods as internal functions, under the same names and with the same arguments. A contract switches by calling `JsonParser.extractAsBytes(...)` where it called `IJson(0x…1003).extractAsBytes(...)` and redeploying, and pays execution gas instead of 100 gas per JSON byte. Off-chain code can parse the JSON itself.

  The exports keep working against networks before v6.9 and will be removed in the next major version. No dependency or peer range changes.

- 0e8c634: Deprecate the P256 precompile exports: `P256_PRECOMPILE_ADDRESS`, `P256_PRECOMPILE_ABI`, `ETHERS_P256_PRECOMPILE_ABI` and `getP256PrecompileEthersV6Contract`.

  Sei Chain v6.9 retires Sei's custom P256 precompile at `0x0000000000000000000000000000000000001011` ([sei-chain#5062](https://github.com/sei-protocol/sei-chain/pull/5062)). From the upgrade height, every call to it reverts with `p256 precompile is retired; use the EIP-7951 P256VERIFY precompile at 0x0000000000000000000000000000000000000100`. Osaka activates that standard precompile in the same upgrade. It takes the same 160 bytes (digest, `r`, `s`, public key `x` and `y`) as raw calldata rather than wrapped in `verify(bytes)`, returns the 32-byte word `1` for a valid signature rather than that word ABI-encoded as `bytes`, and costs 6,900 gas rather than 3,450. Until a network runs v6.9, `0x…1011` still verifies there and `0x…0100` is empty, so a call to `0x…0100` returns no data for every signature.

  The exports keep working against networks before v6.9 and will be removed in the next major version. No dependency or peer range changes.

### Patch Changes

- 0e8c634: Stop pointing readers of the log walk at `sei_getLogs`. The README and the `streamLogsInRange` docs said it returns the logs Sei synthesises for CosmWasm and pointer activity, which `eth_getLogs` leaves out, but sei-chain v6.7 removed it.

## 3.1.0

### Minor Changes

- b7f4e54: Add `getLogsInRange`, `streamLogsInRange`, `blockRanges` and `MAX_GET_LOGS_BLOCK_RANGE` for reading logs across a block range.

  `eth_getLogs` is capped per request, so reading more history than one request allows means walking it in chunks, and every project that needs logs writes that loop again. This walk only sends requests a Sei node can answer. Spans are counted inclusively the way the node counts them (2000 blocks passes, 2001 is refused). A span too heavy to answer is halved and asked again, whether the node refuses it for matching more than `max_log_no_block` logs (sei-chain v6.7 and later), the response passes viem's size limit (before v6.7, when bounded requests are served whole), or the span times out. A node whose refusal names a smaller `max_blocks_for_log` is walked at that, and busy or rate limited refusals are retried with backoff. Every request carries an explicit `toBlock`, because nodes before v6.7 silently cut an open-ended request off at the log cap.

  `streamLogsInRange` yields each chunk with its logs, so a backfill can store as it goes and resume from the last `toBlock`. `getLogsInRange` collects the walk into one array and awaits an optional `onChunk` for each chunk. Both take viem's `getLogs` filter (`address`, `event` with `args`, `events`, `strict`), accept a whole contract ABI as `events`, and take any viem `Client`, including one that carries an account. Without a `toBlock` they read to the head, since Sei finalises a block as it is produced. `blockRanges` gives the fixed-width plan without making requests.

  No dependency or peer range changes: this uses the `viem` peer already declared.

## 3.0.0

### Major Changes

- 29311bc: Migrate the monorepo to Bun and publish ESM-only packages.

  **Breaking:** all packages drop CommonJS (`require`) entry points and flatten `dist/`. Consumers must use ESM `import`. `@sei-js/precompiles` now ships an `exports` map with working `./ethers`, `./viem`, and `./precompiles` subpaths. `@sei-js/sei-global-wallet` keeps the `./solana` entrypoint.

  Install, build, and test with Bun (`bun install`, `bun run build`, `bun run test`). `@sei-js/mcp-server` now requires Node.js 20 or newer. The MCP server and precompiles development toolchain use Viem 2.55.16. Generated apps target the new `@sei-js/precompiles` major. Packages continue to publish to npm via Changesets.

- c928ae9: **Breaking:** remove the unsupported IBC and Oracle precompile addresses, ABIs, and Ethers factories.

  Neither precompile is supported on Sei any more, so calls to them fail on-chain regardless of where the address and ABI come from. There is no drop-in replacement: re-declaring them locally will not restore working calls, and code still depending on them needs to move off these precompiles.

  Also remove the redundant Viem-specific ABI aliases. Import the raw `*_PRECOMPILE_ABI` constants instead; they work directly with Viem and preserve literal types for contract inference. The `viem` subpath re-exports these raw constants alongside the Sei chain definitions.

- 96d9e1c: Export Viem's canonical Sei mainnet and testnet definitions from the package root and `viem` entrypoint. Viem 2.55.16 or newer is now required.

### Minor Changes

- b3db3e8: Export the Solo precompile from the `ethers` entrypoint. `ETHERS_SOLO_PRECOMPILE_ABI` and `getSoloPrecompileEthersV6Contract` were implemented but never re-exported from `src/ethers/index.ts`, so they were unreachable from the `@sei-js/precompiles` package root.
- 5675fcf: Sync the exported precompile ABIs with Sei Chain v6.6.1.

  This adds the P256 precompile address, ABI, and Ethers factory. It also adds the missing staking queries and events, governance proposal methods, distribution events and validator commission withdrawal, JSON array extraction, and CW1155 pointer methods.

### Patch Changes

- da59b19: Standardize published package contents, licensing, and type resolution.

## 2.1.3

### Patch Changes

- 2666156: Harden the workspace against the 2026-07-14 "Miasma RAT" AsyncAPI supply-chain incident by pinning `@asyncapi/*` packages to non-compromised versions via root `pnpm.overrides`.

  This stops a fresh install or lockfile regeneration from floating `@asyncapi/specs` up into the compromised `6.11.2` through the `mint` docs toolchain (`mint` → `@asyncapi/parser`). Resolved change: `@asyncapi/specs` `6.10.0` → `6.11.1`; `@asyncapi/generator`, `@asyncapi/generator-helpers`, and `@asyncapi/generator-components` are pinned preventively.

  No shipped code or public API changes in this package — this is a repository/CI hardening release.

## 2.1.2

### Patch Changes

- c1667a9: Fixed oracle precompile address in @sei-js/precompiles and removed confidential transfers

## 2.1.1

### Patch Changes

- a64da08: Update README files in NPM

## 2.1.0

### Minor Changes

- b888b94: Rename @sei-js/evm to @sei-js/precompiles

<!-- Switched name to @sei-js/precompiles -->

## 2.0.5

### Patch Changes

- 475b27c: Added Solo functions for migration to EVM only

## 2.0.4

### Patch Changes

- c4f90d3: Add condiential transfers precompiles

## 2.0.3

### Patch Changes

- cd65a51: Fix broken NPM publish for all packages

## 2.0.2

### Patch Changes

- d6e74ed: Update package structure and building of all @sei-js packages

## 2.0.1

### Patch Changes

- ded69c2: Updates IBC precompile contract to be nonpayable

## 2.0.0

### Major Changes

- 747340b: Refactored exports in package.json for a more consistent experience across all node version and module resolution strategies

## 1.4.2

### Patch Changes

- 1554931: Added a new export to connect to a local chain (seid) with viem

## 1.4.1

### Patch Changes

- a56dc3c: Update addr precompiles

## 1.4.0

### Minor Changes

- 35c62d0: Adding new functions to distribution and staking precompiles

## 1.3.0

### Minor Changes

- c2a0a4e: Refactored EVM package so that viem and ethers are now peer dependencies.

## 1.2.0

### Minor Changes

- 2d0ab5e: add withdrawMultipleDelegationRewards method to distribution precompile

## 1.1.2

### Patch Changes

- 93ea230: Add wallets and ABI types fixes

## 1.1.1

### Patch Changes

- cbb2a4d: Add pacific-1 EVM chain config

## 1.1.0

### Minor Changes

- 3873d2e: adding memo support for IBC precompile

## 1.0.7

### Patch Changes

- b838b4c: Added new precompiles for pointer, pointerview, and oracle. Added feegrant to @sei-js/proto

## 1.0.6

### Patch Changes

- 62d37d3: Add missing ibc epxort statement
- 4a934b7: IBC precompile transfer with default timeout height/timestamp

## 1.0.5

### Patch Changes

- 4dfa9f6: Update name and symbol of Sei viem chain

## 1.0.4

### Patch Changes

- d79f2a1: Update with Atlantic-2 chain info

## 1.0.3

### Patch Changes

- 7d9b382: Moved peer dependencies to standard dependencies to avoid needing multiple packages installed

## 1.0.2

### Patch Changes

- f91e176: Replaced babel with tsc for building

## 1.0.1

### Patch Changes

- b780906: Release of Sei v2 packages which splits the old libraries into @sei-js/evm and @sei-js/cosmjs. Additionally this release updates the proto package to use newer packages and improves it's exports.
