/**
 * Smoke-check that documented @sei-js/precompiles subpath exports resolve
 * from the built output. Run after `bun run build`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'packages/precompiles');
const pkg = await Bun.file(join(pkgDir, 'package.json')).json();

const required = ['.', './ethers', './viem', './precompiles'] as const;
const missing: string[] = [];

for (const subpath of required) {
	const entry = pkg.exports?.[subpath];
	if (!entry) {
		missing.push(`${subpath} (missing from exports map)`);
		continue;
	}

	for (const cond of ['types', 'import', 'default'] as const) {
		const rel = entry[cond];
		if (typeof rel !== 'string') {
			missing.push(`${subpath} [${cond}]`);
			continue;
		}
		const abs = join(pkgDir, rel);
		if (!existsSync(abs)) {
			missing.push(`${subpath} [${cond}] -> ${rel}`);
		}
	}
}

const rootModule = await import(join(pkgDir, 'dist/index.js'));
const ethersModule = await import(join(pkgDir, 'dist/ethers/index.js'));
const viemModule = await import(join(pkgDir, 'dist/viem/index.js'));
const precompilesModule = await import(join(pkgDir, 'dist/precompiles/index.js'));

if (typeof ethersModule.getBankPrecompileEthersV6Contract !== 'function') {
	missing.push('getBankPrecompileEthersV6Contract is not a function');
}
if (typeof ethersModule.getP256PrecompileEthersV6Contract !== 'function') {
	missing.push('getP256PrecompileEthersV6Contract is not a function');
}
for (const [name, chainId] of [
	['sei', 1329],
	['seiTestnet', 1328],
	['seiLocal', 713714]
] as const) {
	if (viemModule[name]?.id !== chainId) {
		missing.push(`${name} chain export missing or invalid`);
	}
	if (rootModule[name] !== viemModule[name]) {
		missing.push(`root and viem subpaths do not share ${name} chain identity`);
	}
}
for (const name of ['getLogsInRange', 'streamLogsInRange', 'blockRanges'] as const) {
	if (typeof viemModule[name] !== 'function') {
		missing.push(`${name} is not a function`);
	}
	if (rootModule[name] !== viemModule[name]) {
		missing.push(`root and viem subpaths do not share ${name} identity`);
	}
}
if (viemModule.MAX_GET_LOGS_BLOCK_RANGE !== 2000n || rootModule.MAX_GET_LOGS_BLOCK_RANGE !== viemModule.MAX_GET_LOGS_BLOCK_RANGE) {
	missing.push('MAX_GET_LOGS_BLOCK_RANGE missing or invalid');
}
if (typeof rootModule.toAssociateArgs !== 'function') {
	missing.push('toAssociateArgs is not a function');
}
if (rootModule.toAssociateArgs !== viemModule.toAssociateArgs || rootModule.toAssociateArgs !== ethersModule.toAssociateArgs) {
	missing.push('root, viem and ethers subpaths do not share toAssociateArgs identity');
}
for (const name of ['publicKeyToSeiAddress', 'recoverMessageAddresses', 'recoverTypedDataAddresses'] as const) {
	if (typeof viemModule[name] !== 'function') {
		missing.push(`${name} is not a function`);
	}
	if (rootModule[name] !== viemModule[name]) {
		missing.push(`root and viem subpaths do not share ${name} identity`);
	}
}
for (const name of ['computeSeiAddress', 'recoverAddresses'] as const) {
	if (typeof ethersModule[name] !== 'function') {
		missing.push(`${name} is not a function`);
	}
	if (rootModule[name] !== ethersModule[name]) {
		missing.push(`root and ethers subpaths do not share ${name} identity`);
	}
}

// Both peers are declared, but the ethers subpath has to load without viem installed and the
// viem subpath without ethers, so neither may reach the other library through a shared chunk.
const packagesImportedBy = (file: string, seen = new Set<string>()): Set<string> => {
	const packages = new Set<string>();
	if (seen.has(file)) return packages;
	seen.add(file);
	for (const [, specifier] of readFileSync(file, 'utf8').matchAll(/\b(?:from|import)\s*"([^"]+)"/g)) {
		if (specifier.startsWith('.')) {
			for (const name of packagesImportedBy(join(dirname(file), specifier), seen)) packages.add(name);
		} else {
			packages.add(specifier.split('/')[0]);
		}
	}
	return packages;
};
for (const [subpath, other] of [
	['ethers', 'viem'],
	['viem', 'ethers']
] as const) {
	if (packagesImportedBy(join(pkgDir, `dist/${subpath}/index.js`)).has(other)) {
		missing.push(`the ${subpath} subpath imports ${other}`);
	}
}
if (!precompilesModule.BANK_PRECOMPILE_ADDRESS) {
	missing.push('BANK_PRECOMPILE_ADDRESS missing');
}
if (!precompilesModule.P256_PRECOMPILE_ADDRESS) {
	missing.push('P256_PRECOMPILE_ADDRESS missing');
}
if (rootModule.BANK_PRECOMPILE_ABI !== precompilesModule.BANK_PRECOMPILE_ABI) {
	missing.push('root and precompiles subpaths do not share ABI identity');
}
if (rootModule.BANK_PRECOMPILE_ABI !== viemModule.BANK_PRECOMPILE_ABI) {
	missing.push('root and viem subpaths do not share ABI identity');
}
if (rootModule.P256_PRECOMPILE_ABI !== precompilesModule.P256_PRECOMPILE_ABI) {
	missing.push('root and precompiles subpaths do not share P256 ABI identity');
}
if (rootModule.P256_PRECOMPILE_ABI !== viemModule.P256_PRECOMPILE_ABI) {
	missing.push('root and viem subpaths do not share P256 ABI identity');
}
if (rootModule.getBankPrecompileEthersV6Contract !== ethersModule.getBankPrecompileEthersV6Contract) {
	missing.push('root and ethers subpaths do not share factory identity');
}
if (rootModule.getP256PrecompileEthersV6Contract !== ethersModule.getP256PrecompileEthersV6Contract) {
	missing.push('root and ethers subpaths do not share P256 factory identity');
}

if (missing.length > 0) {
	console.error('Precompile export check failed:\n', missing.map((m) => `  - ${m}`).join('\n'));
	process.exit(1);
}

console.log('Precompile subpath exports OK:', required.join(', '));
