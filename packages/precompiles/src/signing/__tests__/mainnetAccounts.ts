type MainnetAccount = {
	transaction: `0x${string}`;
	evmAddress: `0x${string}`;
	seiAddress: string;
	publicKey: `0x${string}`;
};

/**
 * Accounts read from Sei mainnet on 2026-12-18. Each public key was recovered from the
 * signature on one of the account's transactions, and each Sei address is what the Address
 * precompile's getSeiAddr returned for the sender through https://evm-rpc.sei-apis.com.
 * They cover both parities of y, which decide the compressed key's prefix.
 */
export const MAINNET_ACCOUNTS: MainnetAccount[] = [
	{
		transaction: '0xd46d0917515966ced23c1d43e1f5b681a5b71cf43b550bc7de7d8d7a85a08351',
		evmAddress: '0x339d413CCEfD986b1B3647A9cfa9CBbE70A30749',
		seiAddress: 'sei1pxdx6zq8lr6e59m6ydw3tqn7a7s4x74t2swz6s',
		publicKey: '0x04933ea8cf934dbb99d90b0644a02b96a05714743ddbae24a7e11ce603ee7b09aa4a587533b5f9dab488a8746d3d87ede06f79568898bb3298ebb22e954f27a393'
	},
	{
		transaction: '0xd4bd0d457c2f2a6b4bd02d85da9af00872efec5129a9925113c667d0596dad45',
		evmAddress: '0x3EA8550Aa2BdCa4aC42f859a06A0E14B503bF33B',
		seiAddress: 'sei1jwkhyk4m07quhxkdp26xsuvemcr7v0z7xvjham',
		publicKey: '0x048db092cf33bf7cbc3e09ca9e9915530f8dd7ff57f1a13106855f5677639bb1df5d115da9de9b85208aedc144dcf337e2d25915ec63087c0569c4dda55189f502'
	},
	{
		transaction: '0x1b8a9208b819cfa6d04721045f80f7ee6ec0bd15502c172455ead8a1205a9031',
		evmAddress: '0x5Ee61027B175f8502616B71f177A19e4E6A6D1dd',
		seiAddress: 'sei1gpyf6avddmkcfq9tn5yh7ml33m27w89tlmvqar',
		publicKey: '0x0462584cf15b25e27245c28bdff24a6c71fb99e6c5afaefe06520402eb2580f93044f55166c4257d8a88985a6d4128577e57e050d7430eca08d838c0e81e23ed83'
	}
];

/** The 33-byte compressed form of an uncompressed public key. */
export function compressPublicKey(publicKey: `0x${string}`): `0x${string}` {
	const yIsOdd = Number.parseInt(publicKey.slice(-2), 16) % 2 === 1;
	return `0x${yIsOdd ? '03' : '02'}${publicKey.slice(4, 68)}`;
}
