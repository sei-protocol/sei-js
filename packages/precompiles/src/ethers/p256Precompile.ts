import { Contract, type ContractRunner, type InterfaceAbi } from 'ethers';
import { P256_PRECOMPILE_ABI, P256_PRECOMPILE_ADDRESS } from '../precompiles';

/**
 * The ABI for the P256 precompile contract, used to create an Ethers contract.
 *
 * @deprecated Sei Chain v6.9 retires the P256 precompile. The deprecation note on {@link P256_PRECOMPILE_ABI}
 * explains how to move to the EIP-7951 `P256VERIFY` precompile, which has no ABI. This export will be removed
 * in the next major version.
 * @category ABI
 */
export const ETHERS_P256_PRECOMPILE_ABI = P256_PRECOMPILE_ABI as InterfaceAbi;

/**
 * Creates an Ethers v6 contract instance for the P256 signature verification precompile.
 *
 * Invalid signatures return no data on-chain, which makes Ethers reject the high-level
 * call with `BAD_DATA`. The same error can mean that the precompile is unavailable, such
 * as on a non-Sei network or after governance disables it. Verify availability independently
 * before interpreting `BAD_DATA` as an invalid signature, and rethrow other errors.
 *
 * @deprecated Sei Chain v6.9 retires the P256 precompile, and from the upgrade height every call
 * to it reverts. On v6.9 and later, send the same 160 bytes as raw calldata to the EIP-7951
 * `P256VERIFY` precompile, as in
 * `provider.call({ to: '0x0000000000000000000000000000000000000100', data: input })`, and compare
 * the result with `zeroPadValue('0x01', 32)`. The deprecation note on {@link P256_PRECOMPILE_ABI}
 * lists the other differences. This export will be removed in the next major version.
 *
 * @example
 * ```ts
 * import { concat, isError, zeroPadValue } from 'ethers';
 * import { getP256PrecompileEthersV6Contract } from '@sei-js/precompiles/ethers';
 *
 * const p256 = getP256PrecompileEthersV6Contract(provider);
 *
 * const verifyP256 = async (digest: string, r: string, s: string, publicKeyX: string, publicKeyY: string) => {
 *   const input = concat([digest, r, s, publicKeyX, publicKeyY].map((value) => zeroPadValue(value, 32)));
 *
 *   try {
 *     return (await p256.verify(input)) === zeroPadValue('0x01', 32);
 *   } catch (error) {
 *     // This assumes the P256 precompile's availability was verified separately.
 *     if (isError(error, 'BAD_DATA')) return false;
 *     throw error;
 *   }
 * };
 * ```
 *
 * @param runner A [Provider](https://docs.ethers.org/v6/api/providers/) or ethers.Signer to use with the contract.
 * @returns The contract instance for interacting with the P256 precompile.
 * @category Contract Factory
 */
export const getP256PrecompileEthersV6Contract = (runner: ContractRunner) => {
	return new Contract(P256_PRECOMPILE_ADDRESS, ETHERS_P256_PRECOMPILE_ABI, runner);
};
