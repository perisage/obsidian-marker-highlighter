import { MarkdownView, Plugin, type WorkspaceLeaf } from 'obsidian';
import { MARKER_TREE_ICON, VIEW_TYPE_MARKER_TREE } from './core/constants';
import { DebouncedSaver } from './core/debounced-save';
import {
	compileExclusions,
	exclusionsSignature,
	normalizeExclusions,
} from './core/exclusions';
import { buildMatcher } from './core/keyword';
import { ensureUniqueMarkerNames } from './core/markers';
import {
	defaultItems,
	defaultPresetSignature,
	presetsDifferFromDefaults,
} from './core/presets';
import { normalizeItem } from './core/style';
import {
	isViewInLeaves,
	nextRememberedMarkdownView,
} from './core/ui-state';
import type {
	ExclusionRuntime,
	HighlightRuntime,
	MarkerHighlighterSettings,
	MarkerItem,
} from './core/types';
import { buildEditorExtension, refreshEffect } from './editor/codemirror';
import { registerMarkerCommands } from './editor/marker-commands';
import { decorateReadingView } from './editor/reading-view';
import { refreshLocale, t } from './i18n';
import { MarkerTreeView } from './view/marker-tree-view';
import { VaultIndexManager } from './view/vault-index-manager';
import { MarkerHighlighterSettingTab } from './settings/tab';

interface SavedData {
	items?: unknown;
	treeDismissed?: unknown;
	treeMode?: unknown;
	treeTypeOrder?: unknown;
	presetNoticeSignature?: unknown;
	exclusions?: unknown;
	suppressWithBang?: unknown;
}

export default class MarkerHighlighterPlugin extends Plugin {
	settings!: MarkerHighlighterSettings;
	runtime: HighlightRuntime = { compiled: buildMatcher(null) };
	exclusionRuntime: ExclusionRuntime = {
		compiled: compileExclusions(null),
		signature: exclusionsSignature(normalizeExclusions(null)),
	};
	vaultIndexes!: VaultIndexManager;
	private lastMarkdownView: MarkdownView | null = null;
	private _treeReady = false;
	private _hadTreeLeaf = false;
	private _refreshTimer: number | null = null;
	private settingsSaver!: DebouncedSaver;

	async onload(): Promise<void> {
		refreshLocale();
		this.settingsSaver = new DebouncedSaver(() =>
			this.saveData(this.settings)
		);
		await this.loadSettings();

		this.runtime = { compiled: buildMatcher(this.settings) };
		this.updateExclusionRuntime();
		this.vaultIndexes = new VaultIndexManager(this);
		this.registerEditorExtension(
			buildEditorExtension(this.runtime, this.exclusionRuntime, (editorView) =>
				this.findMarkdownPathForEditor(editorView)
			)
		);

		this.registerMarkdownPostProcessor((el, ctx) => {
			decorateReadingView(
				el,
				this.runtime.compiled,
				this.exclusionRuntime.compiled,
				ctx.sourcePath
			);
		});

		this.lastMarkdownView = this.app.workspace.getActiveViewOfType(MarkdownView);
		this.registerEvent(
			this.app.workspace.on('active-leaf-change', (leaf) => {
				const nextActive = leaf && leaf.view instanceof MarkdownView ? leaf.view : null;
				const remembered = this.lastMarkdownView;
				const stillOpen = isViewInLeaves(
					remembered,
					this.app.workspace.getLeavesOfType('markdown')
				);
				this.lastMarkdownView = nextRememberedMarkdownView(
					remembered,
					nextActive,
					stillOpen
				);
			})
		);
		this.registerEvent(
			this.app.workspace.on('quit', () => {
				// Do not hand this promise to Obsidian's Tasks: adding it
				// makes the quit flow wait and shows the "Saving..." bar on
				// every exit, even with no pending settings. Just cancel the
				// debounce timer and start a best-effort write.
				void this.flushSettingsSave().catch((error) => {
					console.error(
						'Marker Highlighter: failed to save settings before quit',
						error
					);
				});
			})
		);

		this.registerView(VIEW_TYPE_MARKER_TREE, (leaf) => new MarkerTreeView(leaf, this));
		this.addRibbonIcon(MARKER_TREE_ICON, t('ribbon.openMarkerTree'), () => {
			void this.activateView();
		});
		this.addCommand({
			id: 'open-marker-tree',
			name: t('command.openMarkerTree'),
			callback: () => {
				void this.activateView();
			},
		});

		registerMarkerCommands(this);
		this.addSettingTab(new MarkerHighlighterSettingTab(this.app, this));

		// Auto-open the Marker Tree when the plugin loads and the tab is missing
		// (first install, plugin reload/update, re-enable) unless the user
		// deliberately closed the tab. `layout-change` detection is only armed
		// after the layout has finished restoring so startup/shutdown never
		// counts as a user close.
		this._treeReady = false;
		this._hadTreeLeaf = false;
		this.registerEvent(
			this.app.workspace.on('layout-change', () => {
				if (!this._treeReady) return;
				const hasTree =
					this.app.workspace.getLeavesOfType(VIEW_TYPE_MARKER_TREE).length > 0;
				if (hasTree) {
					this._hadTreeLeaf = true;
					if (this.settings.treeDismissed) {
						this.settings.treeDismissed = false;
						this.scheduleSettingsSave();
					}
				} else if (this._hadTreeLeaf) {
					this._hadTreeLeaf = false;
					this.settings.treeDismissed = true;
					this.scheduleSettingsSave();
				}
			})
		);

		this.app.workspace.onLayoutReady(() => {
			this._treeReady = true;
			this._hadTreeLeaf =
				this.app.workspace.getLeavesOfType(VIEW_TYPE_MARKER_TREE).length > 0;
			if (this._hadTreeLeaf && this.settings.treeDismissed) {
				this.settings.treeDismissed = false;
				this.scheduleSettingsSave();
			}
			void this.ensureMarkerTreeOpen();
		});
	}

	async loadSettings(): Promise<void> {
		const saved = (await this.loadData()) as SavedData | null;
		const savedItems = saved && Array.isArray(saved.items) ? saved.items : null;
		// Detect legacy schema entries so the normalized name/keywords schema is
		// persisted back to data.json once. Only these legacy fields are
		// converted; saved presets are not renamed or merged automatically.
		let schemaNeedsPersist = false;
		if (savedItems) {
			for (const raw of savedItems) {
				const record =
					raw && typeof raw === 'object'
						? (raw as Record<string, unknown>)
						: null;
				if (
					!record ||
					!Array.isArray(record.keywords) ||
					typeof record.name !== 'string' ||
					'keyword' in record ||
					'ignoreKeywordWarning' in record
				) {
					schemaNeedsPersist = true;
				}
			}
		}
		const items: MarkerItem[] = (savedItems ?? defaultItems()).map((raw: unknown) =>
			normalizeItem(raw)
		);
		const namesChanged = ensureUniqueMarkerNames(items);

		const rawSavedOrder =
			saved && Array.isArray(saved.treeTypeOrder) ? saved.treeTypeOrder : [];
		const rawOrder = rawSavedOrder.filter(
			(key): key is string => typeof key === 'string' && key !== ''
		);
		const orderChanged = rawOrder.length !== rawSavedOrder.length;

		// Record the current defaults as already acknowledged when the saved
		// presets match them, so later user edits never look like an upgrade.
		const savedNoticeSignature =
			typeof saved?.presetNoticeSignature === 'string'
				? saved.presetNoticeSignature
				: '';
		const presetNoticeSignature =
			savedNoticeSignature ||
			(presetsDifferFromDefaults(items) ? '' : defaultPresetSignature());
		const noticeChanged = presetNoticeSignature !== savedNoticeSignature;

		this.settings = {
			items,
			treeDismissed: saved?.treeDismissed === true,
			treeMode: saved && saved.treeMode === 'type' ? 'type' : 'heading',
			treeTypeOrder: rawOrder,
			presetNoticeSignature,
			exclusions: normalizeExclusions(saved?.exclusions),
			suppressWithBang: saved?.suppressWithBang !== false,
		};

		if (schemaNeedsPersist || namesChanged || orderChanged || noticeChanged) {
			await this.flushSettingsSave(true);
		}
	}

	/** Compile the current exclusion rules for the editor, Reading view and views. */
	buildExclusionRuntime(): ExclusionRuntime {
		return {
			compiled: compileExclusions(this.settings.exclusions),
			signature: exclusionsSignature(this.settings.exclusions),
		};
	}

	/**
	 * Rebuild exclusion rules in place. The editor ViewPlugin captures this
	 * object once at registration, so replacing the whole object would leave
	 * it reading stale rules.
	 */
	updateExclusionRuntime(): void {
		Object.assign(this.exclusionRuntime, this.buildExclusionRuntime());
	}

	scheduleSettingsSave(): void {
		this.settingsSaver.schedule();
	}

	flushSettingsSave(force = false): Promise<void> {
		return this.settingsSaver.flush(force);
	}

	// Reorder types for "Group by marker type". Visible types are stored in the
	// dragged order; previously saved but currently absent types keep their
	// relative order after them so they do not jump back to alphabetical order.
	setMarkerTreeTypeOrder(order: string[]): void {
		const next: string[] = [];
		const seen = new Set<string>();
		const add = (key: unknown) => {
			if (typeof key !== 'string' || !key || seen.has(key)) return;
			seen.add(key);
			next.push(key);
		};
		for (const key of Array.isArray(order) ? order : []) add(key);
		for (const key of this.settings.treeTypeOrder) add(key);
		this.settings.treeTypeOrder = next;
		this.scheduleSettingsSave();
	}

	/* ---- Marker Tree sidebar ---- */

	async activateView(): Promise<void> {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null =
			workspace.getLeavesOfType(VIEW_TYPE_MARKER_TREE)[0] ?? null;
		if (!leaf) {
			if (typeof workspace.ensureSideLeaf === 'function') {
				leaf = await workspace.ensureSideLeaf(VIEW_TYPE_MARKER_TREE, 'right', {
					active: true,
					reveal: true,
				});
			} else {
				leaf = workspace.getRightLeaf(false);
				if (!leaf) return;
				await leaf.setViewState({ type: VIEW_TYPE_MARKER_TREE, active: true });
			}
		}
		if (leaf) await workspace.revealLeaf(leaf);
		this._hadTreeLeaf = Boolean(leaf);
		if (this.settings.treeDismissed) {
			this.settings.treeDismissed = false;
			this.scheduleSettingsSave();
		}
	}

	// Open the sidebar tab when the plugin loads and no tab exists. If the user
	// closes the tab manually, `layout-change` persists treeDismissed = true and
	// this no longer reopens it; using the ribbon icon or command opens it again
	// and clears the flag.
	async ensureMarkerTreeOpen(): Promise<void> {
		if (this.settings.treeDismissed) return;
		if (this.app.workspace.getLeavesOfType(VIEW_TYPE_MARKER_TREE).length > 0) return;
		await this.activateView();
	}

	getCurrentMarkdownView(): MarkdownView | null {
		const active = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (active) return active;
		const leaves = this.app.workspace.getLeavesOfType('markdown');
		const last = this.lastMarkdownView;
		if (last && last.file) {
			if (isViewInLeaves(last, leaves)) return last;
			this.lastMarkdownView = null;
		}
		for (const leaf of leaves) {
			if (leaf.view instanceof MarkdownView && leaf.view.file) return leaf.view;
		}
		return null;
	}

	/** Match a CodeMirror editor to its Markdown leaf so exclusion rules can resolve its path. */
	findMarkdownPathForEditor(editorView: object): string | null {
		let path: string | null = null;
		const editorViewEl = (editorView as { dom?: HTMLElement }).dom;
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (path) return;
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || !view.file) return;
			const cm = (view.editor as unknown as { cm?: unknown } | undefined)?.cm;
			if (cm === editorView) {
				path = view.file.path;
				return;
			}
			// Obsidian may wrap CodeMirror in EditorView instances per mode; fall
			// back to DOM containment so the right note path is still found.
			if (
				editorViewEl &&
				view.containerEl &&
				typeof view.containerEl.contains === 'function' &&
				view.containerEl.contains(editorViewEl)
			) {
				path = view.file.path;
			}
		});
		return path;
	}

	revealInEditor(view: MarkdownView, line: number, ch: number): void {
		try {
			const editor = view && view.editor;
			if (!editor) return;
			const lineCount = editor.lineCount();
			const safeLine = Math.max(0, Math.min(line, Math.max(0, lineCount - 1)));
			const lineText = editor.getLine(safeLine) ?? '';
			const safeCh = Math.max(0, Math.min(ch, lineText.length));
			const pos = { line: safeLine, ch: safeCh };
			editor.setCursor(pos);
			editor.scrollIntoView({ from: pos, to: pos }, true);
			editor.focus();
		} catch (error) {
			console.error('Marker Highlighter: failed to reveal marker', error);
		}
	}

	refreshMarkerTreeViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_MARKER_TREE)) {
			if (leaf.view instanceof MarkerTreeView) leaf.view.refreshTree();
		}
	}

	/**
	 * Refresh everything after a settings change:
	 * - rebuild the matcher
	 * - update existing editor views via a no-op transaction with refreshEffect
	 * - let new editors pick up runtime.compiled in their constructor
	 * - re-render reading views
	 */
	scheduleRefresh(): void {
		this.scheduleSettingsSave();
		if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
		this._refreshTimer = window.setTimeout(() => {
			this._refreshTimer = null;
			void this.refreshHighlights();
		}, 150);
	}

	async refreshHighlights(): Promise<void> {
		this.runtime.compiled = buildMatcher(this.settings);
		this.updateExclusionRuntime();
		this.refreshMarkerTreeViews();
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (view instanceof MarkdownView) {
				const cm = (
					view.editor as unknown as {
						cm?: { dispatch: (spec: { effects: unknown }) => void };
					}
				).cm;
				if (cm) {
					cm.dispatch({ effects: refreshEffect.of(null) });
				}
			}
		});
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.getMode() === 'preview') {
				view.previewMode.rerender(true);
			}
		});
	}

	onunload(): void {
		this._treeReady = false;
		if (this._refreshTimer) {
			window.clearTimeout(this._refreshTimer);
			this._refreshTimer = null;
		}
		void this.flushSettingsSave().catch((error) => {
			console.error('Marker Highlighter: failed to save settings on unload', error);
		});
		this.vaultIndexes?.dispose();
	}
}
