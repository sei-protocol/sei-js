---
'@sei-js/precompiles': minor
---

Deprecate the P256 precompile exports: `P256_PRECOMPILE_ADDRESS`, `P256_PRECOMPILE_ABI`, `ETHERS_P256_PRECOMPILE_ABI` and `getP256PrecompileEthersV6Contract`.

Sei Chain v6.9 retires Sei's custom P256 precompile at `0x0000000000000000000000000000000000001011` ([sei-chain#5062](https://github.com/sei-protocol/sei-chain/pull/5062)). From the upgrade height, every call to it reverts with `p256 precompile is retired; use the EIP-7951 P256VERIFY precompile at 0x0000000000000000000000000000000000000100`. Osaka activates that standard precompile in the same upgrade. It takes the same 160 bytes (digest, `r`, `s`, public key `x` and `y`) as raw calldata rather than wrapped in `verify(bytes)`, returns the 32-byte word `1` for a valid signature rather than that word ABI-encoded as `bytes`, and costs 6,900 gas rather than 3,450. Until a network runs v6.9, `0x…1011` still verifies there and `0x…0100` is empty, so a call to `0x…0100` returns no data for every signature.

The exports keep working against networks before v6.9 and will be removed in the next major version. No dependency or peer range changes.
