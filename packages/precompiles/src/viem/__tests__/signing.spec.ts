import { hexToBytes, keccak256, parseSignature, recoverMessageAddress, recoverTypedDataAddress, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import * as packageRoot from '../../index';
import { toAssociateArgs } from '../../signing';
import { compressPublicKey, MAINNET_ACCOUNTS } from '../../signing/__tests__/mainnetAccounts';
import * as viemEntryPoint from '../index';
import { publicKeyToSeiAddress, recoverMessageAddresses, recoverTypedDataAddresses } from '../signing';

// A throwaway key derived from a label, so the spec carries no key material.
const account = privateKeyToAccount(keccak256(stringToHex('@sei-js/precompiles viem signing spec')));

const typedData = {
	domain: { name: 'Sei Order Book', version: '1', chainId: 1329, verifyingContract: '0x000000000000000000000000000000000000dEaD' },
	types: {
		Order: [
			{ name: 'maker', type: 'address' },
			{ name: 'amount', type: 'uint256' },
			{ name: 'memo', type: 'string' }
		]
	},
	primaryType: 'Order',
	message: { maker: account.address, amount: 1_000_000n, memo: 'Grüße ✓' }
} as const;

describe('publicKeyToSeiAddress', () => {
	it.each(MAINNET_ACCOUNTS)('derives the address getSeiAddr returns for $evmAddress, from any form of its key', ({ publicKey, seiAddress }) => {
		expect(publicKeyToSeiAddress(publicKey)).toBe(seiAddress);
		expect(publicKeyToSeiAddress(hexToBytes(publicKey))).toBe(seiAddress);
		expect(publicKeyToSeiAddress(compressPublicKey(publicKey))).toBe(seiAddress);
		expect(publicKeyToSeiAddress(hexToBytes(compressPublicKey(publicKey)))).toBe(seiAddress);
	});

	it('refuses hex without its 0x prefix', () => {
		expect(() => publicKeyToSeiAddress(MAINNET_ACCOUNTS[0].publicKey.slice(2) as `0x${string}`)).toThrow(/publicKey must be 0x-prefixed hex or bytes/);
	});

	it('refuses a key of the wrong length', () => {
		expect(() => publicKeyToSeiAddress(`0x${MAINNET_ACCOUNTS[0].publicKey.slice(4)}`)).toThrow(/received 64 bytes/);
	});
});

describe('recoverMessageAddresses', () => {
	it('recovers both addresses and the public key of the signer', async () => {
		const signature = await account.signMessage({ message: 'Hello Sei' });

		expect(await recoverMessageAddresses({ message: 'Hello Sei', signature })).toEqual({
			evmAddress: account.address,
			seiAddress: publicKeyToSeiAddress(account.publicKey),
			publicKey: account.publicKey
		});
	});

	it('recovers what recoverMessageAddress does, for a raw message and every form of signature', async () => {
		const message = { raw: '0xdeadbeef' } as const;
		const signature = await account.signMessage({ message });

		for (const form of [signature, hexToBytes(signature), parseSignature(signature)]) {
			const { evmAddress } = await recoverMessageAddresses({ message, signature: form });
			expect(evmAddress).toBe(await recoverMessageAddress({ message, signature: form }));
			expect(evmAddress).toBe(account.address);
		}
	});

	it('recovers some other account from a signature over a different message', async () => {
		const signature = await account.signMessage({ message: 'Hello Sei' });

		expect((await recoverMessageAddresses({ message: 'Hello Sei!', signature })).evmAddress).not.toBe(account.address);
	});
});

describe('recoverTypedDataAddresses', () => {
	it('recovers both addresses and the public key of the signer', async () => {
		const signature = await account.signTypedData(typedData);

		const recovered = await recoverTypedDataAddresses({ ...typedData, signature });

		expect(recovered).toEqual({ evmAddress: account.address, seiAddress: publicKeyToSeiAddress(account.publicKey), publicKey: account.publicKey });
		expect(recovered.evmAddress).toBe(await recoverTypedDataAddress({ ...typedData, signature }));
	});

	it('recovers some other account from a signature over different typed data', async () => {
		const signature = await account.signTypedData(typedData);

		const recovered = await recoverTypedDataAddresses({ ...typedData, message: { ...typedData.message, amount: 1_000_001n }, signature });

		expect(recovered.evmAddress).not.toBe(account.address);
	});
});

describe('viem signing exports', () => {
	it('exports the signing helpers from the viem entrypoint and the package root', () => {
		for (const entryPoint of [viemEntryPoint, packageRoot]) {
			expect(entryPoint.publicKeyToSeiAddress).toBe(publicKeyToSeiAddress);
			expect(entryPoint.recoverMessageAddresses).toBe(recoverMessageAddresses);
			expect(entryPoint.recoverTypedDataAddresses).toBe(recoverTypedDataAddresses);
			expect(entryPoint.toAssociateArgs).toBe(toAssociateArgs);
		}
	});
});
