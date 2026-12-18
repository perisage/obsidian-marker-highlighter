import { MarkdownView, getAllTags } from 'obsidian';
import type { TFile } from 'obsidian';
import { collectMarkersFromText } from '../core/collect';
import {
	VaultScanCache,
	normalizeVaultTags,
	planVaultRescan,
} from '../core/vault-index';
import type { VaultMarkerEntry } from '../core/vault-index';
import type MarkerHighlighterPlugin from '../main';

export interface VaultIndexerCallbacks {
	/** Called while scanning and once when a scan pass finishes. */
	onProgress(done: number, total: number, finished: boolean): void;
}

const SLICE_BUDGET_MS = 8;

/**
 * On-demand, time-sliced vault scanner backing the Marker Tree's Vault scope.
 * Files are read in small batches with cachedRead, yielding to the UI thread
 * between slices. Results are cached per path until invalidated by vault or
 * metadata changes; switching scopes cancels an in-flight scan without
 * discarding files already scanned.
 */
export class VaultMarkerIndexer {
	private cache = new VaultScanCache();
	private dirty = new Set<string>();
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

	markDirty(path: string): void {
		if (path) this.dirty.add(path);
	}

	markAllDirty(): void {
		for (const path of this.cache.keys()) this.dirty.add(path);
	}

	removePath(path: string): void {
		this.cache.remove(path);
		this.dirty.delete(path);
	}

	renamePath(oldPath: string, newPath: string): void {
		this.cache.remove(oldPath);
		this.dirty.delete(oldPath);
		if (newPath) this.dirty.add(newPath);
	}

	clear(): void {
		this.cache.clear();
		this.dirty.clear();
	}

	/** Drop all cached results and rescan the whole vault. */
	refresh(force = false): void {
		if (force) {
			this.cache.clear();
			this.dirty.clear();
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

	/** Scan missing, stale or dirty files; no-op while a scan is running. */
	async ensureIndexed(): Promise<void> {
		if (this.destroyed || this.scanning) return;
		const token = ++this.generation;
		this.scanning = true;
		try {
			while (this.generation === token && !this.destroyed) {
				const compiled = this.plugin.runtime.compiled;
				if (!compiled || !compiled.entries.length) {
					this.cache.clear();
					this.dirty.clear();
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
				for (const path of Array.from(this.dirty)) {
					if (!vaultPathSet.has(path)) this.dirty.delete(path);
				}
				const plan = planVaultRescan(
					this.cache,
					vaultPaths,
					this.dirty,
					compiled
				);
				for (const path of plan.removePaths) this.cache.remove(path);

				const total = plan.scanPaths.length;
				if (total === 0) {
					this.callbacks.onProgress(0, 0, true);
					break;
				}

				let done = 0;
				let sliceStart = Date.now();
				this.callbacks.onProgress(0, total, false);
				for (const path of plan.scanPaths) {
					if (this.generation !== token || this.destroyed) return;
					// Clear the dirty flag before reading; changes arriving while
					// this file is read re-mark it for a follow-up pass.
					this.dirty.delete(path);
					const file = fileByPath.get(path);
					if (file) {
						try {
							const text = await this.readText(file);
							if (this.generation !== token || this.destroyed) return;
							const scan = collectMarkersFromText(text, compiled);
							const tags = this.readTags(file);
							this.cache.set({ path, compiled, scan, tags });
						} catch (error) {
							if (this.generation !== token || this.destroyed) return;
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
				if (this.generation !== token || this.destroyed) return;
				if (this.dirty.size > 0) continue;
				// Marker settings changed mid-scan: loop with the new matcher.
				if (this.plugin.runtime.compiled !== compiled) continue;
				this.callbacks.onProgress(done, total, true);
				break;
			}
		} finally {
			if (this.generation === token) this.scanning = false;
		}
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

	private readTags(file: TFile): string[] {
		const cache = this.app.metadataCache.getFileCache(file);
		return normalizeVaultTags(cache ? getAllTags(cache) ?? [] : []);
	}

	private yieldToMain(): Promise<void> {
		return new Promise((resolve) => {
			window.setTimeout(resolve, 0);
		});
	}
}
