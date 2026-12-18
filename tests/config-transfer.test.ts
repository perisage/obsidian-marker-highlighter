import { describe, expect, it } from 'vitest';
import {
	CONFIG_FORMAT,
	CONFIG_VERSION,
	parseConfigExport,
	planConfigImport,
	previewHasChanges,
	serializeConfig,
	type ConfigImportPreview,
	type ImportedConfig,
} from '../src/core/config-transfer';
import { deriveMarkerName } from '../src/core/keyword';
import { defaultItems } from '../src/core/presets';
import { normalizeItem } from '../src/core/style';
import type { MarkerItem } from '../src/core/types';

function custom(
	overrides: Partial<MarkerItem> & { name?: string }
): MarkerItem {
	const item: MarkerItem = {
		...normalizeItem({}),
		preset: false,
		...overrides,
	};
	if (overrides.name === undefined) item.name = deriveMarkerName(item.keywords);
	return item;
}

function preset(
	overrides: Partial<MarkerItem> & { name?: string }
): MarkerItem {
	return { ...custom(overrides), preset: true };
}

function emptyPreview(
	overrides: Partial<ConfigImportPreview> = {}
): ConfigImportPreview {
	return {
		added: [],
		overwritten: [],
		removed: [],
		renamedMarkers: [],
		droppedKeywords: [],
		skippedMarkers: [],
		orderChanged: false,
		...overrides,
	};
}

describe('configuration export', () => {
	it('writes versioned JSON with custom markers and presets separated', () => {
		const mine = custom({
			name: 'Mine',
			keywords: ['MINE:'],
			color: '#ff0000',
		});
		const now = new Date('2026-12-18T00:00:00.000Z');
		const exported = JSON.parse(
			serializeConfig([...defaultItems(), mine], now)
		) as Record<string, unknown>;

		expect(exported.format).toBe(CONFIG_FORMAT);
		expect(exported.version).toBe(CONFIG_VERSION);
		expect(exported.exportedAt).toBe(now.toISOString());

		const customMarkers = exported.customMarkers as MarkerItem[];
		const presets = exported.presets as MarkerItem[];
		expect(customMarkers).toHaveLength(1);
		expect(customMarkers[0]).toMatchObject({
			name: 'Mine',
			keywords: ['MINE:'],
			color: '#ff0000',
			preset: false,
		});
		expect(presets).toHaveLength(11);
		expect(presets.every((item) => item.preset === true)).toBe(true);
		expect(presets[0]?.name).toBe('TASK');
	});

	it('round-trips an exported configuration through the parser', () => {
		const mine = custom({
			name: 'Mine',
			keywords: ['MINE:', 'OTHER:'],
			enabled: false,
			matchRegions: ['codeBlock'],
			ignoredKeywordWarnings: ['mine:'],
		});
		const source = [...defaultItems(), mine];
		const result = parseConfigExport(serializeConfig(source));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.data.customMarkers).toEqual([normalizeItem(mine)]);
		expect(result.data.presets).toEqual(defaultItems());

		const plan = planConfigImport(source, result.data);
		expect(plan.preview).toEqual(emptyPreview());
		expect(plan.items).toEqual(source);
	});
});

describe('configuration import parsing', () => {
	const base = {
		format: CONFIG_FORMAT,
		version: CONFIG_VERSION,
		customMarkers: [],
		presets: [],
	};

	it('rejects malformed and unsupported files with specific reasons', () => {
		expect(parseConfigExport('{')).toEqual({ ok: false, reason: 'json' });
		expect(parseConfigExport('[]')).toEqual({ ok: false, reason: 'format' });
		expect(
			parseConfigExport(JSON.stringify({ ...base, format: 'other' }))
		).toEqual({ ok: false, reason: 'format' });
		expect(
			parseConfigExport(
				JSON.stringify({ format: CONFIG_FORMAT, customMarkers: [], presets: [] })
			)
		).toEqual({ ok: false, reason: 'format' });
		expect(
			parseConfigExport(JSON.stringify({ ...base, version: 2 }))
		).toEqual({ ok: false, reason: 'version', version: '2' });
		expect(
			parseConfigExport(JSON.stringify({ ...base, presets: undefined }))
		).toEqual({ ok: false, reason: 'format' });
		expect(
			parseConfigExport(
				JSON.stringify({ ...base, customMarkers: [null] })
			)
		).toEqual({ ok: false, reason: 'entries' });
		expect(
			parseConfigExport(
				JSON.stringify({
					...base,
					customMarkers: [{ name: 'X', keywords: [] }],
				})
			)
		).toEqual({ ok: false, reason: 'entries' });
		expect(
			parseConfigExport(
				JSON.stringify({
					...base,
					customMarkers: [{ name: 'X', keywords: ['X:', 1] }],
				})
			)
		).toEqual({ ok: false, reason: 'entries' });
		expect(
			parseConfigExport(
				JSON.stringify({
					...base,
					customMarkers: [{ name: 5, keywords: ['X:'] }],
				})
			)
		).toEqual({ ok: false, reason: 'entries' });
	});

	it('fills defaults for omitted optional fields in hand-authored files', () => {
		const result = parseConfigExport(
			JSON.stringify({
				format: CONFIG_FORMAT,
				version: CONFIG_VERSION,
				customMarkers: [{ name: 'Notes', keywords: ['NOTE2:'] }],
				presets: [],
			})
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.data.presets).toEqual([]);
		expect(result.data.customMarkers[0]).toMatchObject({
			name: 'Notes',
			keywords: ['NOTE2:'],
			color: '#b1ffff',
			borderColor: '#000000',
			borderWidth: 0,
			style: 'realistic',
			scope: 'keyword',
			matchMode: 'word',
			indicator: 'none',
			matchRegions: [],
			enabled: true,
			preset: false,
			ignoredKeywordWarnings: [],
		});
	});
});

describe('configuration import planning', () => {
	it('previews added, overwritten and removed markers and applies the plan', () => {
		const currentPresets = defaultItems().filter(
			(item) => item.name !== 'HACK'
		);
		const task = currentPresets.find((item) => item.name === 'TASK');
		if (!task) throw new Error('missing TASK');
		task.color = '#101010';
		const current = [
			...currentPresets,
			custom({ name: 'Mine', keywords: ['MINE:'] }),
			custom({ name: 'Old', keywords: ['OLD:'] }),
		];
		const imported: ImportedConfig = {
			presets: defaultItems(),
			customMarkers: [
				custom({ name: 'Mine', keywords: ['MINE:', 'MORE:'] }),
				custom({ name: 'Fresh', keywords: ['FRESH:'] }),
			],
		};

		const plan = planConfigImport(current, imported);
		expect(plan.preview).toEqual({
			added: ['HACK', 'Fresh'],
			overwritten: ['TASK', 'Mine'],
			removed: ['Old'],
			renamedMarkers: [],
			droppedKeywords: [],
			skippedMarkers: [],
			orderChanged: false,
		});
		expect(previewHasChanges(plan.preview)).toBe(true);
		expect(plan.items.map((item) => item.name)).toEqual([
			...defaultItems().map((item) => item.name),
			'Mine',
			'Fresh',
		]);
		expect(plan.items.find((item) => item.name === 'TASK')?.color).toBe(
			'#b1ffff'
		);
		expect(plan.items.find((item) => item.name === 'Mine')?.keywords).toEqual(
			['MINE:', 'MORE:']
		);
		expect(plan.items.some((item) => item.name === 'Old')).toBe(false);
	});

	it('flags custom order changes when the marker set is unchanged', () => {
		const a = custom({ name: 'A', keywords: ['A:'] });
		const b = custom({ name: 'B', keywords: ['B:'] });
		const current = [...defaultItems(), a, b];
		const plan = planConfigImport(current, {
			presets: defaultItems(),
			customMarkers: [
				custom({ name: 'B', keywords: ['B:'] }),
				custom({ name: 'A', keywords: ['A:'] }),
			],
		});

		expect(plan.preview).toEqual(emptyPreview({ orderChanged: true }));
		expect(previewHasChanges(plan.preview)).toBe(true);
		expect(plan.items.map((item) => item.name).slice(-2)).toEqual(['B', 'A']);
	});

	it('resolves duplicate imported marker names with suffixes', () => {
		const plan = planConfigImport([], {
			presets: [preset({ name: 'Mine', keywords: ['P:'] })],
			customMarkers: [
				custom({ name: 'Mine', keywords: ['C1:'] }),
				custom({ name: 'mine', keywords: ['C2:'] }),
			],
		});

		expect(plan.items.map((item) => item.name)).toEqual([
			'Mine',
			'Mine (2)',
			'mine (3)',
		]);
		expect(plan.preview.renamedMarkers).toEqual([
			{ from: 'Mine', to: 'Mine (2)' },
			{ from: 'mine', to: 'mine (3)' },
		]);
		expect(plan.preview.added).toEqual(['Mine', 'Mine (2)', 'mine (3)']);
		expect(plan.preview.skippedMarkers).toEqual([]);
	});

	it('resolves keyword conflicts with custom markers taking priority', () => {
		const plan = planConfigImport([], {
			customMarkers: [
				custom({
					name: 'Mine',
					keywords: ['HACK:', 'MINE:'],
					ignoredKeywordWarnings: ['hack:', 'mine:', 'gone:'],
				}),
				custom({ name: 'All', keywords: ['BUG:'] }),
			],
			presets: [
				preset({ name: 'HACK', keywords: ['HACK:', 'XXX:'] }),
				preset({ name: 'BUG', keywords: ['BUG:'] }),
				preset({ name: 'SHARE', keywords: ['SHARED:'] }),
				preset({ name: 'Also', keywords: ['SHARED:', 'OWN:'] }),
			],
		});

		expect(plan.items.map((item) => item.name)).toEqual([
			'HACK',
			'SHARE',
			'Also',
			'Mine',
			'All',
		]);
		const byName = new Map(plan.items.map((item) => [item.name, item]));
		expect(byName.get('HACK')?.keywords).toEqual(['XXX:']);
		expect(byName.get('BUG')).toBeUndefined();
		expect(byName.get('SHARE')?.keywords).toEqual(['SHARED:']);
		expect(byName.get('Also')?.keywords).toEqual(['OWN:']);
		expect(byName.get('Mine')?.keywords).toEqual(['HACK:', 'MINE:']);
		expect(byName.get('Mine')?.ignoredKeywordWarnings).toEqual([
			'hack:',
			'mine:',
		]);
		expect(plan.preview.droppedKeywords).toEqual([
			{ marker: 'HACK', keyword: 'HACK:' },
			{ marker: 'BUG', keyword: 'BUG:' },
			{ marker: 'Also', keyword: 'SHARED:' },
		]);
		expect(plan.preview.skippedMarkers).toEqual(['BUG']);
	});

	it('leaves input markers untouched while planning', () => {
		const current = defaultItems();
		const snapshot = JSON.stringify(current);
		const imported: ImportedConfig = {
			presets: [
				preset({ name: 'TASK', keywords: ['TODO:', 'SHARED:'] }),
				preset({ name: 'OTHER', keywords: ['SHARED:'] }),
			],
			customMarkers: [],
		};
		const importedSnapshot = JSON.stringify(imported);
		planConfigImport(current, imported);
		expect(JSON.stringify(current)).toBe(snapshot);
		expect(JSON.stringify(imported)).toBe(importedSnapshot);
	});
});
