import { describe, expect, test } from 'bun:test';
import { scopedOverrideDrift, scopedOverrideProofFailure } from './scoped-override.js';

const olderViem = { dependencies: { ws: '8.21.0' }, version: '2.57.19' };

describe('scoped override proof', () => {
	test('passes when the override replaces the version the parent declares', () => {
		expect(scopedOverrideProofFailure({ 'node_modules/viem': olderViem, 'node_modules/ws': { version: '8.23.1' } }, 'viem', 'ws', '8.23.1')).toBeUndefined();
	});

	test('fails when the parent still loads the version it declares', () => {
		expect(scopedOverrideProofFailure({ 'node_modules/viem': olderViem, 'node_modules/ws': { version: '8.21.0' } }, 'viem', 'ws', '8.23.1')).toBe(
			"viem@2.57.19 declares ws@8.21.0 and loads ws@8.21.0, not the override's 8.23.1"
		);
	});

	test('reads the copy nested under the parent before the hoisted one', () => {
		expect(
			scopedOverrideProofFailure(
				{
					'node_modules/viem': olderViem,
					'node_modules/viem/node_modules/ws': { version: '8.21.0' },
					'node_modules/ws': { version: '8.23.1' }
				},
				'viem',
				'ws',
				'8.23.1'
			)
		).toBe("viem@2.57.19 declares ws@8.21.0 and loads ws@8.21.0, not the override's 8.23.1");
	});

	test('fails when the parent already declares the override, because that proves nothing', () => {
		expect(
			scopedOverrideProofFailure(
				{ 'node_modules/viem': { dependencies: { ws: '8.23.1' }, version: '2.58.10' }, 'node_modules/ws': { version: '8.23.1' } },
				'viem',
				'ws',
				'8.23.1'
			)
		).toBe('viem@2.58.10 declares ws@8.23.1, which 8.23.1 already satisfies, so the install would load it without the override');
	});

	test('fails when the declared range already admits the override, because npm could resolve it either way', () => {
		expect(
			scopedOverrideProofFailure(
				{ 'node_modules/viem': { dependencies: { ws: '^8.21.0' }, version: '2.57.19' }, 'node_modules/ws': { version: '8.23.1' } },
				'viem',
				'ws',
				'8.23.1'
			)
		).toBe('viem@2.57.19 declares ws@^8.21.0, which 8.23.1 already satisfies, so the install would load it without the override');
	});

	test('fails when the parent does not depend on the child', () => {
		expect(scopedOverrideProofFailure({ 'node_modules/viem': { dependencies: {}, version: '3.0.0' } }, 'viem', 'ws', '8.23.1')).toBe(
			'viem@3.0.0 does not depend on ws, so the override has nothing to replace'
		);
	});

	test('fails when the parent is not installed', () => {
		expect(scopedOverrideProofFailure({ 'node_modules/ws': { version: '8.23.1' } }, 'viem', 'ws', '8.23.1')).toBe('viem was not installed');
	});
});

describe('scoped override drift', () => {
	test('stays quiet while the parent declares the override', () => {
		expect(scopedOverrideDrift({ 'node_modules/viem': { dependencies: { ws: '8.23.1' }, version: '2.58.10' } }, 'viem', 'ws', '8.23.1')).toBeUndefined();
	});

	test('stays quiet while the declared range admits the override', () => {
		expect(scopedOverrideDrift({ 'node_modules/viem': { dependencies: { ws: '^8.23.1' }, version: '2.59.0' } }, 'viem', 'ws', '8.23.1')).toBeUndefined();
	});

	test('stays quiet for an older exact pin, which is what the override lifts', () => {
		expect(scopedOverrideDrift({ 'node_modules/viem': { dependencies: { ws: '8.21.0' }, version: '2.57.19' } }, 'viem', 'ws', '8.23.1')).toBeUndefined();
	});

	test('reports a parent that moved past the override', () => {
		expect(scopedOverrideDrift({ 'node_modules/viem': { dependencies: { ws: '8.24.0' }, version: '2.59.0' } }, 'viem', 'ws', '8.23.1')).toBe(
			'viem@2.59.0 declares ws@8.24.0, which the override replaces with ws@8.23.1'
		);
	});

	test('reports a declared range the override falls outside', () => {
		expect(scopedOverrideDrift({ 'node_modules/viem': { dependencies: { ws: '^8.24.0' }, version: '2.59.0' } }, 'viem', 'ws', '8.23.1')).toBe(
			'viem@2.59.0 declares ws@^8.24.0, which the override replaces with ws@8.23.1'
		);
	});

	test('reports a parent that dropped the dependency', () => {
		expect(scopedOverrideDrift({ 'node_modules/viem': { dependencies: {}, version: '3.0.0' } }, 'viem', 'ws', '8.23.1')).toBe(
			'viem@3.0.0 no longer depends on ws, so the ws@8.23.1 override has nothing to replace'
		);
	});

	test('has nothing to compare when the parent is not installed', () => {
		expect(scopedOverrideDrift({ 'node_modules/ws': { version: '8.23.1' } }, 'viem', 'ws', '8.23.1')).toBeUndefined();
	});
});
