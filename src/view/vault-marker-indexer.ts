import { MarkdownView, TFile, getAllTags } from 'obsidian';
import { collectMarkersFromText } from '../core/collect';
import { compileExclusions, type CompiledExclusions } from '../core/exclusions';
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

interface ReconcileResult {
	complete: boolean;
	changed: boolean;
	progress: { done: number; total: number } | null;
}

interface DirtyFlushResult {
	changed: boolean;
	cancelled: boolean;
	retryAll: boolean;
}

const SLICE_BUDGET_MS = 8;

/**
 * On-demand, time-sliced vault scanner backing the Marker Tree's Vault scope.
 * Files are read in small batches with cachedRead, yielding to the UI thread
 * between slices. Results are cached per path and content changes never
 * invalidate blindly: the changed note is rescanned alone and its cache entry
 * is replaced (and views notified) only when its marker result actually
 * differs from the cached scan.
 *
 * Once the cache has been reconciled against the vault for the current
 * matcher (`reconciledCompiled`), edits only process queued dirty paths and
 * never enumerate or sort the vault again. Full reconciliation runs on first
 * use, matcher changes, forced refreshes, or when a structural event happens
 * while a reconciliation pass is in flight.
 */
export class VaultMarkerIndexer {
	private cache = new VaultScanCache();
	/** Paths whose content may have changed and needs a marker comparison. */
	private dirtyContent = new Set<string>();
	/** Cached paths whose tags were read before metadata was available. */
	private pendingTags = new Set<string>();
	/** Matcher under which the cache is known to cover every vault note. */
	private reconciledCompiled: CompiledMatcher | null = null;
	/** Exclusion signature under which the cache is known to cover every non-excluded note. */
	private reconciledExclusions: string | null = null;
	/** Bumped by vault create/delete/rename to invalidate in-flight snapshots. */
	private structureRevision = 0;
	/** Dirty path currently being read, so a rename can requeue its new path. */
	private inFlightPath: string | null = null;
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

	getEntries(): readonly VaultMarkerEntry[] {
		return this.cache.sortedEntries();
	}

	/** Exclusion rules currently in effect (statistics exclusions skip caching). */
	private currentExclusions(): { compiled: CompiledExclusions; signature: string } {
		const runtime = this.plugin.exclusionRuntime;
		if (runtime) return runtime;
		return {
			compiled: compileExclusions(null),
			signature: '[]',
		};
	}

	private isStatsExcluded(path: string): boolean {
		return this.currentExclusions().compiled.test(path).skipStats;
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
		this.structureRevision++;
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
		this.structureRevision++;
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
		const wasInFlight = this.inFlightPath === oldPath;
		this.dirtyContent.delete(newPath);
		this.pendingTags.delete(newPath);
		this.cache.remove(oldPath);
		const excludedAfter = this.isStatsExcluded(newPath);
		if (excludedAfter) {
			this.structureRevision++;
			return visible;
		}
		if (entry) {
			this.cache.set({ ...entry, path: newPath });
		}
		if (hadDirty || wasInFlight || !entry) this.dirtyContent.add(newPath);
		if (hadPending) this.pendingTags.add(newPath);
		this.structureRevision++;
		return visible;
	}

	/**
	 * Reconcile one cached note's tags with the metadata cache. This never
	 * touches marker scans: tags only affect filters and facets. Returns true
	 * when a visible (marker-bearing) entry changed.
	 */
	syncTagsForPath(path: string): boolean {
		if (this.destroyed || this.isStatsExcluded(path)) return false;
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
		this.reconciledCompiled = null;
		this.reconciledExclusions = null;
	}

	/** Drop all cached results and rescan the whole vault. */
	refresh(force = false): void {
		if (force) {
			this.clear();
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
		this.reconciledCompiled = null;
		this.reconciledExclusions = null;
		this.generation++;
		this.scanning = false;
	}

	/**
	 * Reconcile the cache with the vault until it is complete for the current
	 * matcher, then flush queued dirty notes through the path-only fast path.
	 */
	async ensureIndexed(): Promise<void> {
		if (this.destroyed || this.scanning) return;
		const token = ++this.generation;
		this.scanning = true;
		try {
			let pendingDataChanged = false;
			let deferredProgress: { done: number; total: number } | null = null;
			while (this.generation === token && !this.destroyed) {
				const compiled = this.plugin.runtime.compiled;
				const { signature: exclusionSignature } = this.currentExclusions();
				if (!compiled || !compiled.entries.length) {
					this.cache.clear();
					this.dirtyContent.clear();
					this.pendingTags.clear();
					this.reconciledCompiled = null;
					this.reconciledExclusions = null;
					deferredProgress = null;
					pendingDataChanged = false;
					this.callbacks.onProgress(0, 0, true);
					break;
				}

				if (this.reconciledCompiled !== compiled) {
					const result = await this.reconcileAll(compiled, token);
					if (this.generation !== token || this.destroyed) return;
					if (this.plugin.runtime.compiled !== compiled) continue;
					if (!result.complete) continue;
					this.reconciledCompiled = compiled;
					this.reconciledExclusions = exclusionSignature;
					if (result.progress) {
						deferredProgress = result.progress;
					} else if (result.changed) {
						pendingDataChanged = true;
					}
					if (this.dirtyContent.size > 0) continue;
					break;
				}

				if (this.reconciledExclusions !== exclusionSignature) {
					const result = await this.reconcileExclusions(compiled, token);
					if (this.generation !== token || this.destroyed) return;
					if (this.plugin.runtime.compiled !== compiled) continue;
					if (this.currentExclusions().signature !== exclusionSignature) continue;
					if (!result.complete) continue;
					this.reconciledExclusions = exclusionSignature;
					if (result.changed) pendingDataChanged = true;
					if (result.progress) deferredProgress = result.progress;
					if (this.dirtyContent.size > 0) continue;
					break;
				}

				if (this.dirtyContent.size === 0) break;
				const flush = await this.flushDirty(compiled, token);
				if (this.generation !== token || this.destroyed) return;
				if (this.plugin.runtime.compiled !== compiled) {
					if (flush.changed) pendingDataChanged = true;
					continue;
				}
				if (flush.retryAll) {
					if (flush.changed) pendingDataChanged = true;
					this.reconciledCompiled = null;
					continue;
				}
				if (flush.changed) pendingDataChanged = true;
				if (this.dirtyContent.size > 0) continue;
				break;
			}

			if (this.destroyed || this.generation !== token) return;
			if (deferredProgress) {
				this.callbacks.onProgress(
					deferredProgress.done,
					deferredProgress.total,
					true
				);
			} else if (pendingDataChanged) {
				this.callbacks.onDataChanged();
			}
		} finally {
			if (this.generation === token) this.scanning = false;
		}
	}

	/**
	 * Cold path: enumerate the vault once, remove vanished entries, scan
	 * missing or matcher-stale notes with progress and revalidate queued dirty
	 * entries. Repeats if a structural event changes the vault mid-pass.
	 */
	private async reconcileAll(
		compiled: CompiledMatcher,
		token: number
	): Promise<ReconcileResult> {
		let incrementalChanged = false;
		let progress: { done: number; total: number } | null = null;

		while (this.generation === token && !this.destroyed) {
			const revision = this.structureRevision;
			const exclusionSignature = this.currentExclusions().signature;
			const files = this.app.vault.getMarkdownFiles();
			this.fileCount = files.length;
			const vaultPaths = files
				.map((file) => file.path)
				.sort((a, b) => a.localeCompare(b));
			const vaultPathSet = new Set(vaultPaths);

			for (const path of Array.from(this.dirtyContent)) {
				if (!vaultPathSet.has(path)) this.dirtyContent.delete(path);
			}
			for (const path of Array.from(this.pendingTags)) {
				if (!vaultPathSet.has(path)) this.pendingTags.delete(path);
			}
			// Notes excluded from statistics do not live in the cache at all.
			const scannablePaths = vaultPaths.filter((path) => {
				if (!this.isStatsExcluded(path)) return true;
				const entry = this.cache.get(path);
				if (entry && entry.scan.total > 0) incrementalChanged = true;
				this.cache.remove(path);
				this.dirtyContent.delete(path);
				this.pendingTags.delete(path);
				return false;
			});

			const plan = planVaultRescan(
				this.cache,
				scannablePaths,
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
				if (this.isStatsExcluded(path)) continue;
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
					compiled,
					token
				);
				if (this.generation !== token || this.destroyed) {
					return {
						complete: false,
						changed: incrementalChanged || changed,
						progress,
					};
				}
				if (changed) incrementalChanged = true;
				if (this.structureRevision !== revision) continue;
				if (this.plugin.runtime.compiled !== compiled) {
					return {
						complete: false,
						changed: incrementalChanged,
						progress,
					};
				}
				if (this.currentExclusions().signature !== exclusionSignature) {
					return {
						complete: false,
						changed: incrementalChanged,
						progress,
					};
				}
			}

			if (bulkPaths.length > 0) {
				const state = await this.scanBulkPaths(
					bulkPaths,
					compiled,
					token
				);
				if (this.generation !== token || this.destroyed) {
					return {
						complete: false,
						changed: incrementalChanged,
						progress,
					};
				}
				progress = { done: state.done, total: state.total };
				if (this.structureRevision !== revision) continue;
				if (this.plugin.runtime.compiled !== compiled) {
					return {
						complete: false,
						changed: incrementalChanged,
						progress,
					};
				}
				if (this.currentExclusions().signature !== exclusionSignature) {
					return {
						complete: false,
						changed: incrementalChanged,
						progress,
					};
				}
				return { complete: true, changed: incrementalChanged, progress };
			}

			return { complete: true, changed: incrementalChanged, progress };
		}

		return { complete: false, changed: incrementalChanged, progress };
	}

	/**
	 * Exclusion rules changed: drop cached notes that became excluded and
	 * scan notes that are newly included, without rescanning untouched
	 * entries. Reuses the incremental dirty flush when only removals or
	 * already-cached-included paths are involved; newly included paths are
	 * discovered through the vault path list and queued as dirty.
	 */
	private async reconcileExclusions(
		compiled: CompiledMatcher,
		token: number
	): Promise<ReconcileResult> {
		const { signature } = this.currentExclusions();
		let changed = false;
		// Drop cached notes excluded by the new rules.
		for (const entry of this.cache.sortedEntries()) {
			if (this.isStatsExcluded(entry.path)) {
				if (entry.scan.total > 0) changed = true;
				this.cache.remove(entry.path);
				this.dirtyContent.delete(entry.path);
				this.pendingTags.delete(entry.path);
			}
		}
		// Queue notes that may now be included again (only cached notes were
		// tracked before; use the structural list to find missing ones).
		const files = this.app.vault.getMarkdownFiles();
		for (const file of files) {
			if (this.isStatsExcluded(file.path)) continue;
			if (!this.cache.has(file.path)) this.dirtyContent.add(file.path);
		}
		if (this.dirtyContent.size > 0) {
			const flush = await this.flushDirty(compiled, token);
			if (this.generation !== token || this.destroyed) {
				return { complete: false, changed: changed || flush.changed, progress: null };
			}
			if (flush.changed) changed = true;
			if (this.currentExclusions().signature !== signature) {
				return { complete: false, changed, progress: null };
			}
			if (flush.retryAll) {
				return { complete: false, changed, progress: null };
			}
			if (this.dirtyContent.size > 0 && !flush.cancelled) {
				return { complete: false, changed, progress: null };
			}
		}
		return { complete: true, changed, progress: null };
	}

	/**
	 * Hot path: handle queued dirty notes only. Never enumerates or sorts the
	 * vault; each path is resolved directly and read at most once.
	 */
	private async flushDirty(
		compiled: CompiledMatcher,
		token: number
	): Promise<DirtyFlushResult> {
		let changed = false;
		let sliceStart = Date.now();
		let openTexts: ReadonlyMap<string, string> | null = null;

		while (this.generation === token && !this.destroyed) {
			const path = this.nextDirtyPath();
			if (path === null) break;
			this.dirtyContent.delete(path);

			if (this.isStatsExcluded(path)) {
				const excludedEntry = this.cache.get(path);
				if (excludedEntry) {
					this.cache.remove(path);
					if (excludedEntry.scan.total > 0) changed = true;
				}
				this.pendingTags.delete(path);
				continue;
			}

			const file = this.resolveMarkdownFile(path);
			if (!file) {
				const entry = this.cache.get(path);
				const visible = Boolean(entry && entry.scan.total > 0);
				this.cache.remove(path);
				this.pendingTags.delete(path);
				if (visible) changed = true;
				continue;
			}

			const entryBefore = this.cache.get(path);
			this.inFlightPath = path;
			try {
				const text = await this.readText(
					file,
					openTexts ??
						(openTexts = this.collectOpenTextSnapshot())
				);
				if (this.generation !== token || this.destroyed) {
					this.dirtyContent.add(path);
					return { changed, cancelled: true, retryAll: false };
				}
				if (this.plugin.runtime.compiled !== compiled) {
					this.dirtyContent.add(path);
					return { changed, cancelled: false, retryAll: true };
				}
				const current = this.cache.get(path);
				if (entryBefore) {
					if (current !== entryBefore) continue;
					const scan = collectMarkersFromText(text, compiled);
					const scanChanged = !vaultScansEqual(entryBefore.scan, scan);
					if (entryBefore.compiled !== compiled || scanChanged) {
						this.cache.set({
							path,
							compiled,
							scan,
							tags: this.readTagsForFile(file, path),
						});
						if (scanChanged) changed = true;
					}
				} else if (!current) {
					// A newly created note (or an entry dropped while reading):
					// only cache it when the path is still live afterwards.
					const live = this.resolveMarkdownFile(path);
					if (live) {
						const scan = collectMarkersFromText(text, compiled);
						this.cache.set({
							path,
							compiled,
							scan,
							tags: this.readTagsForFile(live, path),
						});
						if (scan.total > 0) changed = true;
					}
				}
			} catch (error) {
				if (this.generation !== token || this.destroyed) {
					this.dirtyContent.add(path);
					return { changed, cancelled: true, retryAll: false };
				}
				console.error(
					'Marker Highlighter: failed to scan vault note',
					error
				);
			} finally {
				if (this.inFlightPath === path) this.inFlightPath = null;
			}

			if (Date.now() - sliceStart >= SLICE_BUDGET_MS) {
				await this.yieldToMain();
				sliceStart = Date.now();
			}
		}

		return { changed, cancelled: false, retryAll: false };
	}

	private nextDirtyPath(): string | null {
		for (const path of this.dirtyContent) return path;
		return null;
	}

	private resolveMarkdownFile(path: string): TFile | null {
		if (!path.toLowerCase().endsWith('.md')) return null;
		const file = this.app.vault.getAbstractFileByPath(path);
		return file instanceof TFile ? file : null;
	}

	private async scanBulkPaths(
		paths: string[],
		compiled: CompiledMatcher,
		token: number
	): Promise<{ done: number; total: number }> {
		const total = paths.length;
		let done = 0;
		let sliceStart = Date.now();
		let openTexts: ReadonlyMap<string, string> | null = null;
		this.callbacks.onProgress(0, total, false);
		for (const path of paths) {
			if (this.generation !== token || this.destroyed) {
				return { done, total };
			}
			// Clear the dirty flag before reading; changes arriving while
			// this file is read re-mark it for a follow-up pass.
			this.dirtyContent.delete(path);
			const file = this.resolveMarkdownFile(path);
			if (file) {
				try {
					const text = await this.readText(
						file,
						openTexts ??
							(openTexts = this.collectOpenTextSnapshot())
					);
					if (this.generation !== token || this.destroyed) {
						return { done, total };
					}
					// A delete/rename during the read must not write a stale
					// snapshot back; the revision check retries reconciliation.
					const live = this.resolveMarkdownFile(path);
					if (live) {
						const scan = collectMarkersFromText(text, compiled);
						this.cache.set({
							path,
							compiled,
							scan,
							tags: this.readTagsForFile(live, path),
						});
					}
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
		compiled: CompiledMatcher,
		token: number
	): Promise<boolean> {
		let changed = false;
		let sliceStart = Date.now();
		let openTexts: ReadonlyMap<string, string> | null = null;
		for (const path of paths) {
			if (this.generation !== token || this.destroyed) return changed;
			this.dirtyContent.delete(path);
			const file = this.resolveMarkdownFile(path);
			if (!file) continue;
			this.inFlightPath = path;
			try {
				const text = await this.readText(
					file,
					openTexts ??
						(openTexts = this.collectOpenTextSnapshot())
				);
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
			} finally {
				if (this.inFlightPath === path) this.inFlightPath = null;
			}
			if (Date.now() - sliceStart >= SLICE_BUDGET_MS) {
				await this.yieldToMain();
				sliceStart = Date.now();
			}
		}
		return changed;
	}

	/**
	 * Snapshot open editor buffers once per read pass so unsaved edits match
	 * the note scope without enumerating leaves for every file.
	 */
	private collectOpenTextSnapshot(): Map<string, string> {
		const open = new Map<string, string>();
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView)) continue;
			const path = view.file?.path;
			if (!path || open.has(path)) continue;
			const data = view.getViewData();
			if (typeof data === 'string') open.set(path, data);
		}
		return open;
	}

	private async readText(
		file: TFile,
		openTexts: ReadonlyMap<string, string>
	): Promise<string> {
		// Prefer an open editor buffer so unsaved edits match the note scope.
		const open = openTexts.get(file.path);
		if (open !== undefined) return open;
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
