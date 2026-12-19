import {
	ItemView,
	MarkdownView,
	Menu,
	TFile,
	setIcon,
	type WorkspaceLeaf,
} from 'obsidian';
import { collectMarkersFromText } from '../core/collect';
import { MARKER_TREE_ICON, VIEW_TYPE_MARKER_TREE } from '../core/constants';
import {
	moveTypeKeyRelative,
	moveTypeKeyToEdge,
	reorderVisibleTypeKeys,
} from '../core/grouping';
import { dropIndexFromCenters } from '../core/order';
import {
	buildNoteTreeModel,
	buildVaultTreeModel,
} from '../core/tree-model';
import type {
	MarkerTreeViewModel,
	TreeEmptyReason,
	TreeItemModel,
} from '../core/tree-model';
import { normalizeTreeFilterQuery } from '../core/tree-filter';
import {
	MarkerTreeExpansionState,
	MarkerTreeExpansionStore,
} from '../core/ui-state';
import {
	collectVaultFacets,
	filterVaultEntries,
	totalVaultMarkers,
} from '../core/vault-index';
import type { VaultFacets, VaultMarkerEntry } from '../core/vault-index';
import { refreshLocale, t } from '../i18n';
import type {
	CompiledMatcher,
	MarkerHighlighterSettings,
	MarkerTreeScan,
} from '../core/types';
import type MarkerHighlighterPlugin from '../main';
import { MarkerTreeRenderer } from './marker-tree-renderer';
import type { MarkerTreeRenderHandlers } from './marker-tree-renderer';

type FocusKind = 'toggle' | 'more';
type Scope = 'note' | 'vault';

const VAULT_PAGE_FILES = 25;

function compiledExclusions(plugin: MarkerHighlighterPlugin) {
	return plugin.exclusionRuntime?.compiled ?? null;
}

interface VaultFilterState {
	typeKey: string;
	/** null means all folders; otherwise a first-level folder path. */
	folder: string | null;
	tag: string;
}

interface VaultScanProgress {
	done: number;
	total: number;
}

export class MarkerTreeView extends ItemView {
	plugin: MarkerHighlighterPlugin;
	// Expansion for the current-note view is kept per file path so switching
	// back to a note restores its root/heading/type collapse choices.
	private noteExpansion = new MarkerTreeExpansionStore(false);
	// Vault file groups default to expanded; filtered views use a temporary
	// state so clearing filters returns to the user's vault expansion.
	private vaultExpansion = new MarkerTreeExpansionState(true);
	private filterExpansion = new MarkerTreeExpansionState(true);
	private vaultFilterExpansion = new MarkerTreeExpansionState(true);
	private filterQuery = '';
	private vaultQuery = '';
	private vaultFilter: VaultFilterState = {
		typeKey: '',
		folder: null,
		tag: '',
	};
	private vaultPageLimit = VAULT_PAGE_FILES;
	private treeScope: Scope = 'note';
	private activeItemKey: string | null = null;
	private _refreshTimer: number | null = null;
	private _vaultStatusTimer: number | null = null;
	private _pendingRefresh = false;
	private _typeOrder: string[] = [];
	private _typeVisibleKeys: string[] = [];
	private _typeGroupsEl: HTMLElement | null = null;
	private _typeGroupEls = new Map<string, HTMLElement>();
	private _typeDragCancel: (() => void) | null = null;
	private _statusEl: HTMLElement | null = null;
	private _announceTimer: number | null = null;
	private _lastScan: {
		path: string;
		text: string;
		compiled: CompiledMatcher;
		scan: MarkerTreeScan;
	} | null = null;
	private vaultScanning = false;
	private vaultScanProgress: VaultScanProgress | null = null;
	private vaultDerivedCache: {
		entries: readonly VaultMarkerEntry[];
		compiled: CompiledMatcher;
		facets: VaultFacets;
		allTotal: number;
	} | null = null;
	private unsubscribeVaultProgress: (() => void) | null = null;
	private unsubscribeVaultData: (() => void) | null = null;
	private renderer!: MarkerTreeRenderer;
	private modeButtons: {
		heading: HTMLButtonElement;
		type: HTMLButtonElement;
	} | null = null;
	private modeSwitchEl: HTMLElement | null = null;
	private scopeButtons: {
		note: HTMLButtonElement;
		vault: HTMLButtonElement;
	} | null = null;
	private filterInput: HTMLInputElement | null = null;
	private filterClearBtn: HTMLButtonElement | null = null;
	private vaultFiltersEl: HTMLElement | null = null;
	private vaultTypeSelect: HTMLSelectElement | null = null;
	private vaultFolderSelect: HTMLSelectElement | null = null;
	private vaultTagSelect: HTMLSelectElement | null = null;
	private showMoreWrap: HTMLElement | null = null;
	private showMoreBtn: HTMLButtonElement | null = null;
	countEl!: HTMLElement;
	listEl!: HTMLDivElement;

	constructor(leaf: WorkspaceLeaf, plugin: MarkerHighlighterPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE_MARKER_TREE;
	}

	getDisplayText(): string {
		return t('tree.title');
	}

	getIcon(): string {
		return MARKER_TREE_ICON;
	}

	async onOpen(): Promise<void> {
		refreshLocale();
		this.plugin.vaultIndexes.attachView(this);
		this.contentEl.empty();
		this.contentEl.addClass('marker-tree-view');

		const toolbar = this.contentEl.createDiv({ cls: 'marker-tree-toolbar' });
		const titleWrap = toolbar.createDiv({ cls: 'marker-tree-title-wrap' });
		const titleIcon = titleWrap.createSpan({ cls: 'marker-tree-title-icon' });
		setIcon(titleIcon, MARKER_TREE_ICON);
		titleWrap.createSpan({ cls: 'marker-tree-title', text: t('tree.title') });
		this.countEl = titleWrap.createSpan({ cls: 'marker-tree-count', text: '0' });

		const modeSwitch = toolbar.createDiv({ cls: 'marker-tree-mode-switch' });
		this.modeSwitchEl = modeSwitch;
		const makeModeButton = (
			mode: 'heading' | 'type',
			iconName: string,
			label: string
		): HTMLButtonElement => {
			const btn = modeSwitch.createEl('button', {
				cls: 'marker-tree-mode-btn',
				attr: {
					type: 'button',
					'aria-label': label,
					title: label,
					'aria-pressed': 'false',
				},
			});
			setIcon(btn, iconName);
			btn.addEventListener('click', (event) => {
				event.stopPropagation();
				this.setGroupMode(mode);
			});
			return btn;
		};
		this.modeButtons = {
			// Heading mode follows the note's outline structure; type mode
			// groups markers by marker type, so it reuses the Marker tree icon.
			heading: makeModeButton('heading', 'list-tree', t('tree.groupByHeading')),
			type: makeModeButton('type', MARKER_TREE_ICON, t('tree.groupByType')),
		};
		this.syncModeButtons();

		const refreshBtn = toolbar.createEl('button', {
			cls: 'marker-tree-icon-button',
			attr: {
				type: 'button',
				'aria-label': t('tree.refresh'),
				title: t('tree.refresh'),
			},
		});
		setIcon(refreshBtn, 'refresh-cw');
		refreshBtn.addEventListener('click', () => {
			if (this.treeScope === 'vault') {
				this.plugin.vaultIndexes.refresh(true);
				this.renderVaultFromCache();
			} else {
				this.refreshTree();
			}
		});

		const scopeSwitch = this.contentEl.createDiv({
			cls: 'marker-tree-scope-switch',
		});
		const makeScopeButton = (
			scope: Scope,
			label: string
		): HTMLButtonElement => {
			const btn = scopeSwitch.createEl('button', {
				cls: 'marker-tree-scope-btn',
				attr: {
					type: 'button',
					'aria-pressed': 'false',
				},
			});
			btn.textContent = label;
			btn.addEventListener('click', () => this.setScope(scope));
			return btn;
		};
		this.scopeButtons = {
			note: makeScopeButton('note', t('tree.scopeNote')),
			vault: makeScopeButton('vault', t('tree.scopeVault')),
		};

		const filterBar = this.contentEl.createDiv({ cls: 'marker-tree-filter' });
		const filterIcon = filterBar.createSpan({ cls: 'marker-tree-filter-icon' });
		setIcon(filterIcon, 'search');
		const filterInput = filterBar.createEl('input', {
			cls: 'marker-tree-filter-input',
			attr: {
				type: 'search',
				placeholder: t('tree.filterPlaceholder'),
				'aria-label': t('tree.filterAria'),
				spellcheck: 'false',
				autocomplete: 'off',
				enterkeyhint: 'search',
			},
		});
		filterInput.value = this.filterQuery;
		this.filterInput = filterInput;
		const clearBtn = filterBar.createEl('button', {
			cls: 'marker-tree-filter-clear',
			attr: {
				type: 'button',
				'aria-label': t('tree.filterClear'),
				title: t('tree.filterClear'),
			},
		});
		setIcon(clearBtn, 'x');
		clearBtn.hidden = this.filterQuery.length === 0;
		this.filterClearBtn = clearBtn;
		const applyFilter = (): void => {
			if (this.treeScope === 'vault') {
				const wasActive = this.hasVaultFilters();
				this.vaultQuery = filterInput.value;
				clearBtn.hidden = this.vaultQuery.length === 0;
				if (this.hasVaultFilters() !== wasActive) {
					this.vaultFilterExpansion = new MarkerTreeExpansionState(true);
				}
				this.vaultPageLimit = VAULT_PAGE_FILES;
				this.listEl.scrollTop = 0;
				this.renderVaultFromCache();
				return;
			}
			const wasActive = normalizeTreeFilterQuery(this.filterQuery) !== '';
			this.filterQuery = filterInput.value;
			const isActive = normalizeTreeFilterQuery(this.filterQuery) !== '';
			clearBtn.hidden = this.filterQuery.length === 0;
			if (isActive !== wasActive) {
				this.filterExpansion = new MarkerTreeExpansionState(true);
			}
			this.listEl.scrollTop = 0;
			this.refreshTree();
		};
		filterInput.addEventListener('input', applyFilter);
		filterInput.addEventListener('keydown', (event) => {
			if (event.key !== 'Escape' || !filterInput.value) return;
			event.preventDefault();
			event.stopPropagation();
			filterInput.value = '';
			applyFilter();
		});
		clearBtn.addEventListener('click', () => {
			filterInput.value = '';
			applyFilter();
			filterInput.focus();
		});

		const vaultFilters = this.contentEl.createDiv({
			cls: 'marker-tree-vault-filters',
		});
		vaultFilters.hidden = true;
		this.vaultFiltersEl = vaultFilters;
		const makeVaultSelect = (
			ariaLabel: string
		): HTMLSelectElement => {
			return vaultFilters.createEl('select', {
				cls: 'marker-tree-vault-select',
				attr: { 'aria-label': ariaLabel },
			});
		};
		this.vaultTypeSelect = makeVaultSelect(t('tree.filterTypeAria'));
		this.vaultFolderSelect = makeVaultSelect(t('tree.filterFolderAria'));
		this.vaultTagSelect = makeVaultSelect(t('tree.filterTagAria'));
		this.vaultTypeSelect.addEventListener('change', () => {
			this.setVaultFilterPatch({
				typeKey: this.vaultTypeSelect?.value ?? '',
			});
		});
		this.vaultFolderSelect.addEventListener('change', () => {
			const value = this.vaultFolderSelect?.value ?? '';
			this.setVaultFilterPatch({ folder: value === '' ? null : value });
		});
		this.vaultTagSelect.addEventListener('change', () => {
			this.setVaultFilterPatch({ tag: this.vaultTagSelect?.value ?? '' });
		});

		this.listEl = this.contentEl.createDiv({ cls: 'marker-tree-list' });

		const showMoreWrap = this.contentEl.createDiv({
			cls: 'marker-tree-show-more-wrap',
		});
		showMoreWrap.hidden = true;
		this.showMoreWrap = showMoreWrap;
		const showMoreBtn = showMoreWrap.createEl('button', {
			cls: 'marker-tree-show-more',
			attr: { type: 'button' },
		});
		showMoreBtn.textContent = t('tree.showMore', { count: 0 });
		this.showMoreBtn = showMoreBtn;
		showMoreBtn.addEventListener('click', () => {
			this.vaultPageLimit += VAULT_PAGE_FILES;
			this.renderVaultFromCache();
		});

		this._statusEl = this.contentEl.createDiv({
			cls: 'marker-tree-sr-status',
			attr: { role: 'status', 'aria-live': 'polite' },
		});

		const handlers: MarkerTreeRenderHandlers = {
			onToggleRoot: () => {
				const expansion = this.activeNoteExpansion();
				if (!expansion) return;
				expansion.toggleRoot();
				this.refreshTree();
			},
			onToggleHeading: (key) => {
				const expansion = this.activeNoteExpansion();
				if (!expansion) return;
				expansion.toggleHeading(key);
				this.refreshTree();
			},
			onToggleType: (key) => {
				const expansion = this.activeNoteExpansion();
				if (!expansion) return;
				expansion.toggleType(key);
				this.refreshTree();
				this.focusTypeControl(key, 'toggle');
			},
			onToggleVaultFile: (path) => {
				this.activeVaultExpansion().toggleHeading(path);
				this.renderVaultFromCache();
			},
			onActivateItem: (item) => this.activateItem(item),
			onAttachTypeDrag: (groupEl, handle, key) =>
				this.attachTypeDrag(groupEl, handle, key),
			onOpenTypeMenu: (trigger, key) => this.openTypeMenu(trigger, key),
			onTypeRowKeydown: (event, key) =>
				this.handleTypeRowKeydown(event, key),
			isCurrentItem: (key) => key === this.activeItemKey,
		};
		this.renderer = new MarkerTreeRenderer(this.listEl, handlers);
		this.unsubscribeVaultProgress?.();
		this.unsubscribeVaultProgress =
			this.plugin.vaultIndexes.subscribeProgress((done, total, finished) =>
				this.handleVaultProgress(done, total, finished)
			);
		this.unsubscribeVaultData?.();
		this.unsubscribeVaultData =
			this.plugin.vaultIndexes.subscribeDataChange(() => {
				if (this.treeScope === 'vault') this.renderVaultFromCache();
			});

		this.registerEvent(
			this.app.workspace.on('active-leaf-change', () => {
				if (this.treeScope !== 'vault') this.scheduleRefresh(30);
			})
		);
		this.registerEvent(
			this.app.workspace.on('file-open', () => {
				if (this.treeScope !== 'vault') this.scheduleRefresh(30);
			})
		);
		this.registerEvent(
			this.app.workspace.on('editor-change', () => {
				// Vault scope content changes are revalidated per note by the
				// shared indexer; only Note scope refreshes on every edit.
				if (this.treeScope !== 'vault') this.scheduleRefresh(250);
			})
		);
		this.registerEvent(
			this.app.vault.on('modify', (file) => {
				if (this.treeScope === 'vault') return;
				if (!this.isMarkdownPath(file.path)) return;
				const view = this.plugin.getCurrentMarkdownView();
				if (view && view.file && view.file.path === file.path) {
					this.scheduleRefresh(200);
				}
			})
		);
		this.registerEvent(
			this.app.metadataCache.on('changed', (file) => {
				if (this.treeScope === 'vault') return;
				if (!this.isMarkdownPath(file.path)) return;
				const view = this.plugin.getCurrentMarkdownView();
				if (view && view.file && view.file.path === file.path) {
					this.scheduleRefresh(250);
				}
			})
		);

		this.syncScopeUi();
		this.refreshTree();
	}

	async onClose(): Promise<void> {
		if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
		this._refreshTimer = null;
		this.clearVaultStatusTimer();
		this.vaultDerivedCache = null;
		if (this._announceTimer) window.clearTimeout(this._announceTimer);
		this._announceTimer = null;
		this._typeDragCancel?.();
		this._typeDragCancel = null;
		this.unsubscribeVaultProgress?.();
		this.unsubscribeVaultProgress = null;
		this.unsubscribeVaultData?.();
		this.unsubscribeVaultData = null;
		this.plugin.vaultIndexes.detachView(this);
	}

	private isMarkdownPath(path: string): boolean {
		return (path || '').toLowerCase().endsWith('.md');
	}

	private activeNotePath(): string | null {
		const view = this.plugin.getCurrentMarkdownView();
		return view && view.file ? view.file.path : null;
	}

	private activeNoteExpansion(): MarkerTreeExpansionState | null {
		if (normalizeTreeFilterQuery(this.filterQuery) !== '') {
			return this.filterExpansion;
		}
		const path = this.activeNotePath();
		return path ? this.noteExpansion.use(path) : null;
	}

	private activeVaultExpansion(): MarkerTreeExpansionState {
		return this.hasVaultFilters()
			? this.vaultFilterExpansion
			: this.vaultExpansion;
	}

	private hasVaultFilters(): boolean {
		return (
			normalizeTreeFilterQuery(this.vaultQuery) !== '' ||
			this.vaultFilter.typeKey !== '' ||
			this.vaultFilter.folder !== null ||
			this.vaultFilter.tag !== ''
		);
	}

	private setVaultFilterPatch(patch: Partial<VaultFilterState>): void {
		const wasActive = this.hasVaultFilters();
		Object.assign(this.vaultFilter, patch);
		if (this.hasVaultFilters() !== wasActive) {
			this.vaultFilterExpansion = new MarkerTreeExpansionState(true);
		}
		this.vaultPageLimit = VAULT_PAGE_FILES;
		this.listEl.scrollTop = 0;
		this.renderVaultFromCache();
	}

	private scheduleRefresh(delay = 150): void {
		if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
		this._refreshTimer = window.setTimeout(() => {
			this._refreshTimer = null;
			this.refreshTree();
		}, delay);
	}

	private getGroupMode(): 'heading' | 'type' {
		const settings: MarkerHighlighterSettings | undefined = this.plugin.settings;
		return settings && settings.treeMode === 'type' ? 'type' : 'heading';
	}

	private syncModeButtons(): void {
		if (!this.modeButtons) return;
		const mode = this.getGroupMode();
		for (const key of ['heading', 'type'] as const) {
			const btn = this.modeButtons[key];
			if (!btn) continue;
			const active = key === mode;
			btn.classList.toggle('is-active', active);
			btn.setAttribute('aria-pressed', String(active));
		}
	}

	private syncScopeButtons(): void {
		if (!this.scopeButtons) return;
		for (const key of ['note', 'vault'] as const) {
			const btn = this.scopeButtons[key];
			const active = key === this.treeScope;
			btn.classList.toggle('is-active', active);
			btn.setAttribute('aria-pressed', String(active));
		}
	}

	private syncScopeUi(): void {
		if (!this.filterInput || !this.vaultFiltersEl) return;
		const vault = this.treeScope === 'vault';
		if (this.modeSwitchEl) this.modeSwitchEl.hidden = vault;
		this.vaultFiltersEl.hidden = !vault;
		if (!vault && this.showMoreWrap) this.showMoreWrap.hidden = true;
		this.filterInput.placeholder = vault
			? t('tree.vaultFilterPlaceholder')
			: t('tree.filterPlaceholder');
		const query = vault ? this.vaultQuery : this.filterQuery;
		this.filterInput.value = query;
		if (this.filterClearBtn) this.filterClearBtn.hidden = query.length === 0;
		this.syncScopeButtons();
	}

	private setGroupMode(mode: 'heading' | 'type'): void {
		const next = mode === 'type' ? 'type' : 'heading';
		if (this.plugin.settings.treeMode !== next) {
			this.plugin.settings.treeMode = next;
			this.plugin.scheduleSettingsSave();
		}
		this.refreshTree();
	}

	private setScope(scope: Scope): void {
		if (this.treeScope === scope) return;
		this.treeScope = scope;
		this.activeItemKey = null;
		this.renderer?.updateCurrentItem(null);
		this.resetVaultScanState();
		if (scope === 'note') {
			this.plugin.vaultIndexes.releaseVault(this);
		} else {
			this.vaultPageLimit = VAULT_PAGE_FILES;
		}
		this.listEl.scrollTop = 0;
		this.syncScopeUi();
		this.refreshTree();
	}

	private handleVaultProgress(
		done: number,
		total: number,
		finished: boolean
	): void {
		if (this.treeScope !== 'vault') return;
		this.vaultScanning = !finished;
		this.vaultScanProgress = finished ? null : { done, total };
		if (finished) {
			this.clearVaultStatusTimer();
			// Zero-path finishes (everything cached) render from the caller;
			// only a completed scan pass needs its own final render.
			if (total > 0) {
				this.renderVaultFromCache();
			}
			return;
		}
		// Progress only coalesces the status count; the tree, facets and
		// filters are rebuilt once on completion or on explicit user actions.
		if (this._vaultStatusTimer !== null) return;
		this._vaultStatusTimer = window.setTimeout(() => {
			this._vaultStatusTimer = null;
			this.updateVaultScanCount();
		}, 60);
	}

	private clearVaultStatusTimer(): void {
		if (this._vaultStatusTimer === null) return;
		window.clearTimeout(this._vaultStatusTimer);
		this._vaultStatusTimer = null;
	}

	private resetVaultScanState(): void {
		this.vaultScanning = false;
		this.vaultScanProgress = null;
		this.vaultDerivedCache = null;
		this.clearVaultStatusTimer();
	}

	private updateVaultScanCount(): void {
		if (this.treeScope !== 'vault') return;
		if (!this.vaultScanning || !this.vaultScanProgress) return;
		this.countEl.setText(
			t('tree.scanning', {
				done: this.vaultScanProgress.done,
				total: this.vaultScanProgress.total,
			})
		);
	}

	refreshTree(): void {
		if (!this.listEl) return;
		// Rebuilding the list mid-drag would detach the dragged row; defer the
		// refresh until the drag finishes or is cancelled.
		if (this._typeDragCancel) {
			this._pendingRefresh = true;
			return;
		}
		if (this.treeScope === 'vault') {
			const compiled = this.plugin.runtime
				? this.plugin.runtime.compiled
				: null;
			if (!compiled || !compiled.entries.length) {
				this.plugin.vaultIndexes.cancel();
				this.plugin.vaultIndexes.clear();
				this.resetVaultScanState();
				if (this.showMoreWrap) this.showMoreWrap.hidden = true;
				this.countEl.setText('0');
				this.renderer.render(null, {
					message: t('tree.noMarkersEnabled'),
					icon: MARKER_TREE_ICON,
				});
				return;
			}
			this.plugin.vaultIndexes.useVault(this);
			void this.plugin.vaultIndexes.ensureIndexed();
			this.renderVaultFromCache();
			return;
		}
		this.syncModeButtons();
		this.renderNoteTree();
	}

	private renderNoteTree(): void {
		const view = this.plugin.getCurrentMarkdownView();
		const file = view && view.file;
		if (!view || !file) {
			this._lastScan = null;
			this._typeVisibleKeys = [];
			this.countEl.setText('0');
			this.renderer.render(null, {
				message: t('tree.noActiveNote'),
				icon: 'file-question',
			});
			return;
		}
		const compiled: CompiledMatcher | null = this.plugin.runtime
			? this.plugin.runtime.compiled
			: null;
		if (!compiled || !compiled.entries || compiled.entries.length === 0) {
			this._lastScan = null;
			this._typeVisibleKeys = [];
			this.countEl.setText('0');
			this.renderer.render(null, {
				message: t('tree.noMarkersEnabled'),
				icon: MARKER_TREE_ICON,
			});
			return;
		}
		const exclusions = compiledExclusions(this.plugin);
		if (exclusions && exclusions.test(file.path).skipStats) {
			this._lastScan = null;
			this.syncModeButtons();
			this.applyNoteModel(
				buildNoteTreeModel({
					path: file.path,
					basename: file.basename,
					source: { groups: [], total: 0 },
					filterQuery: this.filterQuery,
					mode: this.getGroupMode(),
					compiled,
					savedTypeOrder: this.plugin.settings
						? this.plugin.settings.treeTypeOrder
						: [],
					expansion: this.noteExpansion.use(file.path),
					filterExpansion: this.filterExpansion,
					excluded: true,
				})
			);
			return;
		}
		const text =
			typeof view.getViewData === 'function'
				? view.getViewData()
				: view.editor
					? view.editor.getValue()
					: '';
		let scan: MarkerTreeScan;
		if (
			this._lastScan &&
			this._lastScan.path === file.path &&
			this._lastScan.compiled === compiled &&
			this._lastScan.text === text
		) {
			scan = this._lastScan.scan;
		} else {
			scan = collectMarkersFromText(text, compiled);
			this._lastScan = { path: file.path, text, compiled, scan };
		}
		const model = buildNoteTreeModel({
			path: file.path,
			basename: file.basename,
			source: scan,
			filterQuery: this.filterQuery,
			mode: this.getGroupMode(),
			compiled,
			savedTypeOrder: this.plugin.settings
				? this.plugin.settings.treeTypeOrder
				: [],
			expansion: this.noteExpansion.use(file.path),
			filterExpansion: this.filterExpansion,
		});
		this.applyNoteModel(model);
	}

	private applyNoteModel(model: MarkerTreeViewModel): void {
		this.countEl.setText(model.countText);
		if (model.typeVisibleKeys) {
			this._typeVisibleKeys = model.typeVisibleKeys.slice();
		} else if (!model.root) {
			this._typeVisibleKeys = [];
		}
		if (model.typeOrder) this._typeOrder = model.typeOrder.slice();
		const empty = model.emptyReason
			? this.emptyDisplay(model.emptyReason)
			: null;
		this.renderer.render(model, empty);
		this._typeGroupEls = this.renderer.getTypeGroupEls();
		this._typeGroupsEl = this.renderer.getTypeGroupsContainer();
	}

	private renderVaultFromCache(): void {
		if (!this.listEl || this.treeScope !== 'vault') return;
		const compiled: CompiledMatcher | null = this.plugin.runtime
			? this.plugin.runtime.compiled
			: null;
		if (!compiled || !compiled.entries || compiled.entries.length === 0) {
			this.countEl.setText('0');
			if (this.showMoreWrap) this.showMoreWrap.hidden = true;
			this.renderer.render(null, {
				message: t('tree.noMarkersEnabled'),
				icon: MARKER_TREE_ICON,
			});
			return;
		}
		const entries = this.plugin.vaultIndexes.getEntries();
		let derived = this.vaultDerivedCache;
		if (
			!derived ||
			derived.entries !== entries ||
			derived.compiled !== compiled
		) {
			derived = {
				entries,
				compiled,
				facets: collectVaultFacets(entries, compiled),
				allTotal: totalVaultMarkers(entries),
			};
			this.vaultDerivedCache = derived;
		}
		const facets = derived.facets;
		this.syncVaultFilters(facets);
		const result = filterVaultEntries(entries, {
			query: this.vaultQuery,
			typeKey: this.vaultFilter.typeKey,
			folder: this.vaultFilter.folder,
			tag: this.vaultFilter.tag,
		});
		const filterActive = this.hasVaultFilters();
		const allTotal = derived.allTotal;
		const indexedFileCount = this.plugin.vaultIndexes.vaultFileCount;
		const hasVaultFiles =
			entries.length > 0 ||
			(indexedFileCount >= 0
				? indexedFileCount > 0
				: this.app.vault.getMarkdownFiles().length > 0);
		const model = buildVaultTreeModel({
			result,
			allTotal,
			filterActive,
			scanning: this.vaultScanning,
			hasVaultFiles,
			expansion: this.activeVaultExpansion(),
			pageLimit: this.vaultPageLimit,
		});
		if (this.vaultScanning && this.vaultScanProgress) {
			this.updateVaultScanCount();
		} else {
			this.countEl.setText(model.countText);
		}
		const empty = model.emptyReason
			? this.emptyDisplay(model.emptyReason)
			: null;
		this.renderer.render(model, empty);
		this._typeVisibleKeys = [];
		this._typeGroupEls = this.renderer.getTypeGroupEls();
		this._typeGroupsEl = null;
		const remaining = Math.max(
			0,
			result.files.length - this.vaultPageLimit
		);
		if (this.showMoreWrap && this.showMoreBtn) {
			this.showMoreWrap.hidden = remaining <= 0;
			this.showMoreBtn.textContent = t('tree.showMore', { count: remaining });
		}
	}

	private syncVaultFilters(facets: VaultFacets): void {
		if (
			this.vaultFilter.typeKey &&
			!facets.types.some((entry) => entry.key === this.vaultFilter.typeKey)
		) {
			this.vaultFilter.typeKey = '';
		}
		// While scanning, keep selections whose facet has not been discovered
		// yet; they are validated again once the scan pass finishes.
		if (!this.vaultScanning) {
			if (
				this.vaultFilter.folder !== null &&
				!facets.folders.includes(this.vaultFilter.folder)
			) {
				this.vaultFilter.folder = null;
			}
			if (this.vaultFilter.tag && !facets.tags.includes(this.vaultFilter.tag)) {
				this.vaultFilter.tag = '';
			}
		}
		const showType = facets.types.length > 0;
		const showFolder =
			facets.folders.length > 0 || this.vaultFilter.folder !== null;
		const showTag =
			facets.tags.length > 0 || this.vaultFilter.tag !== '';
		if (this.vaultTypeSelect) this.vaultTypeSelect.hidden = !showType;
		if (this.vaultFolderSelect) this.vaultFolderSelect.hidden = !showFolder;
		if (this.vaultTagSelect) this.vaultTagSelect.hidden = !showTag;
		if (this.vaultTypeSelect) {
			this.updateSelectOptions(
				this.vaultTypeSelect,
				[
					{ value: '', label: t('tree.allTypes') },
					...facets.types.map((entry) => ({
						value: entry.key,
						label: entry.name,
					})),
				],
				this.vaultFilter.typeKey
			);
		}
		if (this.vaultFolderSelect) {
			const folderOptions: { value: string; label: string }[] = [
				{ value: '', label: t('tree.allFolders') },
				...facets.folders.map((folder) => ({
					value: folder,
					label: folder,
				})),
			];
			const selectedFolder = this.vaultFilter.folder;
			if (
				selectedFolder &&
				!facets.folders.includes(selectedFolder) &&
				!folderOptions.some((option) => option.value === selectedFolder)
			) {
				folderOptions.push({
					value: selectedFolder,
					label: selectedFolder,
				});
			}
			this.updateSelectOptions(
				this.vaultFolderSelect,
				folderOptions,
				selectedFolder ?? ''
			);
		}
		if (this.vaultTagSelect) {
			const tagOptions: { value: string; label: string }[] = [
				{ value: '', label: t('tree.allTags') },
				...facets.tags.map((tag) => ({
					value: tag,
					label: `#${tag}`,
				})),
			];
			const selectedTag = this.vaultFilter.tag;
			if (selectedTag && !facets.tags.includes(selectedTag)) {
				tagOptions.push({ value: selectedTag, label: `#${selectedTag}` });
			}
			this.updateSelectOptions(
				this.vaultTagSelect,
				tagOptions,
				selectedTag
			);
		}
	}

	private updateSelectOptions(
		select: HTMLSelectElement,
		options: { value: string; label: string }[],
		selectedValue: string
	): void {
		const signature = options
			.map((option) => `${option.value}\u0001${option.label}`)
			.join('\u0002');
		if (select.dataset.optionsSig !== signature) {
			while (select.firstChild) select.firstChild.remove();
			for (const option of options) {
				select.createEl('option', {
					value: option.value,
					text: option.label,
				});
			}
			select.dataset.optionsSig = signature;
		}
		if (select.value !== selectedValue) select.value = selectedValue;
	}

	private emptyDisplay(reason: TreeEmptyReason): {
		message: string;
		icon: string;
	} {
		switch (reason) {
			case 'noMarkersInNote':
				return { message: t('tree.noMarkersInNote'), icon: MARKER_TREE_ICON };
			case 'excludedNote':
				return { message: t('tree.excludedNote'), icon: MARKER_TREE_ICON };
			case 'filterNoMatches':
				return { message: t('tree.filterNoMatches'), icon: 'search-x' };
			case 'vaultEmpty':
				return { message: t('tree.vaultEmpty'), icon: 'file-question' };
			case 'noMarkersInVault':
				return { message: t('tree.noMarkersInVault'), icon: MARKER_TREE_ICON };
		}
	}

	private activateItem(model: TreeItemModel): void {
		this.activeItemKey = model.key;
		this.renderer.updateCurrentItem(model.key);
		if (model.path) {
			void this.openMarkerInFile(model.path, model.item.line, model.item.ch);
			return;
		}
		const view = this.plugin.getCurrentMarkdownView();
		if (view) this.plugin.revealInEditor(view, model.item.line, model.item.ch);
	}

	private async openMarkerInFile(
		path: string,
		line: number,
		ch: number
	): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		try {
			let leaf: WorkspaceLeaf | null = null;
			for (const candidate of this.app.workspace.getLeavesOfType('markdown')) {
				const view = candidate.view;
				if (view instanceof MarkdownView && view.file?.path === path) {
					leaf = candidate;
					break;
				}
			}
			if (leaf) {
				await this.app.workspace.revealLeaf(leaf);
			} else {
				leaf = this.app.workspace.getLeaf(false);
				await leaf.openFile(file);
			}
			const view =
				leaf && leaf.view instanceof MarkdownView
					? leaf.view
					: this.app.workspace.getActiveViewOfType(MarkdownView);
			if (view) this.plugin.revealInEditor(view, line, ch);
		} catch (error) {
			console.error('Marker Highlighter: failed to open marker location', error);
		}
	}

	private handleTypeRowKeydown(event: KeyboardEvent, key: string): void {
		if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
			return;
		}
		if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
		event.preventDefault();
		event.stopPropagation();
		this.moveVisibleTypeKey(
			key,
			event.key === 'ArrowUp' ? -1 : 1,
			'toggle'
		);
	}

	private moveVisibleTypeKey(
		key: string,
		delta: number,
		focusKind: FocusKind
	): void {
		const visible = this._typeVisibleKeys;
		const nextVisible = moveTypeKeyRelative(visible, key, delta);
		if (nextVisible.join('\u0000') === visible.join('\u0000')) return;
		const nextFull = reorderVisibleTypeKeys(
			this._typeOrder,
			visible,
			nextVisible
		);
		if (!this.applyTypeOrder(nextFull, key, focusKind)) return;
		const nextIndex = this._typeVisibleKeys.indexOf(key);
		const params = {
			name: key,
			index: nextIndex + 1,
			total: this._typeVisibleKeys.length,
		};
		this.announce(
			delta < 0
				? t('tree.movedUp', params)
				: t('tree.movedDown', params)
		);
	}

	private openTypeMenu(trigger: HTMLButtonElement, key: string): void {
		const visible = this._typeVisibleKeys;
		const idx = visible.indexOf(key);
		if (idx < 0) return;
		const menu = new Menu();
		const applyMove = (
			nextVisible: string[],
			direction: 'up' | 'down' | 'edge'
		) => {
			if (nextVisible.join('\u0000') === visible.join('\u0000')) return;
			const nextFull = reorderVisibleTypeKeys(
				this._typeOrder,
				visible,
				nextVisible
			);
			if (!this.applyTypeOrder(nextFull, key, 'more')) return;
			const nextIndex = this._typeVisibleKeys.indexOf(key);
			const params = {
				name: key,
				index: nextIndex + 1,
				total: this._typeVisibleKeys.length,
			};
			this.announce(
				direction === 'up'
					? t('tree.movedUp', params)
					: direction === 'down'
						? t('tree.movedDown', params)
						: t('tree.movedTo', params)
			);
		};

		menu.addItem((item) => {
			item
				.setTitle(t('tree.moveUp'))
				.setIcon('chevron-up')
				.setDisabled(idx <= 0)
				.onClick(() =>
					applyMove(moveTypeKeyRelative(visible, key, -1), 'up')
				);
		});
		menu.addItem((item) => {
			item
				.setTitle(t('tree.moveDown'))
				.setIcon('chevron-down')
				.setDisabled(idx >= visible.length - 1)
				.onClick(() =>
					applyMove(moveTypeKeyRelative(visible, key, 1), 'down')
				);
		});
		menu.addItem((item) => {
			item
				.setTitle(t('tree.moveToTop'))
				.setIcon('chevrons-up')
				.setDisabled(idx <= 0)
				.onClick(() =>
					applyMove(moveTypeKeyToEdge(visible, key, 'top'), 'edge')
				);
		});
		menu.addItem((item) => {
			item
				.setTitle(t('tree.moveToBottom'))
				.setIcon('chevrons-down')
				.setDisabled(idx >= visible.length - 1)
				.onClick(() =>
					applyMove(moveTypeKeyToEdge(visible, key, 'bottom'), 'edge')
				);
		});

		const rect = trigger.getBoundingClientRect();
		menu.showAtPosition({ x: rect.left, y: rect.bottom + 4 });
	}

	// Apply a new full type order: persist it, move the already-rendered group
	// nodes in place (no rescan/rebuild) and keep focus and scroll position.
	private applyTypeOrder(
		nextOrder: string[],
		focusKey?: string,
		focusKind: FocusKind = 'toggle'
	): boolean {
		const prev = this._typeOrder;
		if (
			prev.length === nextOrder.length &&
			prev.every((key, index) => key === nextOrder[index])
		) {
			return false;
		}
		this._typeOrder = nextOrder;
		this.plugin.setMarkerTreeTypeOrder(nextOrder);

		const visibleSet = new Set(this._typeVisibleKeys);
		const nextVisible = nextOrder.filter((key) => visibleSet.has(key));
		this._typeVisibleKeys = nextVisible;
		const container = this._typeGroupsEl;
		if (container && this._typeGroupEls.size > 0) {
			const scrollTop = this.listEl.scrollTop;
			for (const key of nextVisible) {
				const el = this._typeGroupEls.get(key);
				if (el && el.parentElement === container) container.appendChild(el);
			}
			this.listEl.scrollTop = scrollTop;
		}
		if (focusKey) this.focusTypeControl(focusKey, focusKind);
		return true;
	}

	private focusTypeControl(key: string, kind: FocusKind): void {
		const groupEl = this._typeGroupEls.get(key);
		if (!groupEl) return;
		const selector =
			kind === 'more' ? '.marker-tree-type-more' : '.marker-tree-type-toggle';
		const control = groupEl.querySelector<HTMLElement>(selector);
		control?.focus({ preventScroll: true });
	}

	private announce(message: string): void {
		if (!this._statusEl) return;
		if (this._announceTimer) window.clearTimeout(this._announceTimer);
		this._statusEl.setText('');
		this._announceTimer = window.setTimeout(() => {
			this._announceTimer = null;
			this._statusEl?.setText(message);
		}, 30);
	}

	private attachTypeDrag(
		groupEl: HTMLElement,
		handle: HTMLElement,
		key: string
	): void {
		const beginDrag = (startY: number, pointerId: number | null): void => {
			this._typeDragCancel?.();
			const container = this._typeGroupsEl;
			if (!container || !groupEl.isConnected) return;

			const initialVisible = this._typeVisibleKeys.slice();
			const initialIndex = initialVisible.indexOf(key);
			if (initialIndex < 0) return;
			const initialRect = groupEl.getBoundingClientRect();
			const grabOffsetY = startY - initialRect.top;
			const groups: HTMLElement[] = [];
			for (const child of Array.from(container.children)) {
				if (child.classList.contains('marker-tree-type-group')) {
					groups.push(child as HTMLElement);
				}
			}
			const others = groups.filter((el) => el !== groupEl);
			const otherKeys = initialVisible.filter((entry) => entry !== key);
			const originalStyle = groupEl.getAttribute('style');
			const usePointerCapture = pointerId !== null;
			let dragging = false;
			let finished = false;
			let placeholder: HTMLElement | null = null;
			let dropIndex = initialIndex;
			let currentIndex = initialIndex;
			let autoScrollRaf: number | null = null;
			let lastClientY = startY;
			let cancelSelf: () => void;

			const setImportant = (
				el: HTMLElement,
				name: string,
				value: string
			): void => {
				el.style.setProperty(name, value, 'important');
			};

			const cancelAnimations = (el: HTMLElement): void => {
				if (typeof el.getAnimations !== 'function') return;
				for (const animation of el.getAnimations()) animation.cancel();
			};

			// Compare the pointer against the other rows' header centers using
			// layout offsets (offsetTop ignores running FLIP transforms, and
			// header rows keep tall expanded groups predictable to sort).
			const computeDropIndex = (pointerY: number): number => {
				const containerRect = container.getBoundingClientRect();
				const boxTop = containerRect.top + container.clientTop;
				const pointerPos = pointerY - boxTop;
				const centers = others.map((el) => {
					const row = el.querySelector<HTMLElement>(
						'.marker-tree-type-row'
					);
					return row
						? row.offsetTop + row.offsetHeight / 2
						: el.offsetTop + el.offsetHeight / 2;
				});
				return dropIndexFromCenters(centers, pointerPos);
			};

			// Move the dashed slot to the new insertion point and FLIP-slide
			// every affected group (and the slot itself) from its old visual
			// position to its new layout position.
			const movePlaceholder = (index: number): void => {
				if (!placeholder || index === currentIndex) return;
				const target = placeholder;
				const animated: HTMLElement[] = [...others, target];
				const oldTops = new Map<HTMLElement, number>();
				for (const el of animated) {
					oldTops.set(el, el.getBoundingClientRect().top);
				}
				for (const el of animated) cancelAnimations(el);
				container.insertBefore(target, others[index] ?? null);
				currentIndex = index;
				for (const el of animated) {
					const oldTop = oldTops.get(el);
					if (oldTop === undefined) continue;
					const delta = oldTop - el.getBoundingClientRect().top;
					if (Math.abs(delta) < 0.5 || typeof el.animate !== 'function') {
						continue;
					}
					el.animate(
						[
							{ transform: `translateY(${delta}px)` },
							{ transform: 'translateY(0)' },
						],
						{
							duration: 170,
							easing: 'cubic-bezier(0.2, 0, 0, 1)',
						}
					);
				}
			};

			const applyPointer = (clientY: number): void => {
				lastClientY = clientY;
				const containerRect = container.getBoundingClientRect();
				const boxTop = containerRect.top + container.clientTop;
				setImportant(
					groupEl,
					'top',
					`${clientY - grabOffsetY - boxTop}px`
				);
				const nextIndex = computeDropIndex(clientY);
				if (nextIndex !== dropIndex) {
					dropIndex = nextIndex;
					movePlaceholder(dropIndex);
				}
			};

			const startAutoScroll = (): void => {
				const tick = () => {
					if (finished || !dragging) return;
					const list = this.listEl;
					const rect = list.getBoundingClientRect();
					const edge = 28;
					let delta = 0;
					if (lastClientY < rect.top + edge) {
						delta = -Math.ceil((rect.top + edge - lastClientY) / 3);
					} else if (lastClientY > rect.bottom - edge) {
						delta = Math.ceil((lastClientY - (rect.bottom - edge)) / 3);
					}
					if (delta !== 0) {
						const max = Math.max(0, list.scrollHeight - list.clientHeight);
						const step = Math.max(-14, Math.min(14, delta));
						const next = Math.min(max, Math.max(0, list.scrollTop + step));
						if (next !== list.scrollTop) {
							list.scrollTop = next;
							applyPointer(lastClientY);
						}
					}
					autoScrollRaf = window.requestAnimationFrame(tick);
				};
				autoScrollRaf = window.requestAnimationFrame(tick);
			};

			const startDragging = (): void => {
				container.addClass('is-type-reordering');
				this.listEl.addClass('is-type-dragging');
				placeholder = createDiv({ cls: 'marker-tree-type-placeholder' });
				placeholder.style.height = `${initialRect.height}px`;
				container.insertBefore(placeholder, groupEl);

				// Float the real group element itself (row plus its visible
				// children) so it renders in place and tracks the pointer.
				groupEl.addClass('is-dragging');
				const containerRect = container.getBoundingClientRect();
				const boxTop = containerRect.top + container.clientTop;
				const boxLeft = containerRect.left + container.clientLeft;
				setImportant(groupEl, 'position', 'absolute');
				setImportant(groupEl, 'left', `${initialRect.left - boxLeft}px`);
				setImportant(groupEl, 'top', `${initialRect.top - boxTop}px`);
				setImportant(groupEl, 'width', `${initialRect.width}px`);
				setImportant(groupEl, 'margin', '0');
				setImportant(groupEl, 'z-index', '1000');
				setImportant(groupEl, 'pointer-events', 'none');
				setImportant(groupEl, 'transition', 'none');
				setImportant(groupEl, 'will-change', 'top');
			};

			const handleMove = (clientY: number): void => {
				if (finished) return;
				if (!dragging) {
					if (Math.abs(clientY - startY) < 5) return;
					dragging = true;
					startDragging();
					startAutoScroll();
					if (pointerId !== null) {
						try {
							handle.setPointerCapture(pointerId);
						} catch {
							// Best-effort; window listeners still receive moves.
						}
					}
				}
				applyPointer(clientY);
			};

			const finish = (commit: boolean): void => {
				if (finished) return;
				finished = true;
				if (usePointerCapture) {
					window.removeEventListener('pointermove', onPointerMove, true);
					window.removeEventListener('pointerup', onPointerUp, true);
					window.removeEventListener('pointercancel', onPointerCancel, true);
				} else {
					window.removeEventListener('mousemove', onMouseMove, true);
					window.removeEventListener('mouseup', onMouseUp, true);
				}
				window.removeEventListener('keydown', onKeyDown, true);
				window.removeEventListener('blur', onBlur);
				if (this._typeDragCancel === cancelSelf) {
					this._typeDragCancel = null;
				}
				if (autoScrollRaf !== null) {
					window.cancelAnimationFrame(autoScrollRaf);
					autoScrollRaf = null;
				}
				if (pointerId !== null) {
					try {
						handle.releasePointerCapture(pointerId);
					} catch {
						// Capture may never have been acquired.
					}
				}
				for (const el of others) cancelAnimations(el);
				if (placeholder) cancelAnimations(placeholder);
				placeholder?.remove();
				placeholder = null;
				container.removeClass('is-type-reordering');
				this.listEl.removeClass('is-type-dragging');
				groupEl.removeClass('is-dragging');
				if (originalStyle === null) {
					groupEl.removeAttribute('style');
				} else {
					groupEl.setAttribute('style', originalStyle);
				}
				if (!dragging || !commit) {
					this.flushPendingRefresh();
					return;
				}
				const nextVisible = otherKeys.slice();
				nextVisible.splice(dropIndex, 0, key);
				if (nextVisible.join('\u0000') !== initialVisible.join('\u0000')) {
					const nextFull = reorderVisibleTypeKeys(
						this._typeOrder,
						initialVisible,
						nextVisible
					);
					if (this.applyTypeOrder(nextFull, key, 'toggle')) {
						const nextIndex = this._typeVisibleKeys.indexOf(key);
						this.announce(
							t('tree.movedTo', {
								name: key,
								index: nextIndex + 1,
								total: this._typeVisibleKeys.length,
							})
						);
					}
				}
				this.flushPendingRefresh();
			};

			const onMouseMove = (moveEvent: MouseEvent) => {
				moveEvent.preventDefault();
				handleMove(moveEvent.clientY);
			};
			const onMouseUp = (upEvent: MouseEvent) => {
				if (upEvent.button !== 0) return;
				finish(true);
			};
			const onPointerMove = (moveEvent: PointerEvent) => {
				if (moveEvent.pointerId !== pointerId) return;
				moveEvent.preventDefault();
				handleMove(moveEvent.clientY);
			};
			const onPointerUp = (upEvent: PointerEvent) => {
				if (upEvent.pointerId !== pointerId) return;
				finish(true);
			};
			const onPointerCancel = (cancelEvent: PointerEvent) => {
				if (cancelEvent.pointerId !== pointerId) return;
				finish(false);
			};
			const onKeyDown = (keyEvent: KeyboardEvent) => {
				if (keyEvent.key !== 'Escape') return;
				keyEvent.preventDefault();
				keyEvent.stopPropagation();
				finish(false);
			};
			const onBlur = () => finish(false);
			cancelSelf = () => finish(false);

			this._typeDragCancel = cancelSelf;
			if (usePointerCapture) {
				window.addEventListener('pointermove', onPointerMove, true);
				window.addEventListener('pointerup', onPointerUp, true);
				window.addEventListener('pointercancel', onPointerCancel, true);
			} else {
				window.addEventListener('mousemove', onMouseMove, true);
				window.addEventListener('mouseup', onMouseUp, true);
			}
			window.addEventListener('keydown', onKeyDown, true);
			window.addEventListener('blur', onBlur);
		};

		// Never let the browser start its own native drag from the handle.
		handle.addEventListener('dragstart', (event) => event.preventDefault());
		// Mouse uses the classic mouse event path; touch and pen use pointer
		// events, matching the settings card drag implementation.
		handle.addEventListener('mousedown', (event) => {
			if (event.button !== 0) return;
			event.preventDefault();
			event.stopPropagation();
			beginDrag(event.clientY, null);
		});
		handle.addEventListener('pointerdown', (event) => {
			if (event.pointerType === 'mouse') return;
			event.preventDefault();
			event.stopPropagation();
			beginDrag(event.clientY, event.pointerId);
		});
	}

	private flushPendingRefresh(): void {
		if (!this._pendingRefresh) return;
		this._pendingRefresh = false;
		this.refreshTree();
	}
}
