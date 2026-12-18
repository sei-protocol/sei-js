import { Wallet } from 'ethers';
import { concat, encodeFunctionData, type Hex, hexToBigInt, hexToNumber, keccak256, numberToHex, recoverMessageAddress, slice, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getAddressPrecompileEthersV6Contract } from '../../ethers';
import { ADDRESS_PRECOMPILE_ABI } from '../../precompiles';
import { publicKeyToSeiAddress } from '../../viem/signing';
import { type AssociateArgs, toAssociateArgs } from '../association';
import { addressesAssociateLinks } from './addrPrecompile';

const CURVE_ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

// Throwaway keys derived from a label, so the spec carries no key material.
const testKey = (label: string): Hex => keccak256(stringToHex(`@sei-js/precompiles association spec: ${label}`));
const account = privateKeyToAccount(testKey('viem account'));
const wallet = new Wallet(testKey('ethers wallet'));

const encodeAssociate = (args: AssociateArgs | readonly [string, string, string, string]) =>
	encodeFunctionData({ abi: ADDRESS_PRECOMPILE_ABI, functionName: 'associate', args });

const word = (value: bigint) => value.toString(16).padStart(64, '0');
const signatureOf = (r: bigint, s: bigint, v: number) => `0x${word(r)}${word(s)}${v.toString(16).padStart(2, '0')}`;

const MESSAGES: [string, string][] = [
	['an ASCII', 'Link my EVM and Sei addresses'],
	['a non-ASCII', 'Grüße aus Zürich ✓ 🚀 链接'],
	['a multi-line', 'Link my addresses\nNonce: 42\n'],
	['an all-NUL', '\0'.repeat(32)],
	['an empty', ''],
	['a hex-looking', '0xdeadbeef']
];

describe('toAssociateArgs', () => {
	it.each(MESSAGES)('links the viem signer of %s message', async (_name, message) => {
		const signature = await account.signMessage({ message });

		const linked = await addressesAssociateLinks(encodeAssociate(toAssociateArgs({ message, signature })));

		expect(linked).toEqual({ evmAddress: account.address, seiAddress: publicKeyToSeiAddress(account.publicKey) });
	});

	it.each(MESSAGES)('links the ethers signer of %s message, encoded by ethers', async (_name, message) => {
		const signature = await wallet.signMessage(message);
		const contract = getAddressPrecompileEthersV6Contract(wallet);

		const calldata = contract.interface.encodeFunctionData('associate', toAssociateArgs({ message, signature })) as Hex;

		expect((await addressesAssociateLinks(calldata)).evmAddress).toBe(wallet.address as Hex);
	});

	it('prefixes the message with its length in UTF-8 bytes', async () => {
		for (const [message, bytes] of [
			['hi', 2],
			['é', 2],
			['链', 3],
			['🚀', 4],
			['', 0]
		] as const) {
			const signature = await account.signMessage({ message });
			expect(toAssociateArgs({ message, signature })[3]).toBe(`\x19Ethereum Signed Message:\n${bytes}${message}`);
		}
	});

	it('passes the recovery bit as v, and r and s as 32-byte words', async () => {
		const signature = await account.signMessage({ message: 'hi' });

		const [v, r, s] = toAssociateArgs({ message: 'hi', signature });

		expect(v).toBe(hexToNumber(slice(signature, 64)) === 27 ? '0x0' : '0x1');
		expect(r).toBe(slice(signature, 0, 32));
		expect(s).toBe(slice(signature, 32, 64));
	});

	it('keeps the leading zeros of r and s', () => {
		const [v, r, s] = toAssociateArgs({ message: 'hi', signature: signatureOf(1n, 2n, 28) });

		expect([v, r, s]).toEqual(['0x1', `0x${word(1n)}`, `0x${word(2n)}`]);
	});

	it('reads a v of 27 or 28, a recovery bit of 0 or 1 and upper-case hex alike', async () => {
		const signature = await account.signMessage({ message: 'hi' });
		const withRecoveryBit = concat([slice(signature, 0, 64), numberToHex(hexToNumber(slice(signature, 64)) - 27, { size: 1 })]);
		const upperCase = `0x${signature.slice(2).toUpperCase()}`;

		const expected = toAssociateArgs({ message: 'hi', signature });

		expect(toAssociateArgs({ message: 'hi', signature: withRecoveryBit })).toEqual(expected);
		expect(toAssociateArgs({ message: 'hi', signature: upperCase })).toEqual(expected);
	});

	it('moves s into the lower half of the curve order, which the precompile requires', async () => {
		const message = 'Link my EVM and Sei addresses';
		const signature = await account.signMessage({ message });
		const s = hexToBigInt(slice(signature, 32, 64));
		const flippedV = hexToNumber(slice(signature, 64)) === 27 ? 28 : 27;
		const highS = concat([slice(signature, 0, 32), numberToHex(CURVE_ORDER - s, { size: 32 }), numberToHex(flippedV, { size: 1 })]);
		// The same signature by the same key, in the form a signer that doesn't normalise s returns.
		expect(await recoverMessageAddress({ message, signature: highS })).toBe(account.address);

		const args = toAssociateArgs({ message, signature: highS });

		expect(args).toEqual(toAssociateArgs({ message, signature }));
		expect((await addressesAssociateLinks(encodeAssociate(args))).evmAddress).toBe(account.address);
		const [v, r, , customMessage] = args;
		const passedThrough = [v === '0x0' ? '0x1' : '0x0', r, numberToHex(CURVE_ORDER - s, { size: 32 }), customMessage] as const;
		await expect(addressesAssociateLinks(encodeAssociate(passedThrough))).rejects.toThrow('invalid transaction v, r, s values');
	});

	describe('the arguments it gets right', () => {
		const message = 'Grüße aus Zürich ✓ 🚀 链接';

		it('links some other account, without reverting, when the length counts UTF-16 code units', async () => {
			const signature = await account.signMessage({ message });
			const [v, r, s] = toAssociateArgs({ message, signature });

			const linked = await addressesAssociateLinks(encodeAssociate([v, r, s, `\x19Ethereum Signed Message:\n${message.length}${message}`]));

			expect(linked.evmAddress).not.toBe(account.address);
		});

		it('links some other account, without reverting, when the message is passed without its prefix', async () => {
			const signature = await account.signMessage({ message });
			const [v, r, s] = toAssociateArgs({ message, signature });

			const linked = await addressesAssociateLinks(encodeAssociate([v, r, s, message]));

			expect(linked.evmAddress).not.toBe(account.address);
		});

		it('is refused when v is the 27 or 28 at the end of the signature', async () => {
			const signature = await account.signMessage({ message });
			const [, r, s, customMessage] = toAssociateArgs({ message, signature });

			await expect(addressesAssociateLinks(encodeAssociate([numberToHex(hexToNumber(slice(signature, 64))), r, s, customMessage]))).rejects.toThrow(
				'invalid transaction v, r, s values'
			);
		});
	});

	it.each([
		['a message that is not a string', { message: 42, signature: signatureOf(1n, 1n, 27) }, /message must be the string that was signed, received number/],
		// viem signs and encodes an unpaired surrogate as U+FFFD, ethers as CESU-8 or not at all.
		['a message with an unpaired high surrogate', { message: 'half a pair: \ud83d', signature: signatureOf(1n, 1n, 27) }, /unpaired surrogate at index 13/],
		['a message with an unpaired low surrogate', { message: '\ude80 is the other half', signature: signatureOf(1n, 1n, 27) }, /unpaired surrogate at index 0/],
		['a signature that is not hex', { message: 'hi', signature: 'not a signature' }, /received 'not a signature'/],
		['a signature as bytes', { message: 'hi', signature: new Uint8Array(65) }, /received a Uint8Array of 65 bytes/],
		['a 64-byte compact signature', { message: 'hi', signature: `0x${word(1n)}${word(1n)}` }, /received 64 bytes$/],
		[
			'a smart account signature',
			{ message: 'hi', signature: `0x${'ab'.repeat(200)}` },
			/received 200 bytes\. A smart account signature \(ERC-1271, ERC-6492\)/
		],
		['a v of 37', { message: 'hi', signature: signatureOf(1n, 1n, 37) }, /received 37$/],
		['an r of 0', { message: 'hi', signature: signatureOf(0n, 1n, 27) }, /r and s must each be at least 1 and below the curve order/],
		['an s of 0', { message: 'hi', signature: signatureOf(1n, 0n, 27) }, /r and s must each be at least 1 and below the curve order/],
		['an r at the curve order', { message: 'hi', signature: signatureOf(CURVE_ORDER, 1n, 27) }, /r and s must each be at least 1 and below the curve order/],
		['an s at the curve order', { message: 'hi', signature: signatureOf(1n, CURVE_ORDER, 27) }, /r and s must each be at least 1 and below the curve order/]
	])('refuses %s', (_name, parameters, error) => {
		expect(() => toAssociateArgs(parameters as never)).toThrow(TypeError);
		expect(() => toAssociateArgs(parameters as never)).toThrow(error);
	});
});
