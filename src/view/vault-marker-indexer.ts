import { MarkdownView, TFile, getAllTags } from 'obsidian';
import { collectMarkersFromText } from '../core/collect';
import {
	VaultScanCache,
	normalizeVaultTags,
	planVaultRescan,
	vaultScansEqual,
} from '../core/vault-index';
import type { VaultMarkerEntry } from '../core/vault-index';
import type { CompiledMatcher } from '../core/types';
import type MarkerHighlighterPlugin from '../main';

export interface VaultIndexerCallbacks {
	/** Called while scanning and once when a scan pass finishes. */
	onProgress(done: number, total: number, finished: boolean): void;
	/** Called when an incremental pass actually changed cached vault data. */
	onDataChanged(): void;
}

const SLICE_BUDGET_MS = 8;

/**
 * On-demand, time-sliced vault scanner backing the Marker Tree's Vault scope.
 * Files are read in small batches with cachedRead, yielding to the UI thread
 * between slices. Results are cached per path and content changes never
 * invalidate blindly: the changed note is rescanned alone and its cache entry
 * is replaced (and views notified) only when its marker result actually
 * differs from the cached scan.
 */
export class VaultMarkerIndexer {
	private cache = new VaultScanCache();
	/** Paths whose content may have changed and needs a marker comparison. */
	private dirtyContent = new Set<string>();
	/** Cached paths whose tags were read before metadata was available. */
	private pendingTags = new Set<string>();
	private generation = 0;
	private scanning = false;
	private destroyed = false;
	private fileCount = -1;

	constructor(
		private plugin: MarkerHighlighterPlugin,
		private callbacks: VaultIndexerCallbacks
	) {}

	private get app() {
		return this.plugin.app;
	}

	get isScanning(): boolean {
		return this.scanning;
	}

	get vaultFileCount(): number {
		return this.fileCount;
	}

	getEntries(): VaultMarkerEntry[] {
		return this.cache.sortedEntries();
	}

	/** Queue a note whose content may have changed for single-note revalidation. */
	onFileModified(path: string): void {
		if (path) this.dirtyContent.add(path);
	}

	/** Track a newly created note and keep the known vault file count current. */
	onFileCreated(path: string): void {
		if (!path) return;
		this.dirtyContent.add(path);
		if (this.fileCount >= 0) this.fileCount++;
	}

	/**
	 * Drop a deleted note. Returns true when it was visible in the tree so
	 * callers only re-render when the vault view actually changed.
	 */
	removePath(path: string): boolean {
		const entry = this.cache.get(path);
		const visible = Boolean(entry && entry.scan.total > 0);
		this.cache.remove(path);
		this.dirtyContent.delete(path);
		this.pendingTags.delete(path);
		if (this.fileCount > 0) this.fileCount--;
		return visible;
	}

	/**
	 * Move a cached note to its new path without rescanning its content.
	 * Returns true when the renamed entry had markers (its path/folder row
	 * changed, so views need to refresh).
	 */
	renamePath(oldPath: string, newPath: string): boolean {
		if (!oldPath || !newPath || oldPath === newPath) return false;
		const entry = this.cache.get(oldPath);
		const visible = Boolean(entry && entry.scan.total > 0);
		const hadDirty = this.dirtyContent.delete(oldPath);
		const hadPending = this.pendingTags.delete(oldPath);
		this.dirtyContent.delete(newPath);
		this.pendingTags.delete(newPath);
		this.cache.remove(oldPath);
		if (entry) this.cache.set({ ...entry, path: newPath });
		if (hadDirty) this.dirtyContent.add(newPath);
		if (hadPending) this.pendingTags.add(newPath);
		return visible;
	}

	/**
	 * Reconcile one cached note's tags with the metadata cache. This never
	 * touches marker scans: tags only affect filters and facets. Returns true
	 * when a visible (marker-bearing) entry changed.
	 */
	syncTagsForPath(path: string): boolean {
		if (this.destroyed) return false;
		const entry = this.cache.get(path);
		if (!entry) return false;
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return false;
		const metadata = this.app.metadataCache.getFileCache(file);
		if (!metadata) {
			this.pendingTags.add(path);
			return false;
		}
		this.pendingTags.delete(path);
		const changed = this.cache.updateTags(
			path,
			getAllTags(metadata) ?? []
		);
		return changed && entry.scan.total > 0;
	}

	/**
	 * Retry tag reads for cached notes that were scanned before their metadata
	 * resolved. Only these pending paths are touched; returns true when a
	 * visible entry's tags changed.
	 */
	syncPendingTags(): boolean {
		if (this.destroyed || this.pendingTags.size === 0) return false;
		let visibleChanged = false;
		for (const path of Array.from(this.pendingTags)) {
			const entry = this.cache.get(path);
			if (!entry) {
				this.pendingTags.delete(path);
				continue;
			}
			const file = this.app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) {
				this.pendingTags.delete(path);
				continue;
			}
			const metadata = this.app.metadataCache.getFileCache(file);
			if (!metadata) continue;
			this.pendingTags.delete(path);
			if (
				this.cache.updateTags(path, getAllTags(metadata) ?? []) &&
				entry.scan.total > 0
			) {
				visibleChanged = true;
			}
		}
		return visibleChanged;
	}

	clear(): void {
		this.cache.clear();
		this.dirtyContent.clear();
		this.pendingTags.clear();
	}

	/** Drop all cached results and rescan the whole vault. */
	refresh(force = false): void {
		if (force) {
			this.cache.clear();
			this.dirtyContent.clear();
			this.pendingTags.clear();
			this.generation++;
			this.scanning = false;
		}
		void this.ensureIndexed();
	}

	/** Stop an in-flight scan; already scanned files stay cached. */
	cancel(): void {
		if (!this.scanning) return;
		this.generation++;
		this.scanning = false;
	}

	destroy(): void {
		this.destroyed = true;
		this.generation++;
		this.scanning = false;
	}

	/**
	 * Scan missing or matcher-stale notes (bulk, with progress) and revalidate
	 * dirty cached notes one by one (silent, update only on marker change).
	 */
	async ensureIndexed(): Promise<void> {
		if (this.destroyed || this.scanning) return;
		const token = ++this.generation;
		this.scanning = true;
		try {
			let bulkState: { done: number; total: number } | null = null;
			let incrementalChanged = false;
			while (this.generation === token && !this.destroyed) {
				const compiled = this.plugin.runtime.compiled;
				if (!compiled || !compiled.entries.length) {
					this.cache.clear();
					this.dirtyContent.clear();
					this.pendingTags.clear();
					this.callbacks.onProgress(0, 0, true);
					break;
				}
				const files = this.app.vault.getMarkdownFiles();
				this.fileCount = files.length;
				const fileByPath = new Map(files.map((file) => [file.path, file]));
				const vaultPaths = Array.from(fileByPath.keys()).sort((a, b) =>
					a.localeCompare(b)
				);
				const vaultPathSet = new Set(vaultPaths);
				for (const path of Array.from(this.dirtyContent)) {
					if (!vaultPathSet.has(path)) this.dirtyContent.delete(path);
				}
				for (const path of Array.from(this.pendingTags)) {
					if (!vaultPathSet.has(path)) this.pendingTags.delete(path);
				}

				const plan = planVaultRescan(
					this.cache,
					vaultPaths,
					this.dirtyContent,
					compiled
				);
				for (const path of plan.removePaths) {
					const entry = this.cache.get(path);
					if (entry && entry.scan.total > 0) incrementalChanged = true;
					this.cache.remove(path);
					this.dirtyContent.delete(path);
					this.pendingTags.delete(path);
				}

				const bulkPaths: string[] = [];
				const revalidatePaths: string[] = [];
				for (const path of plan.scanPaths) {
					const entry = this.cache.get(path);
					if (!entry || entry.compiled !== compiled) {
						bulkPaths.push(path);
					} else {
						revalidatePaths.push(path);
					}
				}

				if (revalidatePaths.length > 0) {
					const changed = await this.revalidatePaths(
						revalidatePaths,
						fileByPath,
						compiled,
						token
					);
					if (this.generation !== token || this.destroyed) return;
					if (changed) incrementalChanged = true;
				}
				if (bulkPaths.length > 0) {
					const state = await this.scanBulkPaths(
						bulkPaths,
						fileByPath,
						compiled,
						token
					);
					if (this.generation !== token || this.destroyed) return;
					bulkState = state;
				}

				if (this.dirtyContent.size > 0) continue;
				if (this.plugin.runtime.compiled !== compiled) continue;
				if (bulkState) {
					this.callbacks.onProgress(
						bulkState.done,
						bulkState.total,
						true
					);
				} else if (incrementalChanged) {
					this.callbacks.onDataChanged();
				}
				break;
			}
		} finally {
			if (this.generation === token) this.scanning = false;
		}
	}

	private async scanBulkPaths(
		paths: string[],
		fileByPath: Map<string, TFile>,
		compiled: CompiledMatcher,
		token: number
	): Promise<{ done: number; total: number }> {
		const total = paths.length;
		let done = 0;
		let sliceStart = Date.now();
		this.callbacks.onProgress(0, total, false);
		for (const path of paths) {
			if (this.generation !== token || this.destroyed) {
				return { done, total };
			}
			// Clear the dirty flag before reading; changes arriving while
			// this file is read re-mark it for a follow-up pass.
			this.dirtyContent.delete(path);
			const file = fileByPath.get(path);
			if (file) {
				try {
					const text = await this.readText(file);
					if (this.generation !== token || this.destroyed) {
						return { done, total };
					}
					const scan = collectMarkersFromText(text, compiled);
					this.cache.set({
						path,
						compiled,
						scan,
						tags: this.readTagsForFile(file, path),
					});
				} catch (error) {
					if (this.generation !== token || this.destroyed) {
						return { done, total };
					}
					console.error(
						'Marker Highlighter: failed to scan vault note',
						error
					);
				}
			}
			done++;
			if (Date.now() - sliceStart >= SLICE_BUDGET_MS) {
				this.callbacks.onProgress(done, total, false);
				await this.yieldToMain();
				sliceStart = Date.now();
			} else if (done % 20 === 0) {
				this.callbacks.onProgress(done, total, false);
			}
		}
		return { done, total };
	}

	private async revalidatePaths(
		paths: string[],
		fileByPath: Map<string, TFile>,
		compiled: CompiledMatcher,
		token: number
	): Promise<boolean> {
		let changed = false;
		let sliceStart = Date.now();
		for (const path of paths) {
			if (this.generation !== token || this.destroyed) return changed;
			this.dirtyContent.delete(path);
			const file = fileByPath.get(path);
			if (!file) continue;
			try {
				const text = await this.readText(file);
				if (this.generation !== token || this.destroyed) {
					// Cancelled mid-read: keep the path queued for the next pass so
					// the cached entry is never left stale.
					this.dirtyContent.add(path);
					return changed;
				}
				const entry = this.cache.get(path);
				// A delete/rename may have removed the entry while reading.
				if (!entry) continue;
				const scan = collectMarkersFromText(text, compiled);
				if (!vaultScansEqual(entry.scan, scan)) {
					this.cache.set({
						path,
						compiled,
						scan,
						tags: this.readTagsForFile(file, path),
					});
					changed = true;
				}
			} catch (error) {
				if (this.generation !== token || this.destroyed) {
					this.dirtyContent.add(path);
					return changed;
				}
				console.error(
					'Marker Highlighter: failed to scan vault note',
					error
				);
			}
			if (Date.now() - sliceStart >= SLICE_BUDGET_MS) {
				await this.yieldToMain();
				sliceStart = Date.now();
			}
		}
		return changed;
	}

	private async readText(file: TFile): Promise<string> {
		// Prefer an open editor buffer so unsaved edits match the note scope.
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.file?.path === file.path) {
				const data = view.getViewData();
				if (typeof data === 'string') return data;
			}
		}
		return this.app.vault.cachedRead(file);
	}

	private readTagsForFile(file: TFile, path: string): string[] {
		const metadata = this.app.metadataCache.getFileCache(file);
		if (!metadata) {
			this.pendingTags.add(path);
			return [];
		}
		this.pendingTags.delete(path);
		return normalizeVaultTags(getAllTags(metadata) ?? []);
	}

	private yieldToMain(): Promise<void> {
		return new Promise((resolve) => {
			window.setTimeout(resolve, 0);
		});
	}
}
