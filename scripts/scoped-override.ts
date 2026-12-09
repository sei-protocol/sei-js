type LockPackages = Record<string, { dependencies?: Record<string, string>; version?: string }>;

/** The copy of `child` that `parent` loads: its own nested copy first, then the hoisted one. */
const loadedChildVersion = (packages: LockPackages, parent: string, child: string) =>
	(packages[`node_modules/${parent}/node_modules/${child}`] ?? packages[`node_modules/${child}`])?.version;

/**
 * Why an npm install does not show a scoped `parent` → `child` override taking
 * effect, or `undefined` when it does. The lock keeps the `child` range the
 * parent declares even when an override replaces it, which is what makes the
 * two comparable. A parent that already declares the overriding version loads
 * the same copy with or without the override, so it proves nothing and fails
 * too.
 */
export const scopedOverrideProofFailure = (packages: LockPackages, parent: string, child: string, override: string) => {
	const installed = packages[`node_modules/${parent}`];
	if (!installed) return `${parent} was not installed`;

	const declared = installed.dependencies?.[child];
	if (declared === override) return `${parent}@${installed.version} already declares ${child}@${override}, so the override has nothing to replace`;

	const loaded = loadedChildVersion(packages, parent, child);
	if (loaded !== override) return `${parent}@${installed.version} declares ${child}@${declared} and loads ${child}@${loaded}, not the override's ${override}`;

	return undefined;
};

/**
 * Describes how the `child` that an installed `parent` declares differs from an
 * exact scoped override, or returns `undefined` when they match. The override
 * replaces whatever the parent declares, so once the parent moves to a newer
 * `child` the override holds it back without failing any check.
 */
export const scopedOverrideDrift = (packages: LockPackages, parent: string, child: string, override: string) => {
	const installed = packages[`node_modules/${parent}`];
	const declared = installed?.dependencies?.[child];
	if (!installed || declared === override) return undefined;

	return declared
		? `${parent}@${installed.version} declares ${child}@${declared}, which the override replaces with ${child}@${override}`
		: `${parent}@${installed.version} no longer depends on ${child}, so the ${child}@${override} override has nothing to replace`;
};
