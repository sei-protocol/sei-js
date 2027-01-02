/**
 * The arguments to the Address precompile's `associate(v, r, s, customMessage)`, in order.
 *
 * @category Signing
 */
export type AssociateArgs = readonly [v: `0x${string}`, r: `0x${string}`, s: `0x${string}`, customMessage: string];

/**
 * Parameters for {@link toAssociateArgs}.
 *
 * @category Signing
 */
export type ToAssociateArgsParameters = {
	/** The message exactly as it was signed with `personal_sign` (viem's `signMessage`, ethers' `signer.signMessage`). */
	message: string;
	/** The 65-byte signature `personal_sign` returned for `message`, as hex. */
	signature: string;
};

/** The order of the secp256k1 group. */
const CURVE_ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

/**
 * Turn a `personal_sign` signature into the arguments for the Address precompile's
 * `associate(v, r, s, customMessage)`, which links the signer's EVM and Sei addresses.
 *
 * The precompile recovers the key that signed and links that key's two addresses, whoever sends
 * the transaction. That's how to link an account that hasn't sent an EVM transaction yet without
 * it needing gas: the account signs a message, which costs nothing, and another account submits
 * the signature and pays for it. An account's first EVM transaction links it anyway, before the
 * transaction runs, so an account that submits its own signature is already linked and reverts.
 *
 * The arguments are easy to get subtly wrong, and this builds them the way sei-chain's
 * `precompiles/addr/addr.go` reads them:
 *
 * - `customMessage` is hashed with `keccak256` as it is, without the EIP-191 prefix that
 *   `personal_sign` adds before signing. So it has to be the prefixed message,
 *   `"\x19Ethereum Signed Message:\n" + length + message`, with the length counted in UTF-8
 *   bytes. `message.length` counts UTF-16 code units, which differs for any message that isn't ASCII.
 * - `v` is the recovery bit, `0x0` or `0x1`. The precompile adds 27 itself, so the 27 or 28 at
 *   the end of a signature is refused as invalid.
 * - `s` has to be in the lower half of the curve order. A signature from a signer that doesn't
 *   normalise `s`, as some KMS and HSM backends don't, is flipped to the lower half here, which
 *   is the same signature by the same key.
 *
 * A signature that doesn't match `customMessage` doesn't revert. The precompile recovers some
 * other key from it and links that key's addresses instead. That happens when the string passed
 * here isn't exactly the one that was signed, and when a smart account (ERC-1271) signs with an
 * owner's key over a hash of its own, which looks like any other 65-byte signature. So compare
 * what will be linked with the account you expect before sending: simulate the call, whose result
 * is `[seiAddr, evmAddr]`, or recover the addresses from the signature first.
 *
 * A signature longer than 65 bytes, as most smart account signatures (ERC-1271, ERC-6492) are, is
 * refused, since `associate` recovers a secp256k1 key from it. So is a message with an unpaired
 * surrogate, which libraries and wallets encode to different bytes. `associate` takes the message
 * as a string, so a message signed as raw bytes can't be passed to it.
 *
 * @example
 * ```ts
 * import { isAddressEqual } from 'viem';
 * import { ADDRESS_PRECOMPILE_ABI, ADDRESS_PRECOMPILE_ADDRESS, toAssociateArgs } from '@sei-js/precompiles/viem';
 *
 * // The account to link signs, which needs no gas.
 * const message = 'Link my EVM and Sei addresses';
 * const signature = await walletClient.signMessage({ account, message });
 *
 * // A relayer submits the signature. Simulating returns the addresses it will link.
 * const { request, result } = await publicClient.simulateContract({
 *   account: relayer,
 *   address: ADDRESS_PRECOMPILE_ADDRESS,
 *   abi: ADDRESS_PRECOMPILE_ABI,
 *   functionName: 'associate',
 *   args: toAssociateArgs({ message, signature })
 * });
 * const [seiAddress, evmAddress] = result;
 * if (!isAddressEqual(evmAddress, account.address)) throw new Error('The signature is not from this account');
 * await relayerClient.writeContract(request);
 * ```
 *
 * @example
 * ```ts
 * import { getAddressPrecompileEthersV6Contract, toAssociateArgs } from '@sei-js/precompiles/ethers';
 *
 * const signature = await signer.signMessage(message);
 *
 * const addressPrecompile = getAddressPrecompileEthersV6Contract(relayer);
 * const args = toAssociateArgs({ message, signature });
 * const [seiAddress, evmAddress] = await addressPrecompile.associate.staticCall(...args);
 * if (evmAddress !== (await signer.getAddress())) throw new Error('The signature is not from this account');
 * await addressPrecompile.associate(...args);
 * ```
 *
 * @category Signing
 */
export function toAssociateArgs({ message, signature }: ToAssociateArgsParameters): AssociateArgs {
	if (typeof message !== 'string') {
		throw new TypeError(`message must be the string that was signed, received ${describe(message)}`);
	}
	const unpaired = /\p{Cs}/u.exec(message);
	if (unpaired) {
		throw new TypeError(
			`message must be well-formed text, but has an unpaired surrogate at index ${unpaired.index}, which libraries and wallets encode to different bytes`
		);
	}
	if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(signature)) {
		throw new TypeError(`signature must be the 65-byte hex signature personal_sign returns, received ${describeSignature(signature)}`);
	}
	const r = BigInt(`0x${signature.slice(2, 66)}`);
	let s = BigInt(`0x${signature.slice(66, 130)}`);
	const v = Number.parseInt(signature.slice(130), 16);
	if (v !== 0 && v !== 1 && v !== 27 && v !== 28) {
		throw new TypeError(`signature must end in a v of 27 or 28, or a recovery bit of 0 or 1, received ${v}`);
	}
	if (r === 0n || r >= CURVE_ORDER || s === 0n || s >= CURVE_ORDER) {
		throw new TypeError('signature is not a secp256k1 signature: r and s must each be at least 1 and below the curve order');
	}
	let recoveryBit = v % 27;
	if (s > CURVE_ORDER >> 1n) {
		s = CURVE_ORDER - s;
		recoveryBit ^= 1;
	}
	const length = new TextEncoder().encode(message).length;
	// fromCharCode rather than a \x19 escape, which esbuild writes into dist as a raw control byte.
	const customMessage = `${String.fromCharCode(0x19)}Ethereum Signed Message:\n${length}${message}`;
	return [recoveryBit === 0 ? '0x0' : '0x1', toWord(r), toWord(s), customMessage];
}

function toWord(value: bigint): `0x${string}` {
	return `0x${value.toString(16).padStart(64, '0')}`;
}

function describeSignature(signature: unknown): string {
	if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]*$/.test(signature)) return describe(signature);
	const bytes = (signature.length - 2) / 2;
	if (bytes <= 65) return `${bytes} bytes`;
	return `${bytes} bytes. A smart account signature (ERC-1271, ERC-6492) can't be associated, since associate recovers the secp256k1 key that signed`;
}

function describe(value: unknown): string {
	if (typeof value === 'string') return `'${value}'`;
	if (value instanceof Uint8Array) return `a Uint8Array of ${value.length} bytes`;
	if (value === null) return 'null';
	return typeof value;
}
