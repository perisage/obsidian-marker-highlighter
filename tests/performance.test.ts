import { describe, expect, it } from 'vitest';
import { collectMarkersFromText } from '../src/core/collect';
import { buildMatcher, scanMatcherMatches } from '../src/core/keyword';
import { buildNoteTreeModel, buildVaultTreeModel } from '../src/core/tree-model';
import { MarkerTreeExpansionState } from '../src/core/ui-state';
import {
	analyzeMarkdownLines,
	REGION_BLOCK_LINES,
	RegionAnalysisCache,
} from '../src/core/regions';
import { VaultScanCache, filterVaultEntries } from '../src/core/vault-index';
import type { VaultMarkerEntry } from '../src/core/vault-index';

const compiled = buildMatcher({
	items: [
		{
			name: 'TASK',
			keywords: ['TODO:'],
			color: '#fff3a3',
			borderColor: '#9a8a3c',
			borderWidth: 0,
			style: 'rounded',
			radius: 4,
			scope: 'keyword',
			matchMode: 'word',
			caseSensitive: false,
			indicator: 'none',
			matchRegions: [],
			enabled: true,
			preset: true,
			ignoredKeywordWarnings: [],
		},
	],
});

function longNote(): string {
	const lines: string[] = [];
	for (let section = 0; section < 200; section++) {
		lines.push(`# Section ${section}`);
		for (let row = 0; row < 25; row++) {
			lines.push(
				row === 10 ? `TODO: follow up item ${section}` : `Body text ${row}`
			);
		}
	}
	return lines.join('\n');
}

describe('performance baselines', () => {
	it('handles a 5000+ line note with hundreds of markers', () => {
		const text = longNote();
		const started = performance.now();
		const source = collectMarkersFromText(text, compiled);
		const expansion = new MarkerTreeExpansionState();
		for (const group of source.groups) expansion.toggleHeading(group.key);
		const model = buildNoteTreeModel({
			path: 'long.md',
			basename: 'long',
			source,
			filterQuery: '',
			mode: 'heading',
			compiled,
			savedTypeOrder: [],
			expansion,
			filterExpansion: new MarkerTreeExpansionState(true),
		});
		const elapsed = performance.now() - started;
		expect(source.total).toBe(200);
		expect(model.groups).toHaveLength(200);
		expect(model.groups.every((group) => group.items.length === 1)).toBe(true);
		// Generous bound: local runtime is a small fraction of this.
		expect(elapsed).toBeLessThan(2000);
	});

	it('filters and paginates a 300-note vault quickly', () => {
		const entries: VaultMarkerEntry[] = [];
		const text = 'TODO: alpha item\nFIXME: beta item';
		for (let index = 0; index < 300; index++) {
			entries.push({
				path: `notes/folder-${index % 10}/note-${index}.md`,
				compiled,
				scan: collectMarkersFromText(text, compiled),
				tags: [index % 2 === 0 ? 'even' : 'odd'],
			});
		}
		const started = performance.now();
		const result = filterVaultEntries(entries, {
			query: 'todo',
			folder: 'notes',
			tag: 'even',
		});
		const model = buildVaultTreeModel({
			result,
			allTotal: 600,
			filterActive: true,
			scanning: false,
			hasVaultFiles: true,
			expansion: new MarkerTreeExpansionState(true),
			pageLimit: 25,
		});
		const elapsed = performance.now() - started;
		expect(result.fileCount).toBe(150);
		expect(result.total).toBe(150);
		expect(model.groups).toHaveLength(25);
		expect(elapsed).toBeLessThan(1000);
	});

	it('rescans a long note and per-line text repeatedly within budget', () => {
		const text = longNote();
		const sampleLines = text.split('\n').slice(0, 400);
		const started = performance.now();
		for (let pass = 0; pass < 5; pass++) {
			const scan = collectMarkersFromText(text, compiled);
			expect(scan.total).toBe(200);
		}
		let matched = 0;
		for (let pass = 0; pass < 5; pass++) {
			for (const line of sampleLines) {
				matched += scanMatcherMatches(compiled, line).length;
			}
		}
		const elapsed = performance.now() - started;
		expect(matched).toBeGreaterThan(0);
		expect(elapsed).toBeLessThan(3000);
	});

	it('incrementally reanalyzes long note edits with bounded rescans', () => {
		const lines = longNote().split('\n');
		const cache = new RegionAnalysisCache(lines);
		const editable: number[] = [];
		for (let index = 0; index < lines.length; index++) {
			if (lines[index]?.startsWith('Body text')) editable.push(index);
		}
		expect(editable.length).toBeGreaterThan(200);
		let maxScanned = 0;
		const started = performance.now();
		for (let pass = 0; pass < 200; pass++) {
			const lineIndex = editable[(pass * 37) % editable.length] ?? 0;
			lines[lineIndex] = `Body text edited ${pass}`;
			cache.update({
				oldStartLine: lineIndex,
				oldEndLine: lineIndex,
				newStartLine: lineIndex,
				newEndLine: lineIndex,
				lineCount: lines.length,
				getLine: (index) => lines[index] ?? '',
			});
			maxScanned = Math.max(maxScanned, cache.lastScannedLines);
		}
		const elapsed = performance.now() - started;
		expect(maxScanned).toBeLessThanOrEqual(REGION_BLOCK_LINES + 2);
		expect(cache.regions.lines).toHaveLength(lines.length);
		expect(cache.regions.lines).toEqual(analyzeMarkdownLines(lines).lines);
		expect(elapsed).toBeLessThan(2000);
	});

	it('reuses ordered cache snapshots for a 3000-note vault', () => {
		const cache = new VaultScanCache();
		const scan = collectMarkersFromText('TODO: alpha', compiled);
		const started = performance.now();
		for (let index = 2999; index >= 0; index--) {
			cache.set({
				path: `notes/folder-${String(index % 10)}/note-${String(index).padStart(4, '0')}.md`,
				compiled,
				scan,
				tags: ['#Beta', '#alpha'],
			});
		}
		const first = cache.sortedEntries();
		const second = cache.sortedEntries();
		const elapsed = performance.now() - started;
		expect(second).toBe(first);
		expect(first).toHaveLength(3000);
		expect(first[0]?.path).toBe('notes/folder-0/note-0000.md');
		expect(first[0]?.tags).toEqual(['alpha', 'beta']);
		expect(elapsed).toBeLessThan(2000);
	});
});
