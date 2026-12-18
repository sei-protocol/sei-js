import { hexToBytes, ripemd160, sha256 } from 'viem';
import { publicKeyToAddress } from 'viem/utils';
import { encodeBech32, seiAddressFromPublicKey } from '../seiAddress';
import { compressPublicKey, MAINNET_ACCOUNTS } from './mainnetAccounts';

const sha256Bytes = (data: Uint8Array) => sha256(data, 'bytes');
const ripemd160Bytes = (data: Uint8Array) => ripemd160(data, 'bytes');

describe('encodeBech32', () => {
	// The valid bech32 strings from BIP-173's test vectors, with their data part as bytes.
	// https://github.com/bitcoin/bips/blob/master/bip-0173.mediawiki#test-vectors
	it.each([
		['a', '', 'a12uel5l'],
		['?', '', '?1ezyfcl'],
		[
			'an83characterlonghumanreadablepartthatcontainsthenumber1andtheexcludedcharactersbio',
			'',
			'an83characterlonghumanreadablepartthatcontainsthenumber1andtheexcludedcharactersbio1tt5tgs'
		],
		['abcdef', '00443214c74254b635cf84653a56d7c675be77df', 'abcdef1qpzry9x8gf2tvdw0s3jn54khce6mua7lmqqqxw'],
		['split', 'c5f38b70305f519bf66d85fb6cf03058f3dde463ecd7918f2dc743918f2d', 'split1checkupstagehandshakeupstreamerranterredcaperred2y9e3w'],
		// 51 bytes is 408 bits, so the 82nd word is padded.
		['1', '00'.repeat(51), `11${'q'.repeat(82)}c8247j`]
	])('encodes the BIP-173 vector with prefix %s', (prefix, data, expected) => {
		expect(encodeBech32(prefix, hexToBytes(`0x${data}`))).toBe(expected);
	});
});

describe('seiAddressFromPublicKey', () => {
	it.each(MAINNET_ACCOUNTS)('derives the address getSeiAddr returns for $evmAddress', ({ evmAddress, publicKey, seiAddress }) => {
		expect(publicKeyToAddress(publicKey)).toBe(evmAddress);
		expect(seiAddressFromPublicKey(hexToBytes(publicKey), sha256Bytes, ripemd160Bytes)).toBe(seiAddress);
	});

	it.each(MAINNET_ACCOUNTS)('derives the same address from the compressed key of $evmAddress', ({ publicKey, seiAddress }) => {
		expect(seiAddressFromPublicKey(hexToBytes(compressPublicKey(publicKey)), sha256Bytes, ripemd160Bytes)).toBe(seiAddress);
	});

	it.each([
		['a 64-byte key without its 0x04 prefix', `0x${MAINNET_ACCOUNTS[0].publicKey.slice(4)}`, /received 64 bytes starting 0x93/],
		['a 65-byte key starting 0x02', `0x02${MAINNET_ACCOUNTS[0].publicKey.slice(4)}`, /received 65 bytes starting 0x02/],
		['a 33-byte key starting 0x04', `0x04${MAINNET_ACCOUNTS[0].publicKey.slice(4, 68)}`, /received 33 bytes starting 0x04/],
		['an empty key', '0x', /received 0 bytes starting nothing/]
	] as const)('refuses %s', (_name, publicKey, error) => {
		expect(() => seiAddressFromPublicKey(hexToBytes(publicKey), sha256Bytes, ripemd160Bytes)).toThrow(error);
	});
});
