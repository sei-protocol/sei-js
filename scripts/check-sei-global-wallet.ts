import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
	type AuditReport,
	advisoriesFixedUpstream,
	advisoriesOutsideWaiver,
	describeAuditFindings,
	ghsaIdsIn,
	npmAuditFailureReason,
	npmReportedAdvisories
} from './consumer-audit.js';
import { documentedOverrideBlocks } from './documented-overrides.js';
import { highestVersion, normalizeNpmViewVersions, parseNpmViewResult } from './dynamic-package-contract.js';
import { collectDynamicLineVersions, findDynamicLineConflicts, formatDynamicLineConflicts, listDynamicPackageInstallations } from './dynamic-package-lock.js';
import { scopedOverrideDrift, scopedOverrideProofFailure } from './scoped-override.js';

interface ProcessResult {
	exitCode: number;
	stderr: string;
	stdout: string;
}

interface PackResult {
	filename: string;
	files: Array<{ path: string }>;
}

interface PackageLock {
	packages: Record<string, { dependencies?: Record<string, string>; version?: string }>;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packageDir = join(root, 'packages/sei-global-wallet');
// Documented in packages/sei-global-wallet/README.md: skips the clean npm
// consumers and the whole Bun path, so it never substitutes for a full run.
const fastCheck = process.env.SEI_GLOBAL_WALLET_FAST_CHECK === '1';
// Advisories accepted on the optional AA path only, where no fix is reachable.
// The default wallet-only consumer stays strictly audit-clean, so neither list
// can excuse a finding an application gets from a plain install.
//
// `stream-json` is shared by both: the Solana RPC client's CommonJS `jayson`
// requires it, and every version outside its advisories is ESM-only under a
// moved `src/` layout, so an override turns them into a MODULE_NOT_FOUND.
const acceptedNpmAdvisories: readonly string[] = ['GHSA-528h-pc64-c93x', 'GHSA-hqr4-qq8f-hg3x', 'GHSA-mjw6-4jj6-33hc'];
const acceptedBunAdvisories: readonly string[] = ['GHSA-378v-28hj-76wf', 'GHSA-528h-pc64-c93x', 'GHSA-hqr4-qq8f-hg3x', 'GHSA-mjw6-4jj6-33hc'];

const manifest = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8')) as {
	dependencies: Record<string, string>;
	peerDependencies: Record<string, string>;
};
const dynamicRange = manifest.dependencies['@dynamic-labs/global-wallet-client'];

// The published manifest carries a range so consumers inherit upstream fixes;
// exactness belongs to the lockfile, not the contract.
const assertSatisfiesDynamicRange = (version: string | undefined, label: string) => {
	assert(version, `${label} did not resolve @dynamic-labs/global-wallet-client`);
	assert(Bun.semver.satisfies(version, dynamicRange), `${label} resolved @dynamic-labs/global-wallet-client@${version}, outside the declared ${dynamicRange}`);
	return version;
};

const assertMajor = (version: string | undefined, major: string, label: string) => {
	assert(version, `${label} was not installed`);
	assert(version.startsWith(`${major}.`), `${label} resolved ${version}, expected ${major}.x`);
};

const reportWaiverProgress = (message: string) => {
	console.warn(`[waiver] ${message}`);
};

const run = async (command: string[], cwd: string, allowFailure = false): Promise<ProcessResult> => {
	const child = Bun.spawn(command, {
		cwd,
		env: process.env,
		stderr: 'pipe',
		stdout: 'pipe'
	});
	const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);

	if (!allowFailure && exitCode !== 0) {
		throw new Error(`${command.join(' ')} failed in ${cwd}\n${stderr}${stdout}`);
	}

	return { exitCode, stderr, stdout };
};

const parseJsonOutput = <T>(output: string): T => {
	const plain = output;
	const objectStart = plain.indexOf('{');
	const arrayStart = plain.indexOf('[');
	const start = objectStart === -1 ? arrayStart : arrayStart === -1 ? objectStart : Math.min(objectStart, arrayStart);
	const end = Math.max(plain.lastIndexOf('}'), plain.lastIndexOf(']'));
	assert(start >= 0 && end >= start, `Expected JSON output, received:\n${plain}`);
	return JSON.parse(plain.slice(start, end + 1)) as T;
};

const writeJson = (path: string, value: unknown) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`);

const viewJson = async <T>(specifier: string, field: string): Promise<T | undefined> => {
	const command = ['npm', 'view', specifier, field, '--json'];
	return parseNpmViewResult<T>(await run(command, root, true), command.join(' '));
};

const viewVersions = async (specifier: string) => normalizeNpmViewVersions(await viewJson<string | string[]>(specifier, 'version'));

/**
 * Dynamic pins `@dynamic-labs/ethereum-aa` as an exact peer of the client and
 * pins its internal packages to the client's version, so the AA version these
 * consumers install has to track whatever `dynamicRange` resolves to now rather
 * than a constant here. A stale pin does not fail the install: npm cannot place
 * the newer client's exact peer next to an older root copy, so it nests the
 * client under this package and duplicates the whole Dynamic runtime instead.
 */
const resolveDynamicContract = async () => {
	const clientVersions = await viewVersions(`@dynamic-labs/global-wallet-client@${dynamicRange}`);
	assert(clientVersions.length > 0, `No @dynamic-labs/global-wallet-client version satisfies the declared ${dynamicRange}`);
	const client = highestVersion(clientVersions);

	const peers = await viewJson<Record<string, string>>(`@dynamic-labs/global-wallet-client@${client}`, 'peerDependencies');
	const aaRange = peers?.['@dynamic-labs/ethereum-aa'];
	assert(aaRange, `@dynamic-labs/global-wallet-client@${client} no longer declares an @dynamic-labs/ethereum-aa peer`);

	// Resolved to a concrete version, not passed through as a range, so the lock
	// assertions below stay exact even if Dynamic ever loosens the peer.
	const aaVersions = await viewVersions(`@dynamic-labs/ethereum-aa@${aaRange}`);
	assert(aaVersions.length > 0, `No @dynamic-labs/ethereum-aa version satisfies the ${aaRange} peer of @dynamic-labs/global-wallet-client@${client}`);

	return { client, ethereumAa: highestVersion(aaVersions) };
};

// AA follows the resolved Dynamic client's exact peer; the remaining versions
// are the fixed compatibility set these consumers exercise. The published peer
// ranges stay wider on purpose, so an application that already carries one of
// these packages keeps resolving.
const makeTestedPeerVersions = (ethereumAa: string) =>
	({
		'@dynamic-labs/ethereum-aa': ethereumAa,
		'@solana/wallet-standard-features': '^1.2.0',
		'@solana/web3.js': '1.98.1',
		'@wallet-standard/base': '^1.0.1',
		'@wallet-standard/features': '^1.0.3',
		'@wallet-standard/wallet': '^1.1.0',
		'@zerodev/sdk': '5.5.7',
		viem: '2.58.10',
		'zksync-sso': '0.2.0'
	}) as const;

type TestedPeerVersions = ReturnType<typeof makeTestedPeerVersions>;

// Current Viem releases depend on an Ox that ships a Tempo `VirtualMaster`
// miner, whose Node worker pool imports `node:worker_threads` through a
// constant. Vite resolves it, and warns, while loading the module graph. No
// wallet path reaches the miner and it is tree-shaken out, which the bundle
// scan in runBrowserBundle enforces, so it is the only importer the Vite check
// tolerates.
const toleratedWorkerThreadsImporter = /(?:^|\/)node_modules\/ox\/_esm\/tempo\/internal\/virtualMasterPool\.js$/;

const assertTestedPeersFitPublishedRanges = (testedPeerVersions: TestedPeerVersions) => {
	// Guards the two from drifting: every version the harness installs has to be
	// allowed by the range the package publishes. This is what catches Dynamic
	// moving its own peer pin outside the range published here.
	for (const [name, tested] of Object.entries(testedPeerVersions)) {
		const declared = manifest.peerDependencies[name];
		if (!declared || tested.startsWith('^')) continue;

		assert(Bun.semver.satisfies(tested, declared), `Harness installs ${name}@${tested}, which the published ${name}@${declared} peer range excludes`);
	}
};

// Exact transitive pins Dynamic carries that a root override has to correct.
// Flat by necessity: Bun cannot nest overrides, so every entry here has to be
// safe to apply globally.
const baseSafeOverrides = {
	axios: '1.20.0',
	sharp: '0.35.5',
	uuid: '11.1.1',
	zod: '4.6.7'
};
const overriddenTransitivePins = Object.keys(baseSafeOverrides);
const npmRuntimeOverrides = {
	...baseSafeOverrides,
	viem: {
		ws: '8.23.1'
	}
};
// Declares `ws@8.21.0`, so an install of it only reaches the override's `ws`
// if the override takes effect. The tested Viem already declares that `ws`,
// so the full npm consumer resolves the same version with or without it.
const overrideProofViem = '2.57.19';
const npmSafeOverrides = {
	...npmRuntimeOverrides,
	'ethjs-unit': {
		'bn.js': '4.12.5'
	},
	'number-to-bn': {
		'bn.js': '4.12.5'
	}
};

/**
 * The README's override blocks are the only form of this guidance an
 * application can act on, and they are maintained by hand in three places, so
 * they are asserted against the sets the consumers below actually install.
 * Documented-but-untested overrides would otherwise be possible.
 */
const assertDocumentedOverridesMatch = async () => {
	const readme = await readFile(join(packageDir, 'README.md'), 'utf8');
	assert.deepEqual(
		documentedOverrideBlocks(readme, 'Required consumer overrides'),
		[npmRuntimeOverrides, baseSafeOverrides, npmSafeOverrides],
		'The README override blocks no longer match the sets this verifier installs. Expected npm without the AA path, then Bun, then npm with it.'
	);
};

const walletOnlyManifest = (tarball: string, overrides?: Record<string, unknown>) => ({
	name: 'sei-global-wallet-audit-consumer',
	private: true,
	type: 'module',
	dependencies: {
		'@sei-js/sei-global-wallet': `file:${tarball}`
	},
	...(overrides ? { overrides } : {})
});

const fullConsumerManifest = (tarball: string, packageManager: 'bun' | 'npm', dynamicClientVersion: string, testedPeerVersions: TestedPeerVersions) => ({
	name: 'sei-global-wallet-full-consumer',
	private: true,
	type: 'module',
	dependencies: {
		...testedPeerVersions,
		'@dynamic-labs/global-wallet-client': dynamicClientVersion,
		'@sei-js/sei-global-wallet': `file:${tarball}`,
		'ethjs-unit': '0.1.6',
		'number-to-bn': '1.7.0'
	},
	devDependencies: {
		esbuild: '0.28.2',
		typescript: '5.9.3',
		vite: '8.2.4'
	},
	overrides: packageManager === 'npm' ? npmSafeOverrides : baseSafeOverrides
});

/**
 * Typechecks the entrypoints that need no optional peer, with `skipLibCheck`
 * off, inside a consumer where no optional peer is installed. The full consumer
 * installs every peer and skips lib checks, so it cannot catch an emitted
 * declaration that leaks a type from a peer the consumer never installed.
 */
const assertDeclarationsResolveWithoutOptionalPeers = async (consumerDir: string) => {
	await writeFile(
		join(consumerDir, 'strict-types.ts'),
		`import Wallet, { connect } from '@sei-js/sei-global-wallet';
import { eip6963ProviderInfo, registerEIP6963Provider, unregisterEIP6963Provider } from '@sei-js/sei-global-wallet/eip6963';
import { createEIP1193Provider } from '@sei-js/sei-global-wallet/ethereum';

void [Wallet, connect, eip6963ProviderInfo, registerEIP6963Provider, unregisterEIP6963Provider, createEIP1193Provider];
`
	);
	await writeJson(join(consumerDir, 'tsconfig.strict.json'), {
		compilerOptions: {
			lib: ['ES2022', 'DOM'],
			module: 'ESNext',
			moduleResolution: 'Bundler',
			noEmit: true,
			skipLibCheck: false,
			strict: true,
			target: 'ES2022'
		},
		files: ['strict-types.ts']
	});

	// Uses the workspace compiler so the minimal consumer stays free of a
	// TypeScript install, which would otherwise pollute its audit surface.
	const strictTypecheck = await run([join(root, 'node_modules/.bin/tsc'), '--project', 'tsconfig.strict.json'], consumerDir, true);
	const output = `${strictTypecheck.stdout}${strictTypecheck.stderr}`;
	// Upstream declarations are outside this package's control, so only fail on
	// diagnostics raised against what this package publishes.
	const ownDiagnostics = output
		.split('\n')
		.filter((line) => /@sei-js\/sei-global-wallet\/dist\/.*error TS/.test(line))
		.sort();
	assert.deepEqual(
		ownDiagnostics,
		[],
		`Published declarations do not resolve without optional peers installed:\n${ownDiagnostics.join('\n')}\n\nFull output:\n${output}`
	);
};

const setupConsumerFiles = async (consumerDir: string) => {
	await writeFile(
		join(consumerDir, 'check-ssr.mjs'),
		`import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const [root, eip6963, ethereum, solana, zerodev] = await Promise.all([
	import('@sei-js/sei-global-wallet'),
	import('@sei-js/sei-global-wallet/eip6963'),
	import('@sei-js/sei-global-wallet/ethereum'),
	import('@sei-js/sei-global-wallet/solana'),
	import('@sei-js/sei-global-wallet/zerodev')
]);
assert.equal(root.default, root.Wallet);
assert.equal(typeof root.connect, 'function');
assert.equal(typeof eip6963.registerEIP6963Provider, 'function');
assert.equal(typeof ethereum.createEIP1193Provider, 'function');
assert.equal(typeof solana.createSolanaWallet, 'function');
assert.equal(typeof solana.registerSolanaStandard, 'function');
assert.equal(typeof zerodev.createKernelClient, 'function');
const iconBytes = Buffer.from(eip6963.eip6963ProviderInfo.icon.split(',')[1], 'base64');
assert.equal(iconBytes.at(-1), 10);
assert.equal(createHash('sha256').update(iconBytes).digest('hex'), 'e288cd08b510afbc19f1ea85c990397de2cad2077459a6833d64e26f86b761fa');
console.log('SSR entrypoints OK');
`
	);
	await writeFile(
		join(consumerDir, 'check-edge-native.mjs'),
		`import assert from 'node:assert/strict';

Reflect.deleteProperty(globalThis, 'global');
Reflect.deleteProperty(globalThis, 'process');
const [root, eip6963, ethereum, solana, zerodev] = await Promise.all([
	import('@sei-js/sei-global-wallet'),
	import('@sei-js/sei-global-wallet/eip6963'),
	import('@sei-js/sei-global-wallet/ethereum'),
	import('@sei-js/sei-global-wallet/solana'),
	import('@sei-js/sei-global-wallet/zerodev')
]);
assert.equal(globalThis.global, globalThis);
assert.equal(globalThis.process?.browser, true);
assert.equal(root.default, root.Wallet);
assert.equal(typeof eip6963.registerEIP6963Provider, 'function');
assert.equal(typeof ethereum.createEIP1193Provider, 'function');
assert.equal(typeof solana.createSolanaWallet, 'function');
assert.equal(typeof zerodev.createKernelClient, 'function');
`
	);
	await writeFile(
		join(consumerDir, 'check-local-aa.mjs'),
		`import assert from 'node:assert/strict';
import ethjsUnit from 'ethjs-unit';
import numberToBN from 'number-to-bn';
import { getEcdsaValidator, PaymasterTypeEnum } from '@dynamic-labs/ethereum-aa';
import { Connection, PublicKey } from '@solana/web3.js';
import { KernelEIP1193Provider } from '@zerodev/sdk/providers';

const converted = numberToBN('0x2a');
assert.equal(converted.constructor.wordSize, 26);
assert.equal(converted.toString(10), '42');
assert.equal(ethjsUnit.toWei('1', 'ether').toString(10), '1000000000000000000');
assert.equal(PaymasterTypeEnum.NONE, 'NONE');
assert.equal(typeof getEcdsaValidator(), 'function');
const publicKey = new PublicKey('11111111111111111111111111111111');
assert.equal(publicKey.toBase58(), '11111111111111111111111111111111');
const connection = new Connection('http://127.0.0.1:8899', 'confirmed');
assert.equal(connection.rpcEndpoint, 'http://127.0.0.1:8899');

const address = '0x0000000000000000000000000000000000000042';
const kernelClient = {
	account: { address },
	transport: {
		request() {
			throw new Error('network transport must not be called');
		}
	}
};
const provider = new KernelEIP1193Provider(kernelClient);
assert.deepEqual(await provider.request({ method: 'eth_accounts' }), [address]);
let emitted = false;
provider.on('accountsChanged', () => {
	emitted = true;
});
provider.emit('accountsChanged', [address]);
assert.equal(emitted, true);
`
	);
	await writeFile(
		join(consumerDir, 'browser-setup.mjs'),
		`globalThis.__eipAnnouncements = [];
globalThis.__solanaWallets = [];
window.addEventListener('eip6963:announceProvider', (event) => {
	globalThis.__eipAnnouncements.push(event.detail);
});
window.addEventListener('wallet-standard:register-wallet', (event) => {
	event.detail({
		register(wallet) {
			globalThis.__solanaWallets.push(wallet);
		}
	});
});
`
	);
	await writeFile(
		join(consumerDir, 'browser-entry.mjs'),
		`import './browser-setup.mjs';
import Wallet, { connect } from '@sei-js/sei-global-wallet';
import { eip6963ProviderInfo } from '@sei-js/sei-global-wallet/eip6963';
import { createEIP1193Provider } from '@sei-js/sei-global-wallet/ethereum';
import { createSolanaWallet } from '@sei-js/sei-global-wallet/solana';

window.dispatchEvent(new Event('eip6963:requestProvider'));
window.dispatchEvent(new Event('eip6963:requestProvider'));
globalThis.__walletCheck = {
	announcements: globalThis.__eipAnnouncements.length,
	globalReady: global === globalThis,
	icon: eip6963ProviderInfo.icon,
	name: eip6963ProviderInfo.name,
	root: typeof Wallet === 'object' && typeof connect === 'function',
	solanaRegistrations: globalThis.__solanaWallets.length,
	subpaths:
		typeof createEIP1193Provider === 'function' &&
		typeof createSolanaWallet === 'function'
};
`
	);
	await writeFile(
		join(consumerDir, 'browser-esbuild-entry.mjs'),
		`import './browser-entry.mjs';
import { createKernelClient } from '@sei-js/sei-global-wallet/zerodev';
import { KernelEIP1193Provider } from '@zerodev/sdk/providers';

const address = '0x0000000000000000000000000000000000000042';
const provider = new KernelEIP1193Provider({
	account: { address },
	transport: {
		request() {
			throw new Error('browser check must not use the network');
		}
	}
});
const publicExportOperation = createKernelClient({ wallet: {} }).then(
	() => false,
	(error) => error instanceof Error && error.message === 'Client not present'
);
const providerOperation = provider
	.request({ method: 'eth_accounts' })
	.then((accounts) => accounts.length === 1 && accounts[0] === address);
globalThis.__walletCheck.zerodev = Promise.all([publicExportOperation, providerOperation]).then((checks) => checks.every(Boolean));
`
	);
	await writeFile(
		join(consumerDir, 'edge-entry.mjs'),
		`import Wallet, { connect } from '@sei-js/sei-global-wallet';
import { registerEIP6963Provider } from '@sei-js/sei-global-wallet/eip6963';
import { createEIP1193Provider } from '@sei-js/sei-global-wallet/ethereum';
import { createSolanaWallet } from '@sei-js/sei-global-wallet/solana';
import { createKernelClient } from '@sei-js/sei-global-wallet/zerodev';

globalThis.__edgeCheck = {
	aliases: global === globalThis && process.browser === true,
	entrypoints:
		typeof Wallet === 'object' &&
		typeof connect === 'function' &&
		typeof registerEIP6963Provider === 'function' &&
		typeof createEIP1193Provider === 'function' &&
		typeof createSolanaWallet === 'function' &&
		typeof createKernelClient === 'function'
};
`
	);
	await writeFile(
		join(consumerDir, 'typecheck.ts'),
		`import Wallet, { connect } from '@sei-js/sei-global-wallet';
import {
	type EIP6963ProviderDetail,
	eip6963ProviderInfo,
	registerEIP6963Provider
} from '@sei-js/sei-global-wallet/eip6963';
import { createEIP1193Provider } from '@sei-js/sei-global-wallet/ethereum';
import { createSolanaWallet, registerSolanaStandard } from '@sei-js/sei-global-wallet/solana';
import { createKernelClient } from '@sei-js/sei-global-wallet/zerodev';

const detail: EIP6963ProviderDetail | undefined = undefined;
void [Wallet, connect, detail, eip6963ProviderInfo, registerEIP6963Provider, createEIP1193Provider, createSolanaWallet, registerSolanaStandard, createKernelClient];
`
	);
	await writeJson(join(consumerDir, 'tsconfig.json'), {
		compilerOptions: {
			lib: ['ES2022', 'DOM'],
			module: 'ESNext',
			moduleResolution: 'Bundler',
			noEmit: true,
			skipLibCheck: true,
			strict: true,
			target: 'ES2022'
		},
		files: ['typecheck.ts']
	});
	await writeFile(
		join(consumerDir, 'vite.config.mjs'),
		`import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
	build: {
		emptyOutDir: true,
		lib: {
			entry: fileURLToPath(new URL('./browser-esbuild-entry.mjs', import.meta.url)),
			fileName: 'wallet',
			formats: ['iife'],
			name: 'SeiWalletConsumerCheck'
		},
		minify: false,
		outDir: 'vite-dist'
	}
});
`
	);
};

const makeStorage = (): Storage => {
	const values = new Map<string, string>();
	return {
		get length() {
			return values.size;
		},
		clear: () => values.clear(),
		getItem: (key) => values.get(key) ?? null,
		key: (index) => [...values.keys()][index] ?? null,
		removeItem: (key) => values.delete(key),
		setItem: (key, value) => values.set(key, String(value))
	};
};

const runBrowserBundle = async (bundlePath: string, expectZeroDev: boolean) => {
	const eventTarget = new EventTarget();
	const storage = makeStorage();
	const context: Record<string, unknown> = {
		AbortController,
		Blob,
		CustomEvent,
		Event,
		EventTarget,
		MessageChannel,
		TextDecoder,
		TextEncoder,
		URL,
		URLSearchParams,
		addEventListener: eventTarget.addEventListener.bind(eventTarget),
		atob,
		btoa,
		clearInterval,
		clearTimeout,
		console: {
			...console,
			debug: () => {},
			error: () => {}
		},
		crypto: webcrypto,
		dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget),
		fetch,
		localStorage: storage,
		navigator: {},
		performance,
		queueMicrotask,
		removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
		sessionStorage: makeStorage(),
		setInterval,
		setTimeout,
		structuredClone
	};
	context.globalThis = context;
	context.self = context;
	context.window = context;

	const bundle = await readFile(bundlePath, 'utf8');
	assert(!bundle.includes('node:worker_threads'), `${bundlePath} contains a node:worker_threads browser runtime path`);
	assert(!bundle.includes('"worker_threads"'), `${bundlePath} contains a worker_threads browser runtime path`);
	try {
		vm.runInNewContext(bundle, context, {
			filename: bundlePath,
			timeout: 10_000
		});
	} catch (error) {
		const message =
			typeof error === 'object' && error && 'stack' in error && typeof error.stack === 'string'
				? error.stack
				: error instanceof Error
					? error.message
					: String(error);
		const line = Number(message.match(/:(\d+):\d+/)?.[1]);
		const lines = bundle.split('\n');
		const nearbySource = Number.isFinite(line) ? lines.slice(Math.max(0, line - 4), line + 3).join('\n') : '';
		const shimLine = lines.findIndex((sourceLine) => sourceLine.includes('Dynamic 4.x reads'));
		const shimSource = shimLine >= 0 ? lines.slice(shimLine, shimLine + 28).join('\n') : 'browser shim not found';
		throw new Error(`${message}\n${nearbySource}\n--- browser shim (line ${shimLine + 1}) ---\n${shimSource}`);
	}

	const result = context.__walletCheck as {
		announcements: number;
		globalReady: boolean;
		icon: string;
		name: string;
		root: boolean;
		solanaRegistrations: number;
		subpaths: boolean;
		zerodev?: boolean | Promise<boolean>;
	};
	assert(result, `Browser bundle did not produce a result: ${bundlePath}`);
	assert.equal(result.globalReady, true);
	assert.equal(result.root, true);
	assert.equal(result.subpaths, true);
	if (expectZeroDev) assert.equal(await result.zerodev, true);
	assert.equal(result.announcements, 3);
	assert.equal(result.solanaRegistrations, 1);
	assert.equal(result.name, 'Sei Global Wallet');
	assert.match(result.icon, /^data:image\/svg\+xml;base64,/);
};

const runEdgeBundle = async (bundlePath: string) => {
	const context: Record<string, unknown> = {
		AbortController,
		Blob,
		CustomEvent,
		Event,
		EventTarget,
		MessageChannel,
		TextDecoder,
		TextEncoder,
		URL,
		URLSearchParams,
		atob,
		btoa,
		clearInterval,
		clearTimeout,
		console,
		crypto: webcrypto,
		fetch,
		performance,
		queueMicrotask,
		setInterval,
		setTimeout,
		structuredClone
	};
	context.globalThis = context;
	context.self = context;

	const bundle = await readFile(bundlePath, 'utf8');
	assert(!bundle.includes('node:worker_threads'), `${bundlePath} contains a node:worker_threads edge runtime path`);
	assert(!bundle.includes('"worker_threads"'), `${bundlePath} contains a worker_threads edge runtime path`);
	vm.runInNewContext(bundle, context, {
		filename: bundlePath,
		timeout: 10_000
	});
	// The result object belongs to the vm realm, and a strict deep comparison rejects its foreign prototype.
	assert.deepEqual(
		{ ...(context.__edgeCheck as Record<string, unknown>) },
		{
			aliases: true,
			entrypoints: true
		}
	);
};

/**
 * The audits below allow a non-zero exit so a finding reports as the advisory
 * that caused it rather than as a raw spawn dump. That makes validating the
 * body mandatory: `npm audit` fails the same way when it cannot reach the
 * registry, and that error payload would otherwise read as zero findings.
 */
const parseNpmAudit = (result: ProcessResult, label: string) => {
	const report = parseJsonOutput<AuditReport>(result.stdout);
	const failure = npmAuditFailureReason(report);
	assert(!failure, `${label} ${failure}:\n${result.stderr}${result.stdout}`);
	return report;
};

const assertAuditClean = (report: AuditReport, label: string) => {
	assert.equal(report.metadata?.vulnerabilities?.total, 0, `${label} audit was not clean: ${describeAuditFindings(report).join('; ')}`);
};

const assertWithinWaiver = (reported: readonly string[], accepted: readonly string[], label: string) => {
	const unwaived = advisoriesOutsideWaiver(reported, accepted);
	assert.deepEqual(
		unwaived,
		[],
		`${label} reported advisories outside the accepted waiver: ${unwaived.join(', ')}. Assess them and update packages/sei-global-wallet/README.md before releasing.`
	);

	const fixed = advisoriesFixedUpstream(reported, accepted);
	if (fixed.length > 0) {
		reportWaiverProgress(
			`${label} no longer reports ${fixed.join(', ')}. Narrow the waiver in packages/sei-global-wallet/README.md and the accepted advisory list in this script.`
		);
	}
};

const assertAcceptedNpmAudit = (report: AuditReport, label: string) => {
	if (report.metadata?.vulnerabilities?.total === 0) {
		reportWaiverProgress(
			`${label} now audits clean: every accepted advisory was fixed upstream. Delete the waiver from packages/sei-global-wallet/README.md and acceptedNpmAdvisories in this script.`
		);
		return;
	}

	const { ids, withoutId } = npmReportedAdvisories(report);
	assert.deepEqual(withoutId, [], `${label} findings without a GHSA url: ${JSON.stringify(withoutId)}`);

	assertWithinWaiver(ids, acceptedNpmAdvisories, label);
	console.log(`${label} advisories, all within the waiver: ${ids.join(', ')}`);
};

const assertAcceptedBunAudit = (result: ProcessResult) => {
	if (result.exitCode === 0) {
		reportWaiverProgress(
			'the Bun AA consumer now audits clean: every accepted advisory was fixed upstream. Delete the waiver from packages/sei-global-wallet/README.md and acceptedBunAdvisories in this script.'
		);
		return;
	}

	const report = parseJsonOutput<Record<string, Array<{ severity?: string; url?: string }>>>(result.stdout);
	const auditFindings = Object.values(report).flat();
	const missingGhsa = auditFindings.filter((finding) => ghsaIdsIn(finding).length === 0);
	assert.deepEqual(missingGhsa, [], `Bun AA consumer findings without a GHSA id: ${JSON.stringify(missingGhsa)}`);

	assertWithinWaiver(
		auditFindings.flatMap((finding) => ghsaIdsIn(finding)),
		acceptedBunAdvisories,
		'Bun AA consumer'
	);

	// The documented root overrides must still be taking effect. Match only
	// those package names as Bun audit keys, not last path segments
	// (`@lukeed/uuid`) or advisory titles that happen to contain "uuid".
	const blockedOverridePackages = Object.keys(report).filter((name) => overriddenTransitivePins.includes(name));
	assert.deepEqual(
		blockedOverridePackages,
		[],
		`Bun AA consumer still reports ${blockedOverridePackages.join(', ')}; the documented ${overriddenTransitivePins.join(', ')} overrides are not taking effect.`
	);
	console.log(
		`Bun AA consumer advisories, all within the waiver: ${Object.entries(report)
			.map(([name, findings]) => `${name} (${findings.map(({ severity }) => severity).join(', ')})`)
			.join('; ')}`
	);
};

const assertNpmDynamicGraph = (lock: PackageLock, expectedClientVersion: string, expectedAaVersion: string) => {
	const hoisted = lock.packages['node_modules/@dynamic-labs/global-wallet-client']?.version;
	// An install that succeeds without a hoisted client means npm could not place
	// the client's exact peers at the root and nested it instead, which duplicates
	// the Dynamic runtime rather than failing. Name those locations, because
	// "did not resolve" would point at a dependency that is in fact installed.
	if (!hoisted) {
		const nested = listDynamicPackageInstallations(lock.packages, '@dynamic-labs/global-wallet-client');
		assert.deepEqual(nested, [], `npm consumer nested @dynamic-labs/global-wallet-client instead of hoisting it: ${nested.join(', ')}`);
	}

	const resolved = assertSatisfiesDynamicRange(hoisted, 'npm consumer');
	assert.equal(resolved, expectedClientVersion, `npm consumer resolved client ${resolved}, expected the preflight contract ${expectedClientVersion}`);
	assert.equal(lock.packages['node_modules/@dynamic-labs/ethereum-aa']?.version, expectedAaVersion);

	const conflicts = findDynamicLineConflicts(lock.packages, resolved);
	assert.deepEqual(conflicts, [], `npm consumer kept a stale Dynamic ${resolved} subtree: ${formatDynamicLineConflicts(conflicts)}`);

	return resolved;
};

const assertBunDynamicGraph = (lockText: string, expectedClientVersion: string, expectedAaVersion: string) => {
	// Bun records every resolution as a "<name>@<version>" specifier rather than
	// as install locations, so group the specifiers instead of lock paths.
	const versions = new Map<string, Set<string>>();
	for (const [, name, version] of lockText.matchAll(/"(@dynamic-labs\/[^"@/]+)@([^"]+)"/g)) {
		versions.set(name, (versions.get(name) ?? new Set()).add(version));
	}

	const walletClient = [...(versions.get('@dynamic-labs/global-wallet-client') ?? [])];
	assert.equal(walletClient.length, 1, `Bun consumer resolved multiple Dynamic clients: ${walletClient.join(', ')}`);
	const resolved = assertSatisfiesDynamicRange(walletClient[0], 'Bun consumer');
	assert.equal(resolved, expectedClientVersion, `Bun consumer resolved client ${resolved}, expected the preflight contract ${expectedClientVersion}`);
	assert(
		[...(versions.get('@dynamic-labs/ethereum-aa') ?? [])].includes(expectedAaVersion),
		`Bun consumer did not resolve @dynamic-labs/ethereum-aa@${expectedAaVersion}`
	);

	// Same major-line invariant as the npm graph: versions outside the client's
	// major belong to unrelated dependents, such as zksync-sso's Dynamic 5.x.
	const line = `${resolved.split('.')[0]}.`;
	const conflicts = [...versions]
		.map(([name, resolved]) => [name, [...resolved].filter((version) => version.startsWith(line)).sort()] as const)
		.filter(([, inLine]) => inLine.length > 1)
		.map(([name, inLine]) => `${name}@{${inLine.join(', ')}}`)
		.sort();
	assert.deepEqual(conflicts, [], `Bun consumer kept a stale Dynamic ${resolved} subtree: ${conflicts.join(', ')}`);
};

const assertBrowserMetafile = async (metafilePath: string, lock: PackageLock) => {
	const metafile = JSON.parse(await readFile(metafilePath, 'utf8')) as {
		inputs: Record<string, unknown>;
		outputs: Record<string, { imports?: Array<{ path: string }> }>;
	};
	const inputs = Object.keys(metafile.inputs);
	assert(inputs.some((path) => path.includes('node_modules/@dynamic-labs/global-wallet-client/')));
	const clientVersion = assertSatisfiesDynamicRange(lock.packages['node_modules/@dynamic-labs/global-wallet-client']?.version, 'Browser bundle lockfile');
	const lineVersions = collectDynamicLineVersions(lock.packages, clientVersion);
	const resolvedDynamicInputs = new Map<string, string>();
	for (const path of inputs) {
		const normalizedPath = path.replaceAll('\\', '/');
		const marker = 'node_modules/@dynamic-labs/';
		const packageMarker = normalizedPath.lastIndexOf(marker);
		if (packageMarker === -1) continue;

		const packageStart = packageMarker + 'node_modules/'.length;
		const packageName = normalizedPath.slice(packageStart).split('/').slice(0, 2).join('/');
		const lockStart = normalizedPath.indexOf('node_modules/');
		const lockLocation = normalizedPath.slice(lockStart, packageStart + packageName.length);
		const version = lock.packages[lockLocation]?.version;
		assert(version, `Metafile input did not resolve to its nearest npm lock installation: ${path} -> ${lockLocation}`);
		const inLine = [...(lineVersions.get(packageName) ?? [])];
		// The lock is already asserted conflict-free within the client's major
		// line, so a bundled input from that line must be its single version.
		if (inLine.length > 0) {
			assert.deepEqual(inLine, [version], `Bundle pulled a stale Dynamic runtime: ${path} -> ${lockLocation}@${version}, expected ${inLine.join(', ')}`);
		}
		resolvedDynamicInputs.set(packageName, version);
	}
	assert.equal(
		resolvedDynamicInputs.get('@dynamic-labs/global-wallet-client'),
		clientVersion,
		'Browser bundle did not load the Dynamic client the lockfile resolved'
	);
	const runtimeImports = Object.values(metafile.outputs).flatMap((output) => output.imports ?? []);
	assert(!runtimeImports.some(({ path }) => path === 'node:worker_threads' || path === 'worker_threads'));
};

const temporaryRoot = await mkdtemp(join(tmpdir(), 'sei-global-wallet-release-'));
try {
	const dynamicContract = await resolveDynamicContract();
	console.log(
		`Dynamic ${dynamicRange} resolves to global-wallet-client@${dynamicContract.client}, whose peer contract pins @dynamic-labs/ethereum-aa@${dynamicContract.ethereumAa}.`
	);
	const testedPeerVersions = makeTestedPeerVersions(dynamicContract.ethereumAa);
	assertTestedPeersFitPublishedRanges(testedPeerVersions);
	await assertDocumentedOverridesMatch();

	await run(['bun', 'run', '--cwd', packageDir, 'build'], root);
	const pack = await run(['npm', 'pack', '--json', '--pack-destination', temporaryRoot], packageDir);
	const [packResult] = parseJsonOutput<PackResult[]>(pack.stdout);
	assert(packResult, 'npm pack returned no package');
	const packedPaths = packResult.files.map(({ path }) => path);
	for (const entrypoint of ['index', 'eip6963', 'ethereum', 'solana', 'zerodev']) {
		assert(packedPaths.includes(`dist/${entrypoint}.js`), `Missing dist/${entrypoint}.js`);
		assert(packedPaths.includes(`dist/${entrypoint}.d.ts`), `Missing dist/${entrypoint}.d.ts`);
	}
	assert(packedPaths.every((path) => path.startsWith('dist/') || ['LICENSE', 'README.md', 'package.json'].includes(path)));
	assert(!packedPaths.some((path) => path.includes('__tests__') || path.startsWith('src/')));
	const tarball = join(temporaryRoot, packResult.filename);

	if (!fastCheck) {
		const unwaivedDir = join(temporaryRoot, 'npm-unwaived');
		await mkdir(unwaivedDir);
		await writeJson(join(unwaivedDir, 'package.json'), walletOnlyManifest(tarball));
		await run(['npm', 'install', '--no-audit', '--no-fund'], unwaivedDir);
		const unwaivedLock = JSON.parse(await readFile(join(unwaivedDir, 'package-lock.json'), 'utf8')) as {
			packages: Record<string, { version?: string }>;
		};
		const lockedVersions = (name: string) =>
			Object.entries(unwaivedLock.packages)
				.filter(([location]) => location === `node_modules/${name}` || location.endsWith(`/node_modules/${name}`))
				.map(([, metadata]) => metadata.version);
		const unwaivedAudit = parseNpmAudit(await run(['npm', 'audit', '--json'], unwaivedDir, true), 'Unwaived npm consumer');
		// Reported, not asserted: an unwaived consumer going clean means Dynamic
		// corrected its transitive pins, which must not read as a CI failure.
		// Derived from the override block so a newly waived package cannot be
		// left out of this reporting and make a partial fix read as a full one.
		const stillVulnerable = overriddenTransitivePins.filter((name) => unwaivedAudit.vulnerabilities?.[name]);
		if (stillVulnerable.length === 0) {
			reportWaiverProgress(
				`an npm consumer without overrides now audits clean: Dynamic corrected its transitive ${overriddenTransitivePins.join(', ')} pins. Remove the override guidance from packages/sei-global-wallet/README.md and the changeset.`
			);
		} else {
			console.log(`Overrides still required for ${stillVulnerable.map((name) => `${name}@${[...new Set(lockedVersions(name))].join('/')}`).join(', ')}`);
		}

		const waivedDir = join(temporaryRoot, 'npm-waived');
		await mkdir(waivedDir);
		await writeJson(join(waivedDir, 'package.json'), walletOnlyManifest(tarball, npmRuntimeOverrides));
		await run(['npm', 'install', '--no-audit', '--no-fund'], waivedDir);
		const waivedLock = JSON.parse(await readFile(join(waivedDir, 'package-lock.json'), 'utf8')) as PackageLock;
		// Reported, not asserted: a Viem that moves to a newer `ws` is not a
		// vulnerability yet, but the exact override would keep applications on the
		// older one until an advisory reaches it, as `8.21.0` did.
		const wsOverrideDrift = scopedOverrideDrift(waivedLock.packages, 'viem', 'ws', npmRuntimeOverrides.viem.ws);
		if (wsOverrideDrift) {
			reportWaiverProgress(
				`the wallet-only npm consumer's ${wsOverrideDrift}. Move the viem ws override in packages/sei-global-wallet/README.md and npmRuntimeOverrides in this script to match.`
			);
		}
		await run(
			[
				'node',
				'--input-type=module',
				'--eval',
				"await Promise.all([import('@sei-js/sei-global-wallet'), import('@sei-js/sei-global-wallet/eip6963'), import('@sei-js/sei-global-wallet/ethereum')]);"
			],
			waivedDir
		);
		assertAuditClean(parseNpmAudit(await run(['npm', 'audit', '--json'], waivedDir, true), 'Waived npm consumer'), 'Waived npm consumer');
		await assertDeclarationsResolveWithoutOptionalPeers(waivedDir);

		const overrideProofDir = join(temporaryRoot, 'npm-ws-override');
		await mkdir(overrideProofDir);
		await writeJson(join(overrideProofDir, 'package.json'), {
			name: 'sei-global-wallet-ws-override-consumer',
			private: true,
			type: 'module',
			dependencies: { viem: overrideProofViem },
			overrides: npmRuntimeOverrides
		});
		await run(['npm', 'install', '--no-audit', '--no-fund'], overrideProofDir);
		const overrideProofLock = JSON.parse(await readFile(join(overrideProofDir, 'package-lock.json'), 'utf8')) as PackageLock;
		const wsOverrideFailure = scopedOverrideProofFailure(overrideProofLock.packages, 'viem', 'ws', npmRuntimeOverrides.viem.ws);
		assert(!wsOverrideFailure, `The documented viem ws override does not take effect: ${wsOverrideFailure}`);
	}

	const npmConsumerDir = join(temporaryRoot, 'npm-full');
	await mkdir(npmConsumerDir);
	await writeJson(join(npmConsumerDir, 'package.json'), fullConsumerManifest(tarball, 'npm', dynamicContract.client, testedPeerVersions));
	await setupConsumerFiles(npmConsumerDir);
	await run(['npm', 'install', '--no-audit', '--no-fund'], npmConsumerDir);
	const npmLock = JSON.parse(await readFile(join(npmConsumerDir, 'package-lock.json'), 'utf8')) as PackageLock;
	assertNpmDynamicGraph(npmLock, dynamicContract.client, dynamicContract.ethereumAa);
	assert.equal(npmLock.packages['node_modules/ethjs-unit/node_modules/bn.js']?.version, '4.12.5');
	assert.equal(npmLock.packages['node_modules/number-to-bn/node_modules/bn.js']?.version, '4.12.5');
	assertMajor(npmLock.packages['node_modules/bn.js']?.version, '5', 'hoisted bn.js');
	assert.equal(npmLock.packages['node_modules/ws']?.version, '8.23.1');
	assert.equal(npmLock.packages['node_modules/viem']?.dependencies?.ws, '8.23.1');
	assert.equal(npmLock.packages['node_modules/jayson']?.dependencies?.ws, '^7.5.10');
	assertMajor(npmLock.packages['node_modules/jayson/node_modules/ws']?.version, '7', 'jayson nested ws');
	await run(['node', 'check-ssr.mjs'], npmConsumerDir);
	await run(['node', 'check-edge-native.mjs'], npmConsumerDir);
	await run(['node', 'check-local-aa.mjs'], npmConsumerDir);
	await run(['npx', '--no-install', 'tsc', '--project', 'tsconfig.json'], npmConsumerDir);
	await run(
		[
			'npx',
			'--no-install',
			'esbuild',
			'browser-esbuild-entry.mjs',
			'--bundle',
			'--format=iife',
			'--platform=browser',
			'--outfile=browser-esbuild.js',
			'--metafile=browser-meta.json'
		],
		npmConsumerDir
	);
	await assertBrowserMetafile(join(npmConsumerDir, 'browser-meta.json'), npmLock);
	await runBrowserBundle(join(npmConsumerDir, 'browser-esbuild.js'), true);
	await run(
		[
			'npx',
			'--no-install',
			'esbuild',
			'edge-entry.mjs',
			'--bundle',
			'--format=iife',
			'--platform=browser',
			'--outfile=edge-esbuild.js',
			'--metafile=edge-meta.json'
		],
		npmConsumerDir
	);
	await assertBrowserMetafile(join(npmConsumerDir, 'edge-meta.json'), npmLock);
	await runEdgeBundle(join(npmConsumerDir, 'edge-esbuild.js'));
	const viteBuild = await run(['npx', '--no-install', 'vite', 'build'], npmConsumerDir);
	// Vite routes externalization warnings through its own logger, which writes
	// to stdout in most versions, so scan both streams.
	const viteOutput = `${viteBuild.stdout}\n${viteBuild.stderr}`;
	const workerThreadsExternalizations = viteOutput
		.split('\n')
		.filter((line) => /(?:node:)?worker_threads.*externaliz|externaliz.*(?:node:)?worker_threads/i.test(line));
	const unexpectedExternalizations = workerThreadsExternalizations.filter(
		(line) => !toleratedWorkerThreadsImporter.test(line.match(/imported by "([^"]+)"/)?.[1]?.replaceAll('\\', '/') ?? '')
	);
	assert.deepEqual(unexpectedExternalizations, [], `Vite externalized worker_threads:\n${viteOutput}`);
	if (workerThreadsExternalizations.length === 0) {
		reportWaiverProgress(
			"Vite no longer externalizes node:worker_threads for Ox's Tempo miner. Remove toleratedWorkerThreadsImporter from this script and the Vite note from packages/sei-global-wallet/README.md."
		);
	}
	const viteFiles = (await readdir(join(npmConsumerDir, 'vite-dist'))).filter((path) => path.endsWith('.js'));
	assert.equal(viteFiles.length, 1, `Expected one Vite bundle, found: ${viteFiles.join(', ')}`);
	await runBrowserBundle(join(npmConsumerDir, 'vite-dist', viteFiles[0]), true);
	assertAcceptedNpmAudit(parseNpmAudit(await run(['npm', 'audit', '--json'], npmConsumerDir, true), 'Full npm consumer'), 'Full npm consumer');

	if (!fastCheck) {
		const bunConsumerDir = join(temporaryRoot, 'bun-full');
		await mkdir(bunConsumerDir);
		await writeJson(join(bunConsumerDir, 'package.json'), fullConsumerManifest(tarball, 'bun', dynamicContract.client, testedPeerVersions));
		await setupConsumerFiles(bunConsumerDir);
		await run(['bun', 'install'], bunConsumerDir);
		const bunLock = await readFile(join(bunConsumerDir, 'bun.lock'), 'utf8');
		assertBunDynamicGraph(bunLock, dynamicContract.client, dynamicContract.ethereumAa);
		assert.match(bunLock, /"bn\.js": \["bn\.js@5\./);
		assert.match(bunLock, /"ethjs-unit\/bn\.js": \["bn\.js@4\./);
		assert.match(bunLock, /"number-to-bn\/bn\.js": \["bn\.js@4\./);
		assert.match(bunLock, /"jayson\/ws": \["ws@7\./);
		assert.match(bunLock, /"ws": \["ws@8\./);
		await run(['bun', 'check-ssr.mjs'], bunConsumerDir);
		await run(['bun', 'check-local-aa.mjs'], bunConsumerDir);
		assertAcceptedBunAudit(await run(['bun', 'audit', '--json'], bunConsumerDir, true));
	}

	console.log(
		fastCheck
			? 'Sei Global Wallet fast npm consumer checks passed.'
			: 'Sei Global Wallet consumer checks passed: the wallet-only npm consumer audited clean, the scoped ws override moved an older Viem onto the patched ws, npm scoped patched bn.js while preserving Solana bn5/Jayson ws7, and both full consumers stayed within the accepted advisory waiver.'
	);
} finally {
	await rm(temporaryRoot, { force: true, recursive: true });
}
