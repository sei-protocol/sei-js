type LockPackages = Record<string, { dependencies?: Record<string, string>; version?: string }>;

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** The copy of `child` that `parent` loads: its own nested copy first, then the hoisted one. */
const loadedChildVersion = (packages: LockPackages, parent: string, child: string) =>
	(packages[`node_modules/${parent}/node_modules/${child}`] ?? packages[`node_modules/${child}`])?.version;

/**
 * Why an npm install does not show a scoped `parent` → `child` override taking
 * effect, or `undefined` when it does. The lock keeps the `child` range the
 * parent declares even when an override replaces it, which is what makes the
 * two comparable. A parent whose declared range already admits the overriding
 * version can load it with or without the override, so it proves nothing and
 * fails too.
 */
export const scopedOverrideProofFailure = (packages: LockPackages, parent: string, child: string, override: string) => {
	const installed = packages[`node_modules/${parent}`];
	if (!installed) return `${parent} was not installed`;

	const declared = installed.dependencies?.[child];
	if (!declared) return `${parent}@${installed.version} does not depend on ${child}, so the override has nothing to replace`;
	if (Bun.semver.satisfies(override, declared)) {
		return `${parent}@${installed.version} declares ${child}@${declared}, which ${override} already satisfies, so the install would load it without the override`;
	}

	const loaded = loadedChildVersion(packages, parent, child);
	if (loaded !== override) return `${parent}@${installed.version} declares ${child}@${declared} and loads ${child}@${loaded}, not the override's ${override}`;

	return undefined;
};

/**
 * Describes how an exact scoped override holds back the `child` that an
 * installed `parent` declares, or returns `undefined` when it does not. The
 * override replaces whatever the parent declares, so once the parent moves to
 * a newer `child` the override keeps the older one without failing any check.
 * An exact pin older than the override is what the override exists to lift,
 * so it is not reported.
 */
export const scopedOverrideDrift = (packages: LockPackages, parent: string, child: string, override: string) => {
	const installed = packages[`node_modules/${parent}`];
	if (!installed) return undefined;

	const declared = installed.dependencies?.[child];
	if (!declared) return `${parent}@${installed.version} no longer depends on ${child}, so the ${child}@${override} override has nothing to replace`;
	if (Bun.semver.satisfies(override, declared)) return undefined;
	if (EXACT_VERSION.test(declared) && Bun.semver.order(declared, override) < 0) return undefined;

	return `${parent}@${installed.version} declares ${child}@${declared}, which the override replaces with ${child}@${override}`;
};
