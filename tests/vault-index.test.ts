import { describe, expect, it } from 'vitest';
import { collectMarkersFromText } from '../src/core/collect';
import { markerTypeKey } from '../src/core/grouping';
import { buildMatcher } from '../src/core/keyword';
import {
	VaultScanCache,
	basenameOfPath,
	collectVaultFacets,
	filterVaultEntries,
	folderOfPath,
	normalizeVaultTag,
	normalizeVaultTags,
	planVaultRescan,
	topLevelFolderOfPath,
	totalVaultMarkers,
	vaultScansEqual,
} from '../src/core/vault-index';
import type { VaultMarkerEntry } from '../src/core/vault-index';
import type { CompiledMatcher } from '../src/core/types';

function makeCompiled(extra: Record<string, unknown> = {}): CompiledMatcher {
	return buildMatcher({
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
				...extra,
			},
			{
				name: 'FIXME',
				keywords: ['FIXME:'],
				color: '#f5b8c4',
				borderColor: '#8c3b4d',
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
				...extra,
			},
		],
	});
}

function entry(
	path: string,
	text: string,
	compiled: CompiledMatcher,
	tags: string[] = []
): VaultMarkerEntry {
	return {
		path,
		compiled,
		scan: collectMarkersFromText(text, compiled),
		tags: normalizeVaultTags(tags),
	};
}

describe('vault path and tag helpers', () => {
	it('splits folders and basenames', () => {
		expect(folderOfPath('note.md')).toBe('');
		expect(folderOfPath('a/b/note.md')).toBe('a/b');
		expect(basenameOfPath('a/b/note.md')).toBe('note.md');
		expect(basenameOfPath('note.md')).toBe('note.md');
	});

	it('collapses nested folders to their first-level folder', () => {
		expect(topLevelFolderOfPath('note.md')).toBe('');
		expect(topLevelFolderOfPath('projects/a.md')).toBe('projects');
		expect(topLevelFolderOfPath('projects/sub/deep/b.md')).toBe('projects');
	});

	it('normalizes tags without # and deduplicates', () => {
		expect(normalizeVaultTag('#Project/Alpha')).toBe('project/alpha');
		expect(normalizeVaultTag('  #tag ')).toBe('tag');
		expect(normalizeVaultTag('')).toBe('');
		expect(normalizeVaultTags(['#b', 'a', '#B', ''])).toEqual(['a', 'b']);
	});
});

describe('vault marker filtering', () => {
	const compiled = makeCompiled();
	const entries = [
		entry('root.md', 'TODO: root item', compiled, ['#inbox']),
		entry('projects/a.md', 'TODO: alpha\nFIXME: beta', compiled, [
			'#project/alpha',
		]),
		entry('projects/sub/b.md', 'TODO: nested deep work', compiled, [
			'#project/alpha',
		]),
		entry('other/c.md', 'NOTE no marker', compiled, ['#other']),
	];

	it('filters by marker type using normalized marker names', () => {
		const result = filterVaultEntries(entries, {
			typeKey: markerTypeKey(entries[1]!.scan.groups[0]!.items[1]!.entry.item),
		});
		expect(result.files.map((file) => file.path)).toEqual(['projects/a.md']);
		expect(result.total).toBe(1);
		expect(result.files[0]?.items[0]?.matched).toBe('FIXME:');
	});

	it('filters by folder including descendants', () => {
		const projects = filterVaultEntries(entries, { folder: 'projects' });
		expect(projects.files.map((file) => file.path)).toEqual([
			'projects/a.md',
			'projects/sub/b.md',
		]);
		expect(projects.total).toBe(3);
		const sub = filterVaultEntries(entries, { folder: 'projects/sub' });
		expect(sub.files.map((file) => file.path)).toEqual([
			'projects/sub/b.md',
		]);
		const emptyFolder = filterVaultEntries(entries, { folder: '' });
		expect(emptyFolder.fileCount).toBe(3);
		const all = filterVaultEntries(entries, { folder: null });
		expect(all.fileCount).toBe(3);
	});

	it('filters by normalized tag', () => {
		const result = filterVaultEntries(entries, { tag: '#PROJECT/ALPHA' });
		expect(result.files.map((file) => file.path)).toEqual([
			'projects/a.md',
			'projects/sub/b.md',
		]);
		expect(result.total).toBe(3);
	});

	it('searches marker fields and file path case-insensitively', () => {
		const fixme = filterVaultEntries(entries, { query: 'fixme' });
		expect(fixme.files.map((file) => file.path)).toEqual(['projects/a.md']);
		const summary = filterVaultEntries(entries, { query: 'NESTED DEEP' });
		expect(summary.files.map((file) => file.path)).toEqual([
			'projects/sub/b.md',
		]);
		const pathMatch = filterVaultEntries(entries, { query: 'projects/sub' });
		expect(pathMatch.files.map((file) => file.path)).toEqual([
			'projects/sub/b.md',
		]);
		// A path match keeps every marker in that file.
		const rootPath = filterVaultEntries(entries, { query: 'root.md' });
		expect(rootPath.total).toBe(1);
	});

	it('matches only the cleaned summary text for marker content', () => {
		const compiled = makeCompiled();
		const markdown = entry(
			'notes/md.md',
			'TODO: **bold** task',
			compiled,
			[]
		);
		const plain = entry('notes/plain.md', 'TODO: bold task', compiled, []);
		// The raw markdown syntax is not cached; only the cleaned summary is.
		expect(filterVaultEntries([markdown], { query: '**bold**' }).total).toBe(0);
		expect(
			filterVaultEntries([markdown, plain], { query: 'BOLD task' }).total
		).toBe(2);
		expect(
			filterVaultEntries([markdown], { query: 'TODO:' }).total
		).toBe(1);
	});

	it('combines criteria with AND and drops files without matches', () => {
		const result = filterVaultEntries(entries, {
			folder: 'projects',
			tag: 'project/alpha',
			query: 'todo',
		});
		expect(result.files.map((file) => file.path)).toEqual([
			'projects/a.md',
			'projects/sub/b.md',
		]);
		expect(result.total).toBe(2);
		const none = filterVaultEntries(entries, {
			folder: 'other',
			query: 'todo',
		});
		expect(none.total).toBe(0);
		expect(none.fileCount).toBe(0);
		expect(none.files).toEqual([]);
	});

	it('keeps caller path order and document order inside files', () => {
		const result = filterVaultEntries(
			[entries[1]!, entries[0]!],
			{ query: 'todo' }
		);
		expect(result.files.map((file) => file.path)).toEqual([
			'projects/a.md',
			'root.md',
		]);
		expect(result.files[0]?.items.map((item) => item.matched)).toEqual([
			'TODO:',
		]);
		const reversed = filterVaultEntries(
			[entries[0]!, entries[1]!],
			{ query: 'todo' }
		);
		expect(reversed.files.map((file) => file.path)).toEqual([
			'root.md',
			'projects/a.md',
		]);
	});

	it('respects the shared region rules from collectMarkersFromText', () => {
		const text = [
			'---',
			'tags: [docs]',
			'title: TODO: frontmatter ignored',
			'---',
			'```js',
			'// TODO: inside code block',
			'```',
			'<!-- TODO: comment ignored -->',
			'Visible TODO: kept',
		].join('\n');
		const defaultEntry = entry('note.md', text, compiled);
		expect(defaultEntry.scan.total).toBe(1);
		expect(defaultEntry.scan.groups[0]?.items[0]?.summary).toBe('kept');

		const optedIn = makeCompiled({ matchRegions: ['codeBlock'] });
		const optedEntry = entry('note.md', text, optedIn);
		expect(optedEntry.scan.total).toBe(2);
	});
});

describe('vault facets and totals', () => {
	const compiled = makeCompiled();
	const entries = [
		entry('root.md', 'TODO: a', compiled, ['#inbox', '#project']),
		entry('projects/a.md', 'FIXME: b', compiled, ['#project/alpha']),
		entry('projects/b.md', 'TODO: c', compiled, []),
	];

	it('collects marker types, top-level folders and tags from marker notes', () => {
		const facets = collectVaultFacets(
			[
				...entries,
				entry('projects/sub/deep.md', 'TODO: deep', compiled, [
					'#deep/nested',
				]),
				entry('empty/no-markers.md', 'plain text', compiled, ['#ignored']),
			],
			compiled
		);
		expect(facets.types.map((type) => type.key)).toEqual(['FIXME', 'TASK']);
		expect(facets.folders).toEqual(['projects']);
		expect(facets.tags).toEqual([
			'deep/nested',
			'inbox',
			'project',
			'project/alpha',
		]);
	});

	it('counts all markers across entries', () => {
		expect(totalVaultMarkers(entries)).toBe(3);
		expect(totalVaultMarkers([])).toBe(0);
	});
});

describe('vault scan cache and rescan planning', () => {
	it('plans missing, dirty, matcher-changed and removed paths', () => {
		const compiled = makeCompiled();
		const otherCompiled = makeCompiled();
		const cache = new VaultScanCache();
		cache.set(entry('keep.md', 'TODO: keep', compiled));
		cache.set(entry('dirty.md', 'TODO: dirty', compiled));
		cache.set(entry('stale.md', 'TODO: stale', otherCompiled));
		cache.set(entry('gone.md', 'TODO: gone', compiled));

		const plan = planVaultRescan(
			cache,
			['keep.md', 'dirty.md', 'stale.md', 'new.md'],
			['dirty.md'],
			compiled
		);
		expect(plan.scanPaths).toEqual(['dirty.md', 'stale.md', 'new.md']);
		expect(plan.removePaths).toEqual(['gone.md']);
	});

	it('scans everything when the matcher instance changes', () => {
		const first = makeCompiled();
		const second = makeCompiled();
		const cache = new VaultScanCache();
		cache.set(entry('a.md', 'TODO: a', first));
		const plan = planVaultRescan(cache, ['a.md'], [], second);
		expect(plan.scanPaths).toEqual(['a.md']);
		expect(plan.removePaths).toEqual([]);
	});

	it('removes cached entries on delete and returns sorted entries', () => {
		const compiled = makeCompiled();
		const cache = new VaultScanCache();
		cache.set(entry('b.md', 'TODO: b', compiled));
		cache.set(entry('a.md', 'TODO: a', compiled));
		expect(cache.sortedEntries().map((e) => e.path)).toEqual(['a.md', 'b.md']);
		cache.remove('missing.md');
		cache.remove('b.md');
		expect(cache.has('b.md')).toBe(false);
		expect(cache.size).toBe(1);
		cache.clear();
		expect(cache.values()).toEqual([]);
	});

	it('keeps entries ordered incrementally with normalized tags and stable snapshots', () => {
		const compiled = makeCompiled();
		const cache = new VaultScanCache();
		cache.set(
			entry('zeta/b.md', 'TODO: b', compiled, ['#Zed', '#alpha', '#ALPHA'])
		);
		cache.set(entry('a.md', 'TODO: a', compiled));
		cache.set(entry('zeta/a.md', 'TODO: a2', compiled, ['#Beta']));

		expect(cache.sortedEntries().map((e) => e.path)).toEqual([
			'a.md',
			'zeta/a.md',
			'zeta/b.md',
		]);
		expect(cache.keys()).toEqual(['a.md', 'zeta/a.md', 'zeta/b.md']);
		expect(cache.get('zeta/b.md')?.tags).toEqual(['alpha', 'zed']);

		const snapshot = cache.sortedEntries();
		expect(cache.sortedEntries()).toBe(snapshot);

		cache.set({
			...cache.get('zeta/a.md')!,
			scan: collectMarkersFromText('FIXME: c', compiled),
		});
		expect(cache.sortedEntries().map((e) => e.path)).toEqual([
			'a.md',
			'zeta/a.md',
			'zeta/b.md',
		]);
		const replaced = cache.sortedEntries();
		expect(replaced).not.toBe(snapshot);
		expect(
			snapshot
				.find((e) => e.path === 'zeta/a.md')
				?.scan.groups[0]?.items[0]?.matched
		).toBe('TODO:');
		expect(
			cache.get('zeta/a.md')?.scan.groups[0]?.items[0]?.matched
		).toBe('FIXME:');

		expect(cache.updateTags('zeta/b.md', ['#Gamma'])).toBe(true);
		expect(cache.sortedEntries()).not.toBe(replaced);
		expect(cache.get('zeta/b.md')?.tags).toEqual(['gamma']);
		expect(cache.sortedEntries().map((e) => e.path)).toEqual([
			'a.md',
			'zeta/a.md',
			'zeta/b.md',
		]);

		expect(cache.updateTags('missing.md', ['x'])).toBe(false);
		cache.remove('zeta/a.md');
		expect(cache.sortedEntries().map((e) => e.path)).toEqual([
			'a.md',
			'zeta/b.md',
		]);
	});

	it('normalizes tags when entries enter the cache', () => {
		const compiled = makeCompiled();
		const cache = new VaultScanCache();
		cache.set({
			path: 'raw.md',
			compiled,
			scan: collectMarkersFromText('TODO: raw', compiled),
			tags: ['#Raw/Tag', ' raw/tag ', ''],
		});
		expect(cache.get('raw.md')?.tags).toEqual(['raw/tag']);
	});

	it('detects whether a note scan changed its markers or positions', () => {
		const compiled = makeCompiled();
		const base = collectMarkersFromText('Intro\nTODO: alpha\nBody', compiled);
		expect(vaultScansEqual(base, base)).toBe(true);
		expect(
			vaultScansEqual(
				base,
				collectMarkersFromText('Intro\nTODO: alpha\nBody changed', compiled)
			)
		).toBe(true);
		expect(
			vaultScansEqual(
				base,
				collectMarkersFromText('Intro\nTODO: alpha edited\nBody', compiled)
			)
		).toBe(false);
		expect(
			vaultScansEqual(
				base,
				collectMarkersFromText('New line\nIntro\nTODO: alpha\nBody', compiled)
			)
		).toBe(false);
		expect(
			vaultScansEqual(
				base,
				collectMarkersFromText('Intro\nTODO: alpha\nFIXME: beta', compiled)
			)
		).toBe(false);
	});

	it('updates cached tags in place without dirtying marker scans', () => {
		const compiled = makeCompiled();
		const cache = new VaultScanCache();
		cache.set(entry('a.md', 'TODO: a', compiled, ['old']));
		cache.set(entry('b.md', 'TODO: b', compiled, ['keep']));
		const scanBefore = cache.get('a.md')?.scan;
		const compiledBefore = cache.get('a.md')?.compiled;

		expect(cache.updateTags('a.md', ['#New', 'new'])).toBe(true);
		const updated = cache.get('a.md');
		expect(updated?.tags).toEqual(['new']);
		expect(updated?.scan).toBe(scanBefore);
		expect(updated?.compiled).toBe(compiledBefore);
		expect(cache.get('b.md')?.tags).toEqual(['keep']);

		expect(cache.updateTags('a.md', ['new'])).toBe(false);
		expect(cache.updateTags('missing.md', ['x'])).toBe(false);

		const plan = planVaultRescan(cache, ['a.md', 'b.md'], [], compiled);
		expect(plan.scanPaths).toEqual([]);
		expect(plan.removePaths).toEqual([]);
	});
});
