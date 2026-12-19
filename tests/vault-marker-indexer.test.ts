import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setTimeout as scheduleTimeout } from 'node:timers';
import { MarkdownView, TFile } from 'obsidian';
import { buildMatcher } from '../src/core/keyword';
import {
	compileExclusions,
	exclusionsSignature,
	normalizeExclusions,
} from '../src/core/exclusions';
import { VaultMarkerIndexer } from '../src/view/vault-marker-indexer';
import type { CompiledMatcher } from '../src/core/types';
import type MarkerHighlighterPlugin from '../src/main';

vi.mock('obsidian', () => {
	class MockTFile {}
	class MockMarkdownView {}
	return {
		TFile: MockTFile,
		MarkdownView: MockMarkdownView,
		getAllTags: () => null,
	};
});

function makeCompiled(): CompiledMatcher {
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
			},
		],
	});
}

function createFile(path: string): TFile {
	return Object.assign(new TFile(), {
		path,
		name: path.slice(path.lastIndexOf('/') + 1),
		basename: path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, ''),
		extension: 'md',
	});
}

function createDeferred<T>() {
	let resolve: (value: T) => void = () => {};
	const promise = new Promise<T>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

function createHarness(initial: CompiledMatcher) {
	const files = new Map<string, TFile>();
	const texts = new Map<string, string>();
	const runtime: { compiled: CompiledMatcher } = { compiled: initial };
	let readImpl: (file: TFile) => Promise<string> = (file) =>
		Promise.resolve(texts.get(file.path) ?? '');

	const getMarkdownFiles = vi.fn(() => Array.from(files.values()));
	const getAbstractFileByPath = vi.fn(
		(path: string): TFile | null => files.get(path) ?? null
	);
	const cachedRead = vi.fn((file: TFile) => readImpl(file));
	const openLeaves: Array<{ view: unknown }> = [];
	const getLeavesOfType = vi.fn(() => openLeaves);
	const getFileCache = vi.fn(() => ({}));
	const exclusionRuntime = {
		compiled: compileExclusions(null),
		signature: exclusionsSignature(normalizeExclusions(null)),
	};
	const plugin = {
		app: {
			vault: {
				getMarkdownFiles,
				getAbstractFileByPath,
				cachedRead,
			},
			workspace: { getLeavesOfType },
			metadataCache: { getFileCache },
		},
		runtime,
		exclusionRuntime,
	} as unknown as MarkerHighlighterPlugin;
	const progress = vi.fn();
	const dataChanged = vi.fn();
	const indexer = new VaultMarkerIndexer(plugin, {
		onProgress: progress,
		onDataChanged: dataChanged,
	});

	const addFile = (path: string, text: string): TFile => {
		const file = createFile(path);
		files.set(path, file);
		texts.set(path, text);
		return file;
	};

	const openView = (
		path: string,
		data: unknown
	): { file: TFile; getViewData(): unknown } => {
		const file = files.get(path);
		if (!file) throw new Error(`missing file: ${path}`);
		const view = Object.create(
			MarkdownView.prototype
		) as unknown as { file: TFile; getViewData(): unknown };
		view.file = file;
		view.getViewData = () => data;
		openLeaves.push({ view });
		return view;
	};

	const resetActivity = () => {
		cachedRead.mockClear();
		getLeavesOfType.mockClear();
		progress.mockClear();
		dataChanged.mockClear();
	};

	return {
		indexer,
		files,
		texts,
		runtime,
		exclusionRuntime,
		setExclusions(exclusions: { rules?: { target: 'folder' | 'file'; pattern: string; mode: 'highlight' | 'stats' | 'both' }[]; folders?: { pattern: string; mode: 'highlight' | 'stats' | 'both' }[]; files?: { pattern: string; mode: 'highlight' | 'stats' | 'both' }[] }) {
			const normalized = normalizeExclusions(exclusions);
			exclusionRuntime.compiled = compileExclusions(normalized);
			exclusionRuntime.signature = exclusionsSignature(normalized);
		},
		getMarkdownFiles,
		getAbstractFileByPath,
		cachedRead,
		getLeavesOfType,
		getFileCache,
		progress,
		dataChanged,
		openLeaves,
		addFile,
		openView,
		resetActivity,
		setReadImpl(impl: (file: TFile) => Promise<string>) {
			readImpl = impl;
		},
	};
}

type Harness = ReturnType<typeof createHarness>;

function lastProgress(h: Harness): unknown {
	const calls = h.progress.mock.calls;
	return calls[calls.length - 1];
}

describe('VaultMarkerIndexer incremental revalidation', () => {
	beforeAll(() => {
		// Sliced scans yield through window.setTimeout; provide it under Node.
		vi.stubGlobal('window', {
			setTimeout: (callback: () => void, delay = 0) => {
				scheduleTimeout(callback, delay);
			},
		});
	});

	afterAll(() => {
		vi.unstubAllGlobals();
	});

	it('reconciles the whole vault once on first ensureIndexed', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: alpha');
		h.addFile('b.md', 'plain note');

		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(2);
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual([
			'a.md',
			'b.md',
		]);
		expect(h.progress).toHaveBeenNthCalledWith(1, 0, 2, false);
		expect(h.progress).toHaveBeenLastCalledWith(2, 2, true);
		expect(h.dataChanged).not.toHaveBeenCalled();
	});

	it('enumerates open markdown leaves once per multi-note scan pass', async () => {
		const h = createHarness(makeCompiled());
		for (let index = 0; index < 12; index++) {
			h.addFile(
				`note-${String(index).padStart(2, '0')}.md`,
				index === 0 ? 'TODO: first' : 'plain note'
			);
		}

		await h.indexer.ensureIndexed();

		expect(h.getLeavesOfType).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(12);
		expect(h.progress).toHaveBeenLastCalledWith(12, 12, true);
		expect(h.indexer.getEntries()[0]?.scan.total).toBe(1);
	});

	it('prefers snapshot open editor buffers and falls back to cachedRead', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: disk a');
		h.addFile('b.md', 'TODO: disk b');
		h.addFile('c.md', 'TODO: disk c');
		h.openView('a.md', 'TODO: unsaved a');
		h.openView('a.md', 'TODO: second view ignored');
		h.openView('b.md', '');
		h.openView('c.md', undefined);
		h.resetActivity();

		await h.indexer.ensureIndexed();

		expect(h.getLeavesOfType).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(1);
		expect(h.cachedRead.mock.calls[0]?.[0]?.path).toBe('c.md');
		const entries = h.indexer.getEntries();
		expect(entries.find((entry) => entry.path === 'a.md')?.scan.groups[0]?.items[0]?.summary).toBe('unsaved a');
		expect(entries.find((entry) => entry.path === 'b.md')?.scan.total).toBe(0);
		expect(entries.find((entry) => entry.path === 'c.md')?.scan.groups[0]?.items[0]?.summary).toBe('disk c');
	});

	it('reuses the ordered entry snapshot until cached data changes', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: alpha');
		h.addFile('b.md', 'TODO: beta');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		const before = h.indexer.getEntries();
		expect(h.indexer.getEntries()).toBe(before);
		expect(before.map((entry) => entry.path)).toEqual(['a.md', 'b.md']);

		// An unrelated edit leaves the cached scan (and its snapshot) intact.
		h.texts.set('a.md', 'TODO: alpha\nMore prose');
		h.indexer.onFileModified('a.md');
		await h.indexer.ensureIndexed();
		expect(h.indexer.getEntries()).toBe(before);
		expect(h.dataChanged).not.toHaveBeenCalled();

		// A marker change replaces the cache entry and invalidates the snapshot.
		h.texts.set('a.md', 'TODO: alpha\nTODO: beta');
		h.indexer.onFileModified('a.md');
		await h.indexer.ensureIndexed();
		const after = h.indexer.getEntries();
		expect(after).not.toBe(before);
		expect(after.map((entry) => entry.path)).toEqual(['a.md', 'b.md']);
		expect(after[0]?.scan.total).toBe(2);
		expect(before[0]?.scan.total).toBe(1);
	});

	it('does nothing when the reconciled cache has no dirty paths', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: alpha');
		h.addFile('b.md', 'plain note');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).not.toHaveBeenCalled();
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).not.toHaveBeenCalled();
	});

	it('revalidates one edited note without enumerating the vault', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: alpha');
		h.addFile('b.md', 'plain note');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.texts.set('a.md', 'TODO: alpha\nUnrelated prose changed');
		h.indexer.onFileModified('a.md');
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(1);
		expect(h.cachedRead.mock.calls[0]?.[0]?.path).toBe('a.md');
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).not.toHaveBeenCalled();
		expect(
			h.indexer.getEntries().find((entry) => entry.path === 'a.md')?.scan
				.total
		).toBe(1);
	});

	it('updates and notifies once when an edit changes a marker, still without a vault sweep', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: old');
		h.addFile('b.md', 'plain note');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.texts.set('a.md', 'TODO: fresh marker');
		h.indexer.onFileModified('a.md');
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(1);
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).toHaveBeenCalledTimes(1);
		const entry = h.indexer.getEntries().find((item) => item.path === 'a.md');
		expect(entry?.scan.groups[0]?.items[0]?.summary).toBe('fresh marker');
	});

	it('reads only the dirty subset when several notes are queued', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: a');
		h.addFile('b.md', 'plain b');
		h.addFile('c.md', 'TODO: c');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.texts.set('b.md', 'plain b changed');
		h.texts.set('c.md', 'TODO: c changed');
		h.indexer.onFileModified('b.md');
		h.indexer.onFileModified('c.md');
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(2);
		expect(h.getLeavesOfType).toHaveBeenCalledTimes(1);
		expect(
			h.cachedRead.mock.calls
				.map((call) => call[0]?.path)
				.sort((left, right) => (left ?? '').localeCompare(right ?? ''))
		).toEqual(['b.md', 'c.md']);
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).toHaveBeenCalledTimes(1);
		expect(
			h.indexer.getEntries().find((entry) => entry.path === 'c.md')?.scan
				.groups[0]?.items[0]?.summary
		).toBe('c changed');
	});

	it('scans a newly created note directly and keeps the file count current', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: a');
		h.addFile('b.md', 'plain');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.addFile('new.md', 'TODO: new');
		h.indexer.onFileCreated('new.md');
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(1);
		expect(h.cachedRead.mock.calls[0]?.[0]?.path).toBe('new.md');
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).toHaveBeenCalledTimes(1);
		expect(h.indexer.vaultFileCount).toBe(3);
		expect(
			h.indexer.getEntries().some((entry) => entry.path === 'new.md')
		).toBe(true);

		h.addFile('blank.md', 'plain new note');
		h.indexer.onFileCreated('blank.md');
		h.cachedRead.mockClear();
		h.progress.mockClear();
		h.dataChanged.mockClear();
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(1);
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).not.toHaveBeenCalled();
		expect(h.indexer.vaultFileCount).toBe(4);
	});

	it('removes deleted notes and moves renamed notes without rescanning', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: a');
		h.addFile('b.md', 'plain b');
		h.addFile('c.md', 'TODO: c');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.files.delete('a.md');
		h.texts.delete('a.md');
		expect(h.indexer.removePath('a.md')).toBe(true);

		h.files.delete('c.md');
		h.texts.delete('c.md');
		h.addFile('c-renamed.md', 'TODO: c');
		expect(h.indexer.renamePath('c.md', 'c-renamed.md')).toBe(true);
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).not.toHaveBeenCalled();
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).not.toHaveBeenCalled();
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual([
			'b.md',
			'c-renamed.md',
		]);
		expect(h.indexer.vaultFileCount).toBe(2);
	});

	it('migrates pending dirty state across a rename and scans only the new path', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: old');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.texts.set('a.md', 'TODO: fresh');
		h.indexer.onFileModified('a.md');
		h.files.delete('a.md');
		h.texts.delete('a.md');
		h.addFile('renamed.md', 'TODO: fresh');
		expect(h.indexer.renamePath('a.md', 'renamed.md')).toBe(true);
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(1);
		expect(h.cachedRead.mock.calls[0]?.[0]?.path).toBe('renamed.md');
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).toHaveBeenCalledTimes(1);
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual([
			'renamed.md',
		]);
		expect(
			h.indexer.getEntries()[0]?.scan.groups[0]?.items[0]?.summary
		).toBe('fresh');
	});

	it('reconciles the whole vault again when the matcher changes', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: a');
		h.addFile('b.md', 'plain b');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.runtime.compiled = makeCompiled();
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(2);
		expect(h.cachedRead).toHaveBeenCalledTimes(2);
		expect(h.progress).toHaveBeenLastCalledWith(2, 2, true);
		expect(h.dataChanged).not.toHaveBeenCalled();
		h.resetActivity();

		await h.indexer.ensureIndexed();
		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(2);
		expect(h.cachedRead).not.toHaveBeenCalled();
	});

	it('forces a vault sweep on refresh(true) and after clear()', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: a');
		h.addFile('b.md', 'plain b');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.indexer.refresh(true);
		await vi.waitFor(() => {
			expect(lastProgress(h)).toEqual([2, 2, true]);
		});

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(2);
		expect(h.cachedRead).toHaveBeenCalledTimes(2);
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual([
			'a.md',
			'b.md',
		]);

		h.indexer.clear();
		h.resetActivity();
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(3);
		expect(h.cachedRead).toHaveBeenCalledTimes(2);
		expect(lastProgress(h)).toEqual([2, 2, true]);
	});

	it('enumerates leaves once when revalidating several cached notes', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: a');
		h.addFile('b.md', 'TODO: b');
		h.addFile('c.md', 'TODO: c');
		const gate = createDeferred<string>();
		let gated = false;
		h.setReadImpl((file) => {
			if (file.path === 'c.md' && !gated) {
				gated = true;
				return gate.promise;
			}
			return Promise.resolve(h.texts.get(file.path) ?? '');
		});

		const running = h.indexer.ensureIndexed();
		await vi.waitFor(() => {
			expect(h.cachedRead).toHaveBeenCalledTimes(3);
		});
		h.indexer.cancel();
		gate.resolve('TODO: c');
		await running;
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual([
			'a.md',
			'b.md',
		]);

		h.files.delete('c.md');
		h.texts.delete('c.md');
		h.indexer.onFileModified('a.md');
		h.indexer.onFileModified('b.md');
		h.resetActivity();
		await h.indexer.ensureIndexed();

		expect(h.getLeavesOfType).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(2);
		expect(
			h.cachedRead.mock.calls.map((call) => call[0]?.path)
		).toEqual(['a.md', 'b.md']);
		expect(h.progress).not.toHaveBeenCalled();
	});

	it('does not mark an interrupted first scan as reconciled', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: a');
		h.addFile('b.md', 'TODO: b');

		const interrupted = h.indexer.ensureIndexed();
		h.indexer.cancel();
		await interrupted;
		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		h.resetActivity();

		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(2);
		expect(h.cachedRead).toHaveBeenCalledTimes(2);
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual([
			'a.md',
			'b.md',
		]);
		expect(lastProgress(h)).toEqual([2, 2, true]);
	});

	it('does not lose an edit when the edited note is renamed mid-read', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: old');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.texts.set('a.md', 'TODO: fresh');
		h.indexer.onFileModified('a.md');
		const gate = createDeferred<string>();
		let gated = true;
		h.setReadImpl((file) => {
			if (gated && file.path === 'a.md') {
				gated = false;
				return gate.promise;
			}
			return Promise.resolve(h.texts.get(file.path) ?? '');
		});

		const running = h.indexer.ensureIndexed();
		h.files.delete('a.md');
		h.texts.delete('a.md');
		h.addFile('b.md', 'TODO: fresh');
		h.indexer.renamePath('a.md', 'b.md');
		gate.resolve('TODO: fresh');
		await running;

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		// The in-flight old-path read completes but is discarded; only the
		// renamed path is read and cached for the fresh edit.
		expect(h.cachedRead).toHaveBeenCalledTimes(2);
		expect(h.cachedRead.mock.calls[1]?.[0]?.path).toBe('b.md');
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).toHaveBeenCalledTimes(1);
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual([
			'b.md',
		]);
		expect(
			h.indexer.getEntries()[0]?.scan.groups[0]?.items[0]?.summary
		).toBe('fresh');
	});

	it('does not write deleted notes back when deleted mid-read', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: old');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.texts.set('a.md', 'TODO: fresh');
		h.indexer.onFileModified('a.md');
		const gate = createDeferred<string>();
		h.setReadImpl((file) => {
			if (file.path === 'a.md') return gate.promise;
			return Promise.resolve(h.texts.get(file.path) ?? '');
		});

		const running = h.indexer.ensureIndexed();
		h.files.delete('a.md');
		h.texts.delete('a.md');
		expect(h.indexer.removePath('a.md')).toBe(true);
		gate.resolve('TODO: fresh');
		await running;

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).not.toHaveBeenCalled();
		expect(h.indexer.getEntries()).toEqual([]);
	});

	it('drops a dirty path whose file vanished without a delete event', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: a');
		h.addFile('b.md', 'plain b');
		await h.indexer.ensureIndexed();
		h.resetActivity();

		h.files.delete('a.md');
		h.texts.delete('a.md');
		h.indexer.onFileModified('a.md');
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).not.toHaveBeenCalled();
		expect(h.getLeavesOfType).not.toHaveBeenCalled();
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).toHaveBeenCalledTimes(1);
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual([
			'b.md',
		]);
	});

	it('retries reconciliation when a note is created during the first scan', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('a.md', 'TODO: a');
		const gate = createDeferred<string>();
		let gated = true;
		h.setReadImpl((file) => {
			if (gated && file.path === 'a.md') {
				gated = false;
				return gate.promise;
			}
			return Promise.resolve(h.texts.get(file.path) ?? '');
		});

		const running = h.indexer.ensureIndexed();
		h.addFile('b.md', 'TODO: b');
		h.indexer.onFileCreated('b.md');
		gate.resolve('TODO: a');
		await running;

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(2);
		expect(h.cachedRead).toHaveBeenCalledTimes(2);
		expect(h.indexer.vaultFileCount).toBe(2);
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual([
			'a.md',
			'b.md',
		]);
		expect(h.progress).toHaveBeenLastCalledWith(
			expect.any(Number),
			expect.any(Number),
			true
		);
	});

	it('keeps a large reconciled cache off the vault sweep path for one dirty note', async () => {
		const h = createHarness(makeCompiled());
		const total = 5000;
		for (let index = 0; index < total; index++) {
			h.addFile(
				`note-${String(index).padStart(4, '0')}.md`,
				index === 0 ? 'TODO: first' : 'plain note'
			);
		}
		await h.indexer.ensureIndexed();
		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		h.resetActivity();

		h.texts.set('note-0000.md', 'TODO: changed');
		h.indexer.onFileModified('note-0000.md');
		await h.indexer.ensureIndexed();

		expect(h.getMarkdownFiles).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).toHaveBeenCalledTimes(1);
		expect(h.cachedRead.mock.calls[0]?.[0]?.path).toBe('note-0000.md');
		expect(h.progress).not.toHaveBeenCalled();
		expect(h.dataChanged).toHaveBeenCalledTimes(1);
		expect(
			h.indexer.getEntries().find((entry) => entry.path === 'note-0000.md')
				?.scan.groups[0]?.items[0]?.summary
		).toBe('changed');
	});
});

describe('VaultMarkerIndexer exclusions', () => {
	it('skips notes excluded from statistics and does not cache them', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('40_paper_daily/raw_paper/2026/arxiv_papers_20260101_rss.md', 'TODO: paper Review: title');
		h.addFile('notes/keep.md', 'TODO: keep');
		h.setExclusions({
			folders: [{ pattern: '40_paper_daily/raw_paper', mode: 'both' }],
			files: [],
		});

		await h.indexer.ensureIndexed();

		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual(['notes/keep.md']);
		expect(h.cachedRead).toHaveBeenCalledTimes(1);
		expect(h.cachedRead.mock.calls[0]?.[0]?.path).toBe('notes/keep.md');
	});

	it('reconciles when exclusion rules change without a full matcher sweep', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('raw/a.md', 'TODO: paper');
		h.addFile('keep/b.md', 'TODO: keep');
		await h.indexer.ensureIndexed();
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual(['keep/b.md', 'raw/a.md']);
		h.resetActivity();

		h.setExclusions({
			folders: [{ pattern: 'raw', mode: 'stats' }],
			files: [],
		});
		await h.indexer.ensureIndexed();

		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual(['keep/b.md']);
		expect(h.dataChanged).toHaveBeenCalledTimes(1);
		expect(h.cachedRead).not.toHaveBeenCalled();
	});

	it('resumes scanning a note when it is no longer excluded', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('raw/a.md', 'TODO: paper');
		h.addFile('keep/b.md', 'TODO: keep');
		h.setExclusions({
			folders: [{ pattern: 'raw', mode: 'stats' }],
			files: [],
		});
		await h.indexer.ensureIndexed();
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual(['keep/b.md']);
		h.resetActivity();

		h.setExclusions({ folders: [], files: [] });
		await h.indexer.ensureIndexed();

		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual(['keep/b.md', 'raw/a.md']);
		expect(h.cachedRead).toHaveBeenCalledTimes(1);
		expect(h.cachedRead.mock.calls[0]?.[0]?.path).toBe('raw/a.md');
	});

	it('drops a renamed note that lands in an excluded folder and keeps included ones', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('keep/a.md', 'TODO: item');
		h.setExclusions({
			folders: [{ pattern: 'raw', mode: 'stats' }],
			files: [],
		});
		await h.indexer.ensureIndexed();
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual(['keep/a.md']);

		expect(h.indexer.renamePath('keep/a.md', 'raw/a.md')).toBe(true);
		expect(h.indexer.getEntries()).toEqual([]);
		h.files.set('raw/a.md', h.files.get('keep/a.md')!);
		expect(h.indexer.renamePath('raw/a.md', 'keep/a.md')).toBe(false);
		await h.indexer.ensureIndexed();
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual(['keep/a.md']);
	});

	it('builds inclusion state from the exclusion runtime on first reconcile', async () => {
		const h = createHarness(makeCompiled());
		h.addFile('notes/paper-html.md', 'TODO: x');
		h.addFile('notes/other.md', 'TODO: y');
		h.setExclusions({
			folders: [],
			files: [{ pattern: 'paper-(html|rss)', mode: 'both' }],
		});
		await h.indexer.ensureIndexed();
		expect(h.indexer.getEntries().map((entry) => entry.path)).toEqual(['notes/other.md']);
	});
});
