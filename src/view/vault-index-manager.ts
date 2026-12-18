import type { EventRef } from 'obsidian';
import {
	VAULT_INDEX_IDLE_TIMEOUT_MS,
	VaultIndexLifecycle,
} from '../core/vault-index-lifecycle';
import type { VaultMarkerEntry } from '../core/vault-index';
import type MarkerHighlighterPlugin from '../main';
import { VaultMarkerIndexer } from './vault-marker-indexer';

export type VaultProgressListener = (
	done: number,
	total: number,
	finished: boolean
) => void;

interface VaultScanState {
	done: number;
	total: number;
	finished: boolean;
}

/**
 * Plugin-owned vault index shared by every Marker Tree view.
 *
 * Nothing is allocated until a view actually enters the Vault scope for the
 * first time. The indexer then lives across view closes so reopening the
 * sidebar reuses the cache, and is released after 30 minutes with no open
 * Marker Tree view. While alive, its own listeners keep the cache dirty from
 * vault and metadata events without starting background scans.
 */
export class VaultIndexManager {
	private indexer: VaultMarkerIndexer | null = null;
	private readonly lifecycle: VaultIndexLifecycle;
	private readonly listeners = new Set<VaultProgressListener>();
	private readonly openViews = new Set<object>();
	private readonly vaultConsumers = new Set<object>();
	private eventCleanups: Array<() => void> = [];
	private progress: VaultScanState | null = null;
	private disposed = false;

	constructor(private plugin: MarkerHighlighterPlugin) {
		this.lifecycle = new VaultIndexLifecycle({
			idleMs: VAULT_INDEX_IDLE_TIMEOUT_MS,
			timer: {
				schedule: (callback, delayMs) =>
					window.setTimeout(callback, delayMs),
				cancel: (handle) => window.clearTimeout(handle as number),
			},
			onExpire: () => this.disposeIndexer(),
		});
	}

	/** Track an open Marker Tree view; the idle timer only runs with none open. */
	attachView(view: object): void {
		if (this.disposed || this.openViews.has(view)) return;
		this.openViews.add(view);
		this.lifecycle.attachView(view);
	}

	detachView(view: object): void {
		if (!this.openViews.delete(view)) return;
		this.releaseVault(view);
		this.lifecycle.detachView(view);
		if (!this.disposed && this.openViews.size === 0) {
			this.indexer?.cancel();
		}
	}

	/** Mark a view as displaying Vault scope, creating the index on first use. */
	useVault(view: object): void {
		if (this.disposed) return;
		this.ensureIndexer();
		this.vaultConsumers.add(view);
	}

	/** Stop requesting scans for a view; pauses the scan when nobody needs it. */
	releaseVault(view: object): void {
		const wasConsumer = this.vaultConsumers.delete(view);
		if (wasConsumer && this.vaultConsumers.size === 0) {
			this.indexer?.cancel();
		}
	}

	subscribeProgress(listener: VaultProgressListener): () => void {
		if (this.disposed) return () => {};
		this.listeners.add(listener);
		if (this.progress) {
			const { done, total, finished } = this.progress;
			listener(done, total, finished);
		}
		return () => {
			this.listeners.delete(listener);
		};
	}

	getEntries(): VaultMarkerEntry[] {
		return this.indexer?.getEntries() ?? [];
	}

	get vaultFileCount(): number {
		return this.indexer?.vaultFileCount ?? -1;
	}

	ensureIndexed(): Promise<void> {
		const indexer = this.ensureIndexer();
		return indexer ? indexer.ensureIndexed() : Promise.resolve();
	}

	refresh(force = false): void {
		this.indexer?.refresh(force);
	}

	cancel(): void {
		this.indexer?.cancel();
	}

	clear(): void {
		this.indexer?.clear();
	}

	/** Release the index and listeners, e.g. when the plugin unloads. */
	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.lifecycle.shutdown();
		this.disposeIndexer();
		this.listeners.clear();
		this.openViews.clear();
		this.vaultConsumers.clear();
	}

	private ensureIndexer(): VaultMarkerIndexer | null {
		if (this.disposed) return null;
		if (this.indexer) return this.indexer;
		this.indexer = new VaultMarkerIndexer(this.plugin, {
			onProgress: (done, total, finished) =>
				this.handleProgress(done, total, finished),
		});
		this.lifecycle.markIndexCreated();
		this.registerMaintenanceEvents();
		return this.indexer;
	}

	private handleProgress(
		done: number,
		total: number,
		finished: boolean
	): void {
		if (this.disposed || !this.indexer) return;
		this.progress = { done, total, finished };
		for (const listener of Array.from(this.listeners)) {
			listener(done, total, finished);
		}
	}

	private disposeIndexer(): void {
		for (const cleanup of this.eventCleanups) cleanup();
		this.eventCleanups = [];
		const indexer = this.indexer;
		this.indexer = null;
		this.progress = null;
		if (indexer) indexer.destroy();
		this.lifecycle.markIndexDisposed();
	}

	private isMarkdownPath(path: string): boolean {
		return (path || '').toLowerCase().endsWith('.md');
	}

	/** Keep the alive cache dirty from vault/metadata events; never scans. */
	private registerMaintenanceEvents(): void {
		if (this.eventCleanups.length > 0) return;
		const { workspace, vault, metadataCache } = this.plugin.app;

		const editorChange: EventRef = workspace.on('editor-change', () => {
			const file = this.plugin.getCurrentMarkdownView()?.file;
			if (file) this.indexer?.markDirty(file.path);
		});
		this.eventCleanups.push(() => workspace.offref(editorChange));

		const modify: EventRef = vault.on('modify', (file) => {
			if (!this.isMarkdownPath(file.path)) return;
			this.indexer?.markDirty(file.path);
		});
		this.eventCleanups.push(() => vault.offref(modify));

		const create: EventRef = vault.on('create', (file) => {
			if (!this.isMarkdownPath(file.path)) return;
			this.indexer?.markDirty(file.path);
		});
		this.eventCleanups.push(() => vault.offref(create));

		const remove: EventRef = vault.on('delete', (file) => {
			if (!this.isMarkdownPath(file.path)) return;
			this.indexer?.removePath(file.path);
		});
		this.eventCleanups.push(() => vault.offref(remove));

		const rename: EventRef = vault.on('rename', (file, oldPath) => {
			if (!this.isMarkdownPath(file.path) && !this.isMarkdownPath(oldPath)) {
				return;
			}
			this.indexer?.renamePath(oldPath, file.path);
		});
		this.eventCleanups.push(() => vault.offref(rename));

		const metadataChanged: EventRef = metadataCache.on('changed', (file) => {
			if (!this.isMarkdownPath(file.path)) return;
			this.indexer?.markDirty(file.path);
		});
		this.eventCleanups.push(() => metadataCache.offref(metadataChanged));

		const metadataResolved: EventRef = metadataCache.on('resolved', () => {
			this.indexer?.markAllDirty();
		});
		this.eventCleanups.push(() => metadataCache.offref(metadataResolved));
	}
}
