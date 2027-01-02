import {
	type ByteArray,
	type Hex,
	hashMessage,
	hashTypedData,
	hexToBytes,
	isHex,
	type RecoverMessageAddressParameters,
	type RecoverTypedDataAddressParameters,
	recoverPublicKey,
	ripemd160,
	type Signature,
	sha256,
	type TypedData
} from 'viem';
import { publicKeyToAddress } from 'viem/utils';
import { type SignerAddresses, seiAddressFromPublicKey } from '../signing/seiAddress';

/**
 * Parameters for {@link recoverMessageAddresses}, the same as viem's `recoverMessageAddress` takes.
 *
 * @category Signing
 */
export type RecoverMessageAddressesParameters = RecoverMessageAddressParameters;

/**
 * Parameters for {@link recoverTypedDataAddresses}, the same as viem's `recoverTypedDataAddress` takes.
 *
 * @category Signing
 */
export type RecoverTypedDataAddressesParameters<
	typedData extends TypedData | Record<string, unknown> = TypedData,
	primaryType extends keyof typedData | 'EIP712Domain' = keyof typedData
> = RecoverTypedDataAddressParameters<typedData, primaryType>;

/**
 * The Sei address (`sei1…`) of a secp256k1 public key, as viem's `publicKeyToAddress` gives its
 * EVM address: bech32 with the `sei` prefix over `ripemd160(sha256(compressedKey))`.
 *
 * Takes the key as hex or bytes, compressed (33 bytes, the form Cosmos wallets give) or
 * uncompressed (65 bytes, the form viem's local accounts and `recoverPublicKey` give). Like
 * `publicKeyToAddress`, it doesn't check that the key is a point on the curve.
 *
 * @example
 * ```ts
 * import { privateKeyToAccount } from 'viem/accounts';
 * import { publicKeyToSeiAddress } from '@sei-js/precompiles/viem';
 *
 * const account = privateKeyToAccount(privateKey);
 * const seiAddress = publicKeyToSeiAddress(account.publicKey); // 'sei1…'
 * ```
 *
 * @category Signing
 */
export function publicKeyToSeiAddress(publicKey: Hex | ByteArray): string {
	if (typeof publicKey === 'string' && !isHex(publicKey)) {
		throw new TypeError(`publicKey must be 0x-prefixed hex or bytes, received '${publicKey}'`);
	}
	const bytes = typeof publicKey === 'string' ? hexToBytes(publicKey) : publicKey;
	return seiAddressFromPublicKey(
		bytes,
		(data) => sha256(data, 'bytes'),
		(data) => ripemd160(data, 'bytes')
	);
}

/**
 * Recover the EVM address, Sei address and public key of the account that signed a message with
 * `personal_sign`.
 *
 * viem's `recoverMessageAddress` gives the EVM address. The Sei address can't be computed from
 * it, only from the public key the signature reveals, so this is how to learn an account's
 * `sei1…` address from an EVM wallet that doesn't show one, or check a signature against a Sei
 * address, without asking a node. It takes the same parameters and recovers the same key, so
 * `evmAddress` is what `recoverMessageAddress` returns.
 *
 * @example
 * ```ts
 * import { recoverMessageAddresses } from '@sei-js/precompiles/viem';
 *
 * const signature = await walletClient.signMessage({ account, message: 'Hello Sei' });
 * const { evmAddress, seiAddress } = await recoverMessageAddresses({ message: 'Hello Sei', signature });
 * ```
 *
 * @category Signing
 */
export async function recoverMessageAddresses({ message, signature }: RecoverMessageAddressesParameters): Promise<SignerAddresses> {
	return addressesFromSignature(hashMessage(message), signature);
}

/**
 * Recover the EVM address, Sei address and public key of the account that signed EIP-712 typed
 * data (`eth_signTypedData_v4`).
 *
 * Takes the same parameters as viem's `recoverTypedDataAddress`, whose result is `evmAddress`, and
 * adds the Sei address and public key, as {@link recoverMessageAddresses} does for messages.
 *
 * @example
 * ```ts
 * import { recoverTypedDataAddresses, sei } from '@sei-js/precompiles/viem';
 *
 * const { evmAddress, seiAddress } = await recoverTypedDataAddresses({
 *   domain: { name: 'My App', version: '1', chainId: sei.id, verifyingContract: '0x…' },
 *   types: { Order: [{ name: 'maker', type: 'address' }, { name: 'amount', type: 'uint256' }] },
 *   primaryType: 'Order',
 *   message: { maker: '0x…', amount: 1_000_000n },
 *   signature
 * });
 * ```
 *
 * @category Signing
 */
export async function recoverTypedDataAddresses<
	const typedData extends TypedData | Record<string, unknown>,
	primaryType extends keyof typedData | 'EIP712Domain'
>(parameters: RecoverTypedDataAddressesParameters<typedData, primaryType>): Promise<SignerAddresses> {
	const { domain, message, primaryType, signature, types } = parameters as unknown as RecoverTypedDataAddressParameters;
	return addressesFromSignature(hashTypedData({ domain, message, primaryType, types }), signature);
}

async function addressesFromSignature(hash: Hex, signature: Hex | ByteArray | Signature): Promise<SignerAddresses> {
	const publicKey = await recoverPublicKey({ hash, signature });
	return { evmAddress: publicKeyToAddress(publicKey), seiAddress: publicKeyToSeiAddress(publicKey), publicKey };
}
