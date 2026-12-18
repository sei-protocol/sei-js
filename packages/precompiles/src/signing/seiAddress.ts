/**
 * The addresses of the key that made a signature.
 *
 * Every Sei account has one secp256k1 public key and two addresses derived from it in different
 * ways: the EVM address from `keccak256` of the uncompressed key, and the Sei address (`sei1…`)
 * from `ripemd160(sha256(compressedKey))`. Neither address can be computed from the other. A
 * signature reveals the public key, and with it both addresses.
 *
 * @category Signing
 */
export type SignerAddresses = {
	/** The EVM address, checksummed. */
	evmAddress: `0x${string}`;
	/**
	 * The Sei address. This is the address the Address precompile's `associate` links
	 * `evmAddress` to, and what its `getSeiAddr` returns once the two are linked.
	 */
	seiAddress: string;
	/** The uncompressed public key (65 bytes, starting `0x04`) that both addresses derive from. */
	publicKey: `0x${string}`;
};

/** A hash over bytes, so each entrypoint can derive addresses with its own library's hashes. */
export type BytesHash = (data: Uint8Array) => Uint8Array;

/**
 * The Sei address of a secp256k1 public key, compressed or uncompressed: bech32 with the `sei`
 * prefix over `ripemd160(sha256(compressedKey))`, as sei-chain derives it in
 * `helpers.GetAddressesFromPubkeyBytes`.
 */
export function seiAddressFromPublicKey(publicKey: Uint8Array, sha256: BytesHash, ripemd160: BytesHash): string {
	return encodeBech32('sei', ripemd160(sha256(compressPublicKey(publicKey))));
}

function compressPublicKey(publicKey: Uint8Array): Uint8Array {
	if (publicKey.length === 33 && (publicKey[0] === 0x02 || publicKey[0] === 0x03)) return publicKey;
	if (publicKey.length === 65 && publicKey[0] === 0x04) {
		const compressed = new Uint8Array(33);
		// The prefix records whether y, the last 32 bytes, is odd.
		compressed[0] = 0x02 | (publicKey[64] & 1);
		compressed.set(publicKey.subarray(1, 33), 1);
		return compressed;
	}
	throw new TypeError(
		`publicKey must be a secp256k1 public key, 33 bytes starting 0x02 or 0x03 or 65 bytes starting 0x04, received ${publicKey.length} bytes starting ${publicKey.length > 0 ? `0x${publicKey[0].toString(16).padStart(2, '0')}` : 'nothing'}`
	);
}

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

/** Bech32 as BIP-173 defines it (not bech32m), which Cosmos SDK chains use for addresses. */
export function encodeBech32(prefix: string, data: Uint8Array): string {
	const words = toWords(data);
	const checksum = polymod([...expandPrefix(prefix), ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
	let encoded = `${prefix}1`;
	for (const word of words) encoded += BECH32_CHARSET[word];
	for (let i = 0; i < 6; i += 1) encoded += BECH32_CHARSET[(checksum >>> (5 * (5 - i))) & 31];
	return encoded;
}

/** Regroups 8-bit bytes into 5-bit words, padding the last word with zero bits. */
function toWords(data: Uint8Array): number[] {
	const words: number[] = [];
	let buffer = 0;
	let bits = 0;
	for (const byte of data) {
		buffer = (buffer << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			bits -= 5;
			words.push((buffer >>> bits) & 31);
		}
		buffer &= (1 << bits) - 1;
	}
	if (bits > 0) words.push((buffer << (5 - bits)) & 31);
	return words;
}

function expandPrefix(prefix: string): number[] {
	const high: number[] = [];
	const low: number[] = [];
	for (let i = 0; i < prefix.length; i += 1) {
		const code = prefix.charCodeAt(i);
		high.push(code >>> 5);
		low.push(code & 31);
	}
	return [...high, 0, ...low];
}

function polymod(values: readonly number[]): number {
	let checksum = 1;
	for (const value of values) {
		const top = checksum >>> 25;
		checksum = ((checksum & 0x1ffffff) << 5) ^ value;
		for (let i = 0; i < 5; i += 1) {
			if ((top >>> i) & 1) checksum ^= BECH32_GENERATOR[i];
		}
	}
	return checksum;
}
