import { decodeAbiParameters, type Hex, keccak256, recoverPublicKey, slice, toFunctionSelector } from 'viem';
import { publicKeyToAddress } from 'viem/utils';
import { publicKeyToSeiAddress } from '../../viem/signing';

const CURVE_ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const ASSOCIATE_SELECTOR = toFunctionSelector('associate(string,string,string,string)');

/**
 * The addresses sei-chain's Address precompile links for `associate` calldata, following
 * `associate` in precompiles/addr/addr.go and `GetAddresses` in utils/helpers/address.go at
 * v6.8.0 step for step. Throws where the precompile reverts. The Sei address comes from this
 * package's own derivation, which seiAddress.spec.ts checks against addresses read from mainnet.
 */
export async function addressesAssociateLinks(calldata: Hex): Promise<{ evmAddress: Hex; seiAddress: string }> {
	if (slice(calldata, 0, 4) !== ASSOCIATE_SELECTOR) throw new Error('not an associate call');
	// string and bytes are encoded alike, so reading the message as bytes gets exactly the
	// bytes Go's []byte(customMessage) hashes, without a round trip through a JS string.
	const [v, r, s, customMessage] = decodeAbiParameters([{ type: 'string' }, { type: 'string' }, { type: 'string' }, { type: 'bytes' }], slice(calldata, 4));
	// vBig = vBig + 27, then RecoverPubkey and crypto.ValidateSignatureValues(V, R, S, homestead).
	const recoveryBit = decodeHexString(v);
	const R = decodeHexString(r);
	const S = decodeHexString(s);
	if (recoveryBit + 27n > 255n || (recoveryBit !== 0n && recoveryBit !== 1n)) throw new Error('invalid transaction v, r, s values');
	if (R < 1n || S < 1n || R >= CURVE_ORDER || S > CURVE_ORDER >> 1n) throw new Error('invalid transaction v, r, s values');
	const publicKey = await recoverPublicKey({
		hash: keccak256(customMessage),
		signature: { r: toWord(R), s: toWord(S), yParity: Number(recoveryBit) }
	});
	return { evmAddress: publicKeyToAddress(publicKey), seiAddress: publicKeyToSeiAddress(publicKey) };
}

/** decodeHexString in addr.go: drop a leading 0x, pad an odd length with a 0, and hex-decode. */
function decodeHexString(value: string): bigint {
	let digits = value.startsWith('0x') ? value.slice(2) : value;
	if (digits.length % 2 !== 0) digits = `0${digits}`;
	if (!/^[0-9a-fA-F]*$/.test(digits)) throw new Error(`encoding/hex: invalid byte in '${value}'`);
	return digits === '' ? 0n : BigInt(`0x${digits}`);
}

function toWord(value: bigint): Hex {
	return `0x${value.toString(16).padStart(64, '0')}`;
}
