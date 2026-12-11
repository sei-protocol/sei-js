---
'@sei-js/precompiles': minor
---

Deprecate the JSON precompile exports: `JSON_PRECOMPILE_ADDRESS`, `JSON_PRECOMPILE_ABI`, `ETHERS_JSON_PRECOMPILE_ABI` and `getJSONPrecompileEthersV6Contract`.

Sei Chain v6.9 retires Sei's JSON precompile at `0x0000000000000000000000000000000000001003` ([sei-chain#5089](https://github.com/sei-protocol/sei-chain/pull/5089)). From the upgrade height, every call to it reverts with `json precompile is retired; parse JSON in the calling contract instead, see https://docs.sei.io/evm/precompiles/json`. That page is where `JsonParser.sol` gets published: a Solidity library with the precompile's four methods as internal functions, under the same names and with the same arguments. A contract switches by calling `JsonParser.extractAsBytes(...)` where it called `IJson(0x…1003).extractAsBytes(...)` and redeploying, and pays execution gas instead of 100 gas per JSON byte. Off-chain code can parse the JSON itself.

The exports keep working against networks before v6.9 and will be removed in the next major version. No dependency or peer range changes.
