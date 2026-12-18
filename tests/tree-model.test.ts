import { describe, expect, it, vi } from 'vitest';
import { collectMarkersFromText } from '../src/core/collect';
import { buildMatcher } from '../src/core/keyword';
import { planKeyedUpdate } from '../src/core/tree-diff';
import {
	buildNoteTreeModel,
	buildVaultTreeModel,
} from '../src/core/tree-model';
import {
	DEFAULT_EXPANSION_STORE_LIMIT,
	MarkerTreeExpansionState,
	MarkerTreeExpansionStore,
	collectPopoverListenDocuments,
	isViewInLeaves,
	nextRememberedMarkdownView,
	resolveOwnerWindow,
} from '../src/core/ui-state';
import {
	filterVaultEntries,
	normalizeVaultTags,
} from '../src/core/vault-index';
import type { VaultMarkerEntry } from '../src/core/vault-index';
import type { CompiledMatcher } from '../src/core/types';

function makeCompiled(): CompiledMatcher {
	const base = {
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
	};
	return buildMatcher({
		items: [
			{ ...base, name: 'TASK', keywords: ['TODO:'] },
			{ ...base, name: 'FIXME', keywords: ['FIXME:'] },
		],
	});
}

const SAMPLE = [
	'# One',
	'TODO: first',
	'FIXME: second',
	'## Two',
	'TODO: third',
].join('\n');

function noteInput(
	compiled: CompiledMatcher,
	overrides: Partial<Parameters<typeof buildNoteTreeModel>[0]> = {}
): Parameters<typeof buildNoteTreeModel>[0] {
	return {
		path: 'note.md',
		basename: 'note',
		source: collectMarkersFromText(SAMPLE, compiled),
		filterQuery: '',
		mode: 'heading',
		compiled,
		savedTypeOrder: [],
		expansion: new MarkerTreeExpansionState(),
		filterExpansion: new MarkerTreeExpansionState(true),
		...overrides,
	};
}

function vaultEntry(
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

describe('keyed update planning', () => {
	it('classifies create, update, reuse and remove with desired order', () => {
		const plan = planKeyedUpdate(
			[
				{ key: 'a', signature: '1' },
				{ key: 'b', signature: '1' },
				{ key: 'c', signature: '1' },
			],
			[
				{ key: 'b', signature: '1' },
				{ key: 'a', signature: '2' },
				{ key: 'd', signature: '1' },
			]
		);
		expect(plan).toEqual({
			remove: ['c'],
			create: ['d'],
			update: ['a'],
			reuse: ['b'],
			order: ['b', 'a', 'd'],
		});
	});

	it('marks an identical list as fully reused', () => {
		const entries = [
			{ key: 'a', signature: '1' },
			{ key: 'b', signature: '2' },
		];
		expect(planKeyedUpdate(entries, entries)).toEqual({
			remove: [],
			create: [],
			update: [],
			reuse: ['a', 'b'],
			order: ['a', 'b'],
		});
	});
});

describe('per-path expansion store', () => {
	it('restores collapse state when switching back to a note', () => {
		const store = new MarkerTreeExpansionStore();
		const a = store.use('a.md');
		a.toggleRoot();
		a.toggleHeading('h1');
		a.toggleType('task');
		expect(store.has('a.md')).toBe(true);

		const b = store.use('b.md');
		expect(b.rootExpanded).toBe(true);
		expect(b.isHeadingExpanded('h1')).toBe(false);
		expect(b.isTypeExpanded('task')).toBe(true);

		const back = store.use('a.md');
		expect(back.rootExpanded).toBe(false);
		expect(back.isHeadingExpanded('h1')).toBe(true);
		expect(back.isTypeExpanded('task')).toBe(false);
		expect(store.use(null).rootExpanded).toBe(true);
	});

	it('evicts least-recently-used notes beyond the capacity', () => {
		const store = new MarkerTreeExpansionStore(false, 2);
		const a = store.use('a.md');
		a.toggleRoot();
		const b = store.use('b.md');
		b.toggleRoot();
		// Touching a.md makes b.md the least-recently-used entry.
		expect(store.use('a.md').rootExpanded).toBe(false);
		store.use('c.md');
		expect(store.size).toBe(2);
		expect(store.has('a.md')).toBe(true);
		expect(store.has('b.md')).toBe(false);
		expect(store.has('c.md')).toBe(true);
		// An evicted note restarts from the default state.
		expect(store.use('b.md').rootExpanded).toBe(true);
		expect(store.has('a.md')).toBe(false);
	});

	it('defaults to a bounded capacity', () => {
		const store = new MarkerTreeExpansionStore();
		for (let i = 0; i < DEFAULT_EXPANSION_STORE_LIMIT + 10; i++) {
			store.use(`note-${i}.md`);
		}
		expect(store.size).toBe(DEFAULT_EXPANSION_STORE_LIMIT);
		expect(store.has('note-0.md')).toBe(false);
		expect(store.has(`note-${DEFAULT_EXPANSION_STORE_LIMIT + 9}.md`)).toBe(true);
	});
});

describe('remembered Markdown view', () => {
	it('checks whether a view is hosted by an open leaf', () => {
		const view = { kind: 'markdown' };
		expect(isViewInLeaves(null, [{ view }])).toBe(false);
		expect(isViewInLeaves(view, [{ view }])).toBe(true);
		expect(isViewInLeaves(view, [{ view: { kind: 'other' } }])).toBe(false);
	});

	it('keeps the remembered view only while it is still open', () => {
		const active = { kind: 'markdown' };
		const remembered = { kind: 'remembered' };
		expect(nextRememberedMarkdownView(remembered, active, false)).toBe(active);
		expect(nextRememberedMarkdownView(remembered, null, true)).toBe(remembered);
		expect(nextRememberedMarkdownView(remembered, null, false)).toBeNull();
		expect(nextRememberedMarkdownView(null, null, true)).toBeNull();
	});
});

describe('settings page window helpers', () => {
	it('resolves the owner window of a node', () => {
		const fallback = { name: 'main' };
		vi.stubGlobal('window', fallback);
		try {
			const view = { name: 'popout' };
			const doc = { defaultView: view } as unknown as Document;
			expect(resolveOwnerWindow({ ownerDocument: doc })).toBe(view);
			expect(resolveOwnerWindow({ ownerDocument: null })).toBe(fallback);
			expect(resolveOwnerWindow(null)).toBe(fallback);
			expect(resolveOwnerWindow({ ownerDocument: {} as Document })).toBe(fallback);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('collects popover listen documents without the global document', () => {
		const popout = {} as Document;
		const host = {} as Document;
		const anchor = { ownerDocument: popout };
		expect(collectPopoverListenDocuments(anchor, null)).toEqual([popout]);
		expect(collectPopoverListenDocuments(anchor, anchor)).toEqual([popout]);
		expect(collectPopoverListenDocuments(anchor, { ownerDocument: host })).toEqual([
			popout,
			host,
		]);
		expect(collectPopoverListenDocuments({}, null)).toEqual([]);
		const docs = collectPopoverListenDocuments(anchor, { ownerDocument: popout });
		vi.stubGlobal('document', { name: 'main-document' });
		try {
			expect(docs).not.toContain(document);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});

describe('note tree model', () => {
	const compiled = makeCompiled();

	it('builds collapsed heading groups with stable keys', () => {
		const input = noteInput(compiled);
		const model = buildNoteTreeModel(input);
		expect(model.emptyReason).toBeNull();
		expect(model.countText).toBe('3');
		expect(model.root).toMatchObject({
			label: 'note',
			path: 'note.md',
			total: 3,
			expanded: true,
		});
		expect(model.groups.map((group) => group.kind)).toEqual([
			'heading',
			'heading',
		]);
		expect(model.groups.every((group) => !group.expanded)).toBe(true);
		expect(model.groups.every((group) => group.items.length === 0)).toBe(true);
		expect(model.typeVisibleKeys).toEqual([]);

		const firstRawKey = input.source.groups[0]?.key ?? '';
		input.expansion.toggleHeading(firstRawKey);
		const expanded = buildNoteTreeModel(input);
		const first = expanded.groups[0]!;
		expect(first.expanded).toBe(true);
		expect(first.items).toHaveLength(2);
		expect(first.items[0]?.key).toContain(':note.md:1:0:TODO:');
		expect(first.items[0]?.path).toBeNull();
		expect(expanded.groups[1]?.items).toEqual([]);
		// Rebuilding without changes keeps item keys and signatures stable.
		const again = buildNoteTreeModel(input);
		expect(again.groups[0]?.items).toEqual(first.items);
		expect(again.groups[0]?.signature).toBe(first.signature);
	});

	it('hides groups when the root is collapsed', () => {
		const input = noteInput(compiled);
		input.expansion.toggleRoot();
		const model = buildNoteTreeModel(input);
		expect(model.root?.expanded).toBe(false);
		expect(model.groups).toEqual([]);
		expect(model.emptyReason).toBeNull();
	});

	it('applies the text filter with temporary expanded headings and count', () => {
		const input = noteInput(compiled, { filterQuery: 'fixme' });
		const model = buildNoteTreeModel(input);
		expect(model.countText).toBe('1/3');
		expect(model.groups).toHaveLength(1);
		expect(model.groups[0]?.expanded).toBe(true);
		expect(model.groups[0]?.items).toHaveLength(1);
		expect(model.groups[0]?.items[0]?.item.matched).toBe('FIXME:');
	});

	it('groups by marker type with saved order', () => {
		const input = noteInput(compiled, {
			mode: 'type',
			savedTypeOrder: ['TASK'],
		});
		const model = buildNoteTreeModel(input);
		expect(model.typeVisibleKeys).toEqual(['TASK', 'FIXME']);
		expect(model.typeOrder).toEqual(['TASK', 'FIXME']);
		expect(model.groups.map((group) => group.key)).toEqual([
			'type:TASK',
			'type:FIXME',
		]);
		expect(model.groups[0]?.items).toHaveLength(2);
		expect(model.groups[1]?.items).toHaveLength(1);

		input.expansion.toggleType('TASK');
		const collapsed = buildNoteTreeModel(input);
		expect(collapsed.groups[0]?.expanded).toBe(false);
		expect(collapsed.groups[0]?.items).toEqual([]);
		expect(collapsed.groups[1]?.items).toHaveLength(1);
	});

	it('reports empty note and no-match states', () => {
		const empty = buildNoteTreeModel(
			noteInput(compiled, { source: collectMarkersFromText('plain', compiled) })
		);
		expect(empty.emptyReason).toBe('noMarkersInNote');
		expect(empty.root).toBeNull();
		const none = buildNoteTreeModel(
			noteInput(compiled, { filterQuery: 'zzz' })
		);
		expect(none.emptyReason).toBe('filterNoMatches');
		expect(none.countText).toBe('0/3');
	});
});

describe('vault tree model', () => {
	const compiled = makeCompiled();
	// Cache entries arrive ordered by path with normalized tags.
	const entries = [
		vaultEntry('a.md', 'TODO: a', compiled),
		vaultEntry('b.md', 'TODO: b', compiled),
		vaultEntry('c.md', 'FIXME: c', compiled),
	];

	it('groups filtered results by file and paginates files', () => {
		const result = filterVaultEntries(entries, { query: 'TODO' });
		const expansion = new MarkerTreeExpansionState(true);
		const model = buildVaultTreeModel({
			result,
			allTotal: 3,
			filterActive: true,
			scanning: false,
			hasVaultFiles: true,
			expansion,
			pageLimit: 1,
		});
		expect(model.countText).toBe('2/3');
		expect(model.root).toBeNull();
		expect(model.groups).toHaveLength(1);
		expect(model.groups[0]).toMatchObject({
			key: 'vault-file:a.md',
			kind: 'vault-file',
			expanded: true,
			count: 1,
		});
		expect(model.groups[0]?.items[0]?.path).toBe('a.md');
		expect(model.groups[0]?.items[0]?.key).toContain('vault-item:a.md:');

		expansion.toggleHeading('a.md');
		const collapsed = buildVaultTreeModel({
			result,
			allTotal: 3,
			filterActive: true,
			scanning: false,
			hasVaultFiles: true,
			expansion,
			pageLimit: 2,
		});
		expect(collapsed.groups).toHaveLength(2);
		expect(collapsed.groups[0]?.expanded).toBe(false);
		expect(collapsed.groups[0]?.items).toEqual([]);
	});

	it('distinguishes empty states and stays blank while scanning', () => {
		const emptyResult = { files: [], total: 0, fileCount: 0 };
		const base = {
			result: emptyResult,
			allTotal: 0,
			filterActive: false,
			scanning: false,
			hasVaultFiles: true,
			expansion: new MarkerTreeExpansionState(true),
		};
		expect(buildVaultTreeModel({ ...base, hasVaultFiles: false }).emptyReason).toBe(
			'vaultEmpty'
		);
		expect(buildVaultTreeModel(base).emptyReason).toBe('noMarkersInVault');
		expect(
			buildVaultTreeModel({ ...base, allTotal: 2, filterActive: true })
				.emptyReason
		).toBe('filterNoMatches');
		expect(
			buildVaultTreeModel({ ...base, hasVaultFiles: false, scanning: true })
				.emptyReason
		).toBeNull();
	});
});
