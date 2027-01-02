import { type BytesLike, computeAddress, getBytes, ripemd160, type SignatureLike, SigningKey, sha256 } from 'ethers';
import { type SignerAddresses, seiAddressFromPublicKey } from '../signing/seiAddress';

/**
 * The Sei address (`sei1…`) of a key, as ethers' `computeAddress` gives its EVM address: bech32
 * with the `sei` prefix over `ripemd160(sha256(compressedKey))`.
 *
 * Like `computeAddress`, it takes any standard form of public key (compressed, as Cosmos wallets
 * give it, or uncompressed), a private key, or a `SigningKey`.
 *
 * @example
 * ```ts
 * import { Wallet } from 'ethers';
 * import { computeSeiAddress } from '@sei-js/precompiles/ethers';
 *
 * const wallet = new Wallet(privateKey);
 * const seiAddress = computeSeiAddress(wallet.signingKey); // 'sei1…'
 * ```
 *
 * @param key A public key, a private key, or a `SigningKey`, as `computeAddress` takes.
 * @returns The `sei1…` address.
 * @category Signing
 */
export function computeSeiAddress(key: string | SigningKey): string {
	const publicKey = typeof key === 'string' ? SigningKey.computePublicKey(key, true) : key.compressedPublicKey;
	return seiAddressFromPublicKey(
		getBytes(publicKey),
		(data) => getBytes(sha256(data)),
		(data) => getBytes(ripemd160(data))
	);
}

/**
 * Recover the EVM address, Sei address and public key of the account that signed `digest`.
 *
 * ethers' `recoverAddress` gives the EVM address. The Sei address can't be computed from it, only
 * from the public key the signature reveals, so this is how to learn an account's `sei1…` address
 * from an EVM wallet that doesn't show one, or check a signature against a Sei address, without
 * asking a node. It takes the same arguments and recovers the same key, so `evmAddress` is what
 * `recoverAddress` returns. Hash a `personal_sign` message with `hashMessage`, and EIP-712 typed
 * data with `TypedDataEncoder.hash`, as `verifyMessage` and `verifyTypedData` do.
 *
 * @example
 * ```ts
 * import { hashMessage, TypedDataEncoder } from 'ethers';
 * import { recoverAddresses } from '@sei-js/precompiles/ethers';
 *
 * const signature = await signer.signMessage('Hello Sei');
 * const { evmAddress, seiAddress } = recoverAddresses(hashMessage('Hello Sei'), signature);
 *
 * const typedSignature = await signer.signTypedData(domain, types, value);
 * const signerOfTypedData = recoverAddresses(TypedDataEncoder.hash(domain, types, value), typedSignature);
 * ```
 *
 * @param digest The 32-byte hash that was signed.
 * @param signature The signature, in any form `recoverAddress` takes.
 * @returns The signer's EVM address, Sei address and uncompressed public key.
 * @category Signing
 */
export function recoverAddresses(digest: BytesLike, signature: SignatureLike): SignerAddresses {
	const publicKey = SigningKey.recoverPublicKey(digest, signature) as `0x${string}`;
	return { evmAddress: computeAddress(publicKey) as `0x${string}`, seiAddress: computeSeiAddress(publicKey), publicKey };
}
