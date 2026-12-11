import type { Abi } from 'viem';

/**
 * The address of the P256 precompile contract.
 *
 * @deprecated Sei Chain v6.9 retires the P256 precompile, and from the upgrade height every call
 * to it reverts. On v6.9 and later, use the EIP-7951 `P256VERIFY` precompile at
 * `0x0000000000000000000000000000000000000100`. The deprecation note on {@link P256_PRECOMPILE_ABI}
 * says how its input and output differ. This export will be removed in the next major version.
 * @category Address
 */
export const P256_PRECOMPILE_ADDRESS: `0x${string}` = '0x0000000000000000000000000000000000001011';

/**
 * The ABI for the P256 precompile contract.
 *
 * `verify` expects exactly 160 bytes containing five 32-byte values in this order:
 * message digest, signature `r`, signature `s`, public-key `x`, and public-key `y`.
 * A valid signature decodes to 32 bytes ending in `01`. An invalid signature returns
 * no data, so high-level clients can throw while decoding instead of returning `false`.
 *
 * Synced from the frozen Sei Chain v6.6.1 precompile snapshot.
 *
 * @deprecated Sei Chain v6.9 retires the P256 precompile, and from the upgrade height every call
 * to it reverts. On v6.9 and later, use the EIP-7951 `P256VERIFY` precompile at
 * `0x0000000000000000000000000000000000000100`. It has no ABI: send it the same 160 bytes as raw
 * calldata. It returns the 32-byte word `1` for a valid signature and no data otherwise, and costs
 * 6,900 gas where this precompile costs 3,450. Until a network runs v6.9 that address is empty, so
 * a call to it returns no data, the same as an invalid signature. This export will be removed in
 * the next major version.
 * @see https://github.com/sei-protocol/sei-chain/blob/v6.6.1/precompiles/p256/legacy/v66/abi.json
 * @see https://docs.sei.io/evm/precompiles/p256-precompile
 * @see https://eips.ethereum.org/EIPS/eip-7951
 * @category ABI
 */
export const P256_PRECOMPILE_ABI = [
	{
		inputs: [{ internalType: 'bytes', name: 'signature', type: 'bytes' }],
		name: 'verify',
		outputs: [{ internalType: 'bytes', name: 'response', type: 'bytes' }],
		stateMutability: 'view',
		type: 'function'
	}
] as const satisfies Abi;
