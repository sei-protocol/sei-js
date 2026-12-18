import { hashMessage, keccak256, recoverAddress, SigningKey, TypedDataEncoder, toUtf8Bytes, Wallet } from 'ethers';
import { privateKeyToAccount } from 'viem/accounts';
import * as packageRoot from '../../index';
import { toAssociateArgs } from '../../signing';
import { MAINNET_ACCOUNTS } from '../../signing/__tests__/mainnetAccounts';
import { publicKeyToSeiAddress, recoverMessageAddresses, recoverTypedDataAddresses } from '../../viem/signing';
import * as ethersEntryPoint from '../index';
import { computeSeiAddress, recoverAddresses } from '../signing';

// A throwaway key derived from a label, so the spec carries no key material.
const privateKey = keccak256(toUtf8Bytes('@sei-js/precompiles ethers signing spec')) as `0x${string}`;
const wallet = new Wallet(privateKey);
// ethers types addresses and keys as plain strings.
const walletAddress = wallet.address as `0x${string}`;
const walletPublicKey = wallet.signingKey.publicKey as `0x${string}`;

const domain = { name: 'Sei Order Book', version: '1', chainId: 1329, verifyingContract: '0x000000000000000000000000000000000000dEaD' } as const;
const types = {
	Order: [
		{ name: 'maker', type: 'address' },
		{ name: 'amount', type: 'uint256' },
		{ name: 'memo', type: 'string' }
	]
};
const value = { maker: wallet.address, amount: 1_000_000n, memo: 'Grüße ✓' };

describe('computeSeiAddress', () => {
	it.each(MAINNET_ACCOUNTS)('derives the address getSeiAddr returns for $evmAddress, from either form of its key', ({ publicKey, seiAddress }) => {
		expect(computeSeiAddress(publicKey)).toBe(seiAddress);
		expect(computeSeiAddress(SigningKey.computePublicKey(publicKey, true))).toBe(seiAddress);
	});

	it('takes a private key or a SigningKey, as computeAddress does', () => {
		const expected = publicKeyToSeiAddress(privateKeyToAccount(privateKey).publicKey);

		expect(computeSeiAddress(privateKey)).toBe(expected);
		expect(computeSeiAddress(wallet.signingKey)).toBe(expected);
	});

	it('refuses a string that is not a key', () => {
		expect(() => computeSeiAddress('0x1234')).toThrow();
	});
});

describe('recoverAddresses', () => {
	it('recovers both addresses and the public key of the signer of a message', async () => {
		const signature = await wallet.signMessage('Hello Sei');

		const recovered = recoverAddresses(hashMessage('Hello Sei'), signature);

		expect(recovered).toEqual({ evmAddress: walletAddress, seiAddress: computeSeiAddress(wallet.signingKey), publicKey: walletPublicKey });
		expect(recovered.evmAddress).toBe(recoverAddress(hashMessage('Hello Sei'), signature) as `0x${string}`);
	});

	it('recovers the signer of typed data', async () => {
		const signature = await wallet.signTypedData(domain, types, value);

		expect(recoverAddresses(TypedDataEncoder.hash(domain, types, value), signature).evmAddress).toBe(walletAddress);
	});

	it('recovers what the viem helpers do from the same signatures', async () => {
		const message = 'Grüße aus Zürich ✓ 🚀';
		const signature = (await wallet.signMessage(message)) as `0x${string}`;
		const typedSignature = (await wallet.signTypedData(domain, types, value)) as `0x${string}`;

		expect(recoverAddresses(hashMessage(message), signature)).toEqual(await recoverMessageAddresses({ message, signature }));
		expect(recoverAddresses(TypedDataEncoder.hash(domain, types, value), typedSignature)).toEqual(
			await recoverTypedDataAddresses({ domain, types, primaryType: 'Order', message: value, signature: typedSignature })
		);
	});
});

describe('ethers signing exports', () => {
	it('exports the signing helpers from the ethers entrypoint and the package root', () => {
		for (const entryPoint of [ethersEntryPoint, packageRoot]) {
			expect(entryPoint.computeSeiAddress).toBe(computeSeiAddress);
			expect(entryPoint.recoverAddresses).toBe(recoverAddresses);
			expect(entryPoint.toAssociateArgs).toBe(toAssociateArgs);
		}
	});
});
