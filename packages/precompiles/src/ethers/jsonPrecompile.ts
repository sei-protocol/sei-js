import { Contract, type ContractRunner, type InterfaceAbi } from 'ethers';
import { JSON_PRECOMPILE_ABI, JSON_PRECOMPILE_ADDRESS } from '../precompiles';

/**
 * The ABI for the JSON precompile contract, used to create an Ethers contract.
 *
 * @deprecated Sei Chain v6.9 retires the JSON precompile. The deprecation note on {@link JSON_PRECOMPILE_ABI}
 * says what to use instead. This export will be removed in the next major version.
 * @category ABI
 */
export const ETHERS_JSON_PRECOMPILE_ABI = JSON_PRECOMPILE_ABI as InterfaceAbi;

/**
 * Creates and returns a typed Ethers v6 contract instance for the JSON precompile contract.
 * This contract is used for interoperability between the EVM and Cosmos.
 *
 * @deprecated Sei Chain v6.9 retires the JSON precompile, and from the upgrade height every call
 * to it reverts. Parse the JSON in your own code instead, or in a contract with the `JsonParser.sol`
 * library from https://docs.sei.io/evm/precompiles/json. This export will be removed in the next
 * major version.
 *
 * @example
 * ```tsx
 * import { getJSONPrecompileEthersV6Contract } from '@sei-js/precompiles/ethers';
 * import { ethers } from 'ethers';
 *
 * const provider = new ethers.BrowserProvider(window.ethereum); // or any other provider
 * const signer = await provider.getSigner();
 *
 * const accounts = await provider.send('eth_requestAccounts', []);
 *
 * const jsonPrecompileContract = getJSONPrecompileEthersV6Contract(signer);
 *
 * const response = await jsonPrecompileContract.extractAsBytes('0xINPUT', 'KEY');
 * console.log('Response:', response);
 * ```
 *
 * @param runner A [Provider](https://docs.ethers.org/v6/api/providers/) (read-only) or ethers.Signer to use with the contract.
 * @returns The typed contract instance for interacting with the JSON precompile contract.
 * @category Contract Factory
 */
export const getJSONPrecompileEthersV6Contract = (runner: ContractRunner) => {
	return new Contract(JSON_PRECOMPILE_ADDRESS, ETHERS_JSON_PRECOMPILE_ABI, runner);
};
