import { MarkdownView, Plugin, addIcon, type WorkspaceLeaf } from 'obsidian';
import {
	PRESET_SEED_VERSION,
	TODO_TREE_ICON_ID,
	TODO_TREE_ICON_SVG,
	VIEW_TYPE_TODO_TREE,
} from './core/constants';
import { buildMatcher } from './core/keyword';
import {
	BUILTIN_PRESET_KEY_SET,
	defaultItems,
	mergeBuiltinPresets,
} from './core/presets';
import { normalizeItem } from './core/style';
import type {
	HighlightRuntime,
	MarkerHighlighterSettings,
	TodoItem,
} from './core/types';
import { buildEditorExtension, refreshEffect } from './editor/codemirror';
import { decorateReadingView } from './editor/reading-view';
import { TodoTreeView } from './view/todo-tree-view';
import { MarkerHighlighterSettingTab } from './settings/tab';

interface SavedData {
	items?: unknown;
	treeDismissed?: unknown;
	treeMode?: unknown;
	treeTypeOrder?: unknown;
	presetSeedVersion?: unknown;
}

export default class MarkerHighlighterPlugin extends Plugin {
	settings!: MarkerHighlighterSettings;
	runtime: HighlightRuntime = { compiled: buildMatcher(null) };
	private lastMarkdownView: MarkdownView | null = null;
	private _treeReady = false;
	private _hadTreeLeaf = false;
	private _refreshTimer: number | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();

		addIcon(TODO_TREE_ICON_ID, TODO_TREE_ICON_SVG);
		this.runtime = { compiled: buildMatcher(this.settings) };
		this.registerEditorExtension(buildEditorExtension(this.runtime));

		this.registerMarkdownPostProcessor((el) => {
			decorateReadingView(el, this.runtime.compiled);
		});

		this.lastMarkdownView = this.app.workspace.getActiveViewOfType(MarkdownView);
		this.registerEvent(
			this.app.workspace.on('active-leaf-change', (leaf) => {
				if (leaf && leaf.view instanceof MarkdownView) {
					this.lastMarkdownView = leaf.view;
				}
			})
		);

		this.registerView(VIEW_TYPE_TODO_TREE, (leaf) => new TodoTreeView(leaf, this));
		this.addRibbonIcon(TODO_TREE_ICON_ID, 'Open todo tree', () => {
			void this.activateView();
		});
		this.addCommand({
			id: 'open-todo-tree',
			name: 'Open todo tree',
			callback: () => {
				void this.activateView();
			},
		});

		this.addSettingTab(new MarkerHighlighterSettingTab(this.app, this));

		// Auto-open the Todo Tree when the plugin loads and the tab is missing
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
					this.app.workspace.getLeavesOfType(VIEW_TYPE_TODO_TREE).length > 0;
				if (hasTree) {
					this._hadTreeLeaf = true;
					if (this.settings.treeDismissed) {
						this.settings.treeDismissed = false;
						void this.saveSettings();
					}
				} else if (this._hadTreeLeaf) {
					this._hadTreeLeaf = false;
					this.settings.treeDismissed = true;
					void this.saveSettings();
				}
			})
		);

		this.app.workspace.onLayoutReady(() => {
			this._treeReady = true;
			this._hadTreeLeaf =
				this.app.workspace.getLeavesOfType(VIEW_TYPE_TODO_TREE).length > 0;
			if (this._hadTreeLeaf && this.settings.treeDismissed) {
				this.settings.treeDismissed = false;
				void this.saveSettings();
			}
			void this.ensureTodoTreeOpen();
		});
	}

	async loadSettings(): Promise<void> {
		const saved = (await this.loadData()) as SavedData | null;
		const savedItems = saved && Array.isArray(saved.items) ? saved.items : null;
		const hasSavedItems = savedItems !== null;
		let items: TodoItem[] = (savedItems ?? defaultItems()).map((raw: unknown) => {
			const item = normalizeItem(raw);
			// Legacy data.json entries predate the `preset` flag: classify
			// them by whether the keyword is a built-in preset.
			const rawRecord =
				raw && typeof raw === 'object' ? (raw as { preset?: unknown }) : null;
			if (hasSavedItems && (!rawRecord || typeof rawRecord.preset !== 'boolean')) {
				item.preset = BUILTIN_PRESET_KEY_SET.has(
					item.keyword.trim().toLowerCase()
				);
			}
			return item;
		});
		const rawSeed = saved?.presetSeedVersion;
		const seedVersion = hasSavedItems
			? typeof rawSeed === 'number' && Number.isFinite(rawSeed)
				? rawSeed
				: 1
			: PRESET_SEED_VERSION;

		let shouldPersist = false;
		if (seedVersion < PRESET_SEED_VERSION) {
			const merged = mergeBuiltinPresets(items);
			items = merged.items;
			shouldPersist = merged.changed;
		}

		this.settings = {
			items,
			treeDismissed: saved?.treeDismissed === true,
			treeMode: saved && saved.treeMode === 'type' ? 'type' : 'heading',
			treeTypeOrder:
				saved && Array.isArray(saved.treeTypeOrder)
					? saved.treeTypeOrder.filter(
							(key): key is string => typeof key === 'string' && key !== ''
						)
					: [],
			presetSeedVersion: PRESET_SEED_VERSION,
		};

		if (shouldPersist || (hasSavedItems && seedVersion < PRESET_SEED_VERSION)) {
			await this.saveSettings();
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	// Reorder types for "Group by todo type". Visible types are stored in the
	// dragged order; previously saved but currently absent types keep their
	// relative order after them so they do not jump back to alphabetical order.
	async setTodoTreeTypeOrder(order: string[]): Promise<void> {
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
		return this.saveSettings();
	}

	/* ---- Todo Tree sidebar ---- */

	async activateView(): Promise<void> {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null =
			workspace.getLeavesOfType(VIEW_TYPE_TODO_TREE)[0] ?? null;
		if (!leaf) {
			if (typeof workspace.ensureSideLeaf === 'function') {
				leaf = await workspace.ensureSideLeaf(VIEW_TYPE_TODO_TREE, 'right', {
					active: true,
					reveal: true,
				});
			} else {
				leaf = workspace.getRightLeaf(false);
				if (!leaf) return;
				await leaf.setViewState({ type: VIEW_TYPE_TODO_TREE, active: true });
			}
		}
		if (leaf) await workspace.revealLeaf(leaf);
		this._hadTreeLeaf = Boolean(leaf);
		if (this.settings.treeDismissed) {
			this.settings.treeDismissed = false;
			await this.saveSettings();
		}
	}

	// Open the sidebar tab when the plugin loads and no tab exists. If the user
	// closes the tab manually, `layout-change` persists treeDismissed = true and
	// this no longer reopens it; using the ribbon icon or command opens it again
	// and clears the flag.
	async ensureTodoTreeOpen(): Promise<void> {
		if (this.settings.treeDismissed) return;
		if (this.app.workspace.getLeavesOfType(VIEW_TYPE_TODO_TREE).length > 0) return;
		await this.activateView();
	}

	getCurrentMarkdownView(): MarkdownView | null {
		const active = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (active) return active;
		const last = this.lastMarkdownView;
		if (last && last.file) {
			const stillOpen = this.app.workspace
				.getLeavesOfType('markdown')
				.some((leaf) => leaf.view === last);
			if (stillOpen) return last;
		}
		const leaves = this.app.workspace.getLeavesOfType('markdown');
		for (const leaf of leaves) {
			if (leaf.view instanceof MarkdownView && leaf.view.file) return leaf.view;
		}
		return null;
	}

	revealInEditor(view: MarkdownView, line: number, ch: number): void {
		try {
			const editor = view && view.editor;
			if (!editor) return;
			const pos = { line, ch };
			editor.setCursor(pos);
			editor.scrollIntoView({ from: pos, to: pos }, true);
			editor.focus();
		} catch (error) {
			console.error('Marker Highlighter: failed to reveal todo', error);
		}
	}

	refreshTodoTreeViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_TODO_TREE)) {
			if (leaf.view instanceof TodoTreeView) leaf.view.refreshTree();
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
		if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
		this._refreshTimer = window.setTimeout(() => {
			this._refreshTimer = null;
			void this.refreshHighlights();
		}, 150);
	}

	async refreshHighlights(): Promise<void> {
		this.runtime.compiled = buildMatcher(this.settings);
		this.refreshTodoTreeViews();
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
		await this.saveSettings();
		this.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.getMode() === 'preview') {
				view.previewMode.rerender(true);
			}
		});
	}

	onunload(): void {
		this._treeReady = false;
		if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
	}
}
