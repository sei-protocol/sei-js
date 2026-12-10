import type { Abi } from 'viem';

/**
 * The address of the JSON precompile contract.
 *
 * @deprecated Sei Chain v6.9 retires the JSON precompile, and from the upgrade height every call
 * to it reverts. Parse JSON in your own code instead. The deprecation note on {@link JSON_PRECOMPILE_ABI}
 * points contracts at a Solidity library with the same methods. This export will be removed in the next
 * major version.
 * @category Address
 */
export const JSON_PRECOMPILE_ADDRESS: `0x${string}` = '0x0000000000000000000000000000000000001003';

/**
 * The ABI for the JSON precompile contract.
 * Synced from the frozen Sei Chain v6.6.1 precompile snapshot.
 *
 * @deprecated Sei Chain v6.9 retires the JSON precompile, and from the upgrade height every call
 * to it reverts. Parse JSON in your own code instead. Contracts can use the `JsonParser.sol`
 * library from https://docs.sei.io/evm/precompiles/json, which has these four methods as internal
 * functions with the same names and arguments: call `JsonParser.extractAsBytes(...)` where you
 * called `IJson(0x…1003).extractAsBytes(...)`, and redeploy. It costs execution gas instead of
 * 100 gas per JSON byte. This export will be removed in the next major version.
 * @see https://github.com/sei-protocol/sei-chain/blob/v6.6.1/precompiles/json/legacy/v66/abi.json
 * @see https://docs.sei.io/evm/precompiles/json
 * @category ABI
 */
export const JSON_PRECOMPILE_ABI = [
	{
		inputs: [
			{ internalType: 'bytes', name: 'input', type: 'bytes' },
			{ internalType: 'string', name: 'key', type: 'string' }
		],
		name: 'extractAsBytes',
		outputs: [{ internalType: 'bytes', name: 'response', type: 'bytes' }],
		stateMutability: 'view',
		type: 'function'
	},
	{
		inputs: [
			{ internalType: 'bytes', name: 'input', type: 'bytes' },
			{ internalType: 'string', name: 'key', type: 'string' }
		],
		name: 'extractAsBytesList',
		outputs: [{ internalType: 'bytes[]', name: 'response', type: 'bytes[]' }],
		stateMutability: 'view',
		type: 'function'
	},
	{
		inputs: [
			{ internalType: 'bytes', name: 'input', type: 'bytes' },
			{ internalType: 'string', name: 'key', type: 'string' }
		],
		name: 'extractAsUint256',
		outputs: [{ internalType: 'uint256', name: 'response', type: 'uint256' }],
		stateMutability: 'view',
		type: 'function'
	},
	{
		inputs: [
			{ internalType: 'bytes', name: 'input', type: 'bytes' },
			{ internalType: 'uint16', name: 'arrayIndex', type: 'uint16' }
		],
		name: 'extractAsBytesFromArray',
		outputs: [{ internalType: 'bytes', name: 'response', type: 'bytes' }],
		stateMutability: 'view',
		type: 'function'
	}
] as const satisfies Abi;
