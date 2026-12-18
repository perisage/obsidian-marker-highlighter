import { ItemView, Menu, setIcon, type WorkspaceLeaf } from 'obsidian';
import { collectMarkersFromText } from '../core/collect';
import { MARKER_TREE_ICON, VIEW_TYPE_MARKER_TREE } from '../core/constants';
import {
	groupMarkersByType,
	mergeTypeOrder,
	moveTypeKeyRelative,
	moveTypeKeyToEdge,
	reorderVisibleTypeKeys,
} from '../core/grouping';
import { dropIndexFromCenters } from '../core/order';
import { buildInlineStyle, tagClasses } from '../core/style';
import { MarkerTreeExpansionState } from '../core/ui-state';
import {
	filterMarkerTree,
	normalizeTreeFilterQuery,
} from '../core/tree-filter';
import { refreshLocale, t } from '../i18n';
import type {
	CompiledMatcher,
	MarkerHighlighterSettings,
	MarkerTreeItem,
	MarkerTreeScan,
} from '../core/types';
import type MarkerHighlighterPlugin from '../main';

type FocusKind = 'toggle' | 'more';

export class MarkerTreeView extends ItemView {
	plugin: MarkerHighlighterPlugin;
	// Headings start collapsed and types start expanded; switching notes
	// resets the expansion state while refreshes of the same note keep it.
	private expansion = new MarkerTreeExpansionState();
	// Filtered results expand headings by default; this state is temporary
	// and discarded when the filter is cleared so normal expansion returns.
	private filterExpansion = new MarkerTreeExpansionState(true);
	private filterQuery = '';
	private _refreshTimer: number | null = null;
	private _pendingRefresh = false;
	private _typeOrder: string[] = [];
	private _typeVisibleKeys: string[] = [];
	private _typeGroupsEl: HTMLElement | null = null;
	private _typeGroupEls = new Map<string, HTMLElement>();
	private _typeDragCancel: (() => void) | null = null;
	private _statusEl: HTMLElement | null = null;
	private _announceTimer: number | null = null;
	private modeButtons: {
		heading: HTMLButtonElement;
		type: HTMLButtonElement;
	} | null = null;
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
		this.contentEl.empty();
		this.contentEl.addClass('marker-tree-view');

		const toolbar = this.contentEl.createDiv({ cls: 'marker-tree-toolbar' });
		const titleWrap = toolbar.createDiv({ cls: 'marker-tree-title-wrap' });
		const titleIcon = titleWrap.createSpan({ cls: 'marker-tree-title-icon' });
		setIcon(titleIcon, MARKER_TREE_ICON);
		titleWrap.createSpan({ cls: 'marker-tree-title', text: t('tree.title') });
		this.countEl = titleWrap.createSpan({ cls: 'marker-tree-count', text: '0' });

		const modeSwitch = toolbar.createDiv({ cls: 'marker-tree-mode-switch' });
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
		refreshBtn.addEventListener('click', () => this.refreshTree());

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
		const applyFilter = (): void => {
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

		this.listEl = this.contentEl.createDiv({ cls: 'marker-tree-list' });
		this._statusEl = this.contentEl.createDiv({
			cls: 'marker-tree-sr-status',
			attr: { role: 'status', 'aria-live': 'polite' },
		});

		this.registerEvent(
			this.app.workspace.on('active-leaf-change', () => {
				this.scheduleRefresh(30);
			})
		);
		this.registerEvent(
			this.app.workspace.on('file-open', () => {
				this.scheduleRefresh(30);
			})
		);
		this.registerEvent(
			this.app.workspace.on('editor-change', () => {
				this.scheduleRefresh(250);
			})
		);
		this.registerEvent(
			this.app.vault.on('modify', (file) => {
				const view = this.plugin.getCurrentMarkdownView();
				if (view && view.file === file) this.scheduleRefresh(200);
			})
		);
		this.registerEvent(
			this.app.metadataCache.on('changed', (file) => {
				const view = this.plugin.getCurrentMarkdownView();
				if (view && view.file === file) this.scheduleRefresh(250);
			})
		);

		this.refreshTree();
	}

	async onClose(): Promise<void> {
		if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
		this._refreshTimer = null;
		if (this._announceTimer) window.clearTimeout(this._announceTimer);
		this._announceTimer = null;
		this._typeDragCancel?.();
		this._typeDragCancel = null;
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

	private activeExpansion(): MarkerTreeExpansionState {
		return normalizeTreeFilterQuery(this.filterQuery)
			? this.filterExpansion
			: this.expansion;
	}

	private syncModeButtons(): void {
		if (!this.modeButtons) return;
		const mode = this.getGroupMode();
		for (const key of ['heading', 'type'] as const) {
			const btn = this.modeButtons[key];
			if (!btn) continue;
			const active = key === mode;
			btn.toggleClass('is-active', active);
			btn.setAttribute('aria-pressed', String(active));
		}
	}

	private setGroupMode(mode: 'heading' | 'type'): void {
		const next = mode === 'type' ? 'type' : 'heading';
		if (this.plugin.settings.treeMode !== next) {
			this.plugin.settings.treeMode = next;
			void this.plugin.saveSettings();
		}
		this.refreshTree();
	}

	refreshTree(): void {
		if (!this.listEl) return;
		// Rebuilding the list mid-drag would detach the dragged row; defer the
		// refresh until the drag finishes or is cancelled.
		if (this._typeDragCancel) {
			this._pendingRefresh = true;
			return;
		}
		this.syncModeButtons();
		this._typeVisibleKeys = [];
		this._typeGroupsEl = null;
		this._typeGroupEls.clear();

		const view = this.plugin.getCurrentMarkdownView();
		const file = view && view.file;
		const path = file ? file.path : null;

		if (this.expansion.syncPath(path)) {
			this._typeOrder = [];
			this.filterExpansion = new MarkerTreeExpansionState(true);
		}

		if (!view || !file) {
			this.countEl.setText('0');
			this.renderEmpty(t('tree.noActiveNote'), 'file-question');
			return;
		}

		const compiled: CompiledMatcher | null = this.plugin.runtime
			? this.plugin.runtime.compiled
			: null;
		if (!compiled || !compiled.entries || compiled.entries.length === 0) {
			this.countEl.setText('0');
			this.renderEmpty(t('tree.noMarkersEnabled'), MARKER_TREE_ICON);
			return;
		}

		const text =
			typeof view.getViewData === 'function'
				? view.getViewData()
				: view.editor
					? view.editor.getValue()
					: '';
		const source: MarkerTreeScan = collectMarkersFromText(text, compiled);
		const filterActive = normalizeTreeFilterQuery(this.filterQuery) !== '';
		const tree: MarkerTreeScan = filterMarkerTree(
			source,
			this.filterQuery
		);
		this.countEl.setText(
			filterActive ? `${tree.total}/${source.total}` : String(tree.total)
		);

		if (source.total === 0) {
			this.renderEmpty(t('tree.noMarkersInNote'), MARKER_TREE_ICON);
			return;
		}
		if (tree.total === 0) {
			this.renderEmpty(t('tree.filterNoMatches'), 'search-x');
			return;
		}

		this.listEl.empty();
		const expansion = this.activeExpansion();
		const root = this.listEl.createDiv({
			cls: 'marker-tree-node marker-tree-root-node',
		});

		const rootRow = root.createDiv({ cls: 'marker-tree-row marker-tree-root-row' });
		const rootChevron = rootRow.createSpan({ cls: 'marker-tree-chevron' });
		setIcon(rootChevron, 'chevron-right');
		if (expansion.rootExpanded) rootChevron.addClass('is-expanded');
		const fileIcon = rootRow.createSpan({ cls: 'marker-tree-file-icon' });
		setIcon(fileIcon, 'file-text');
		rootRow.createSpan({
			cls: 'marker-tree-root-label',
			text: file.basename,
			attr: { title: file.path },
		});
		rootRow.createSpan({ cls: 'marker-tree-badge', text: String(tree.total) });
		rootRow.addEventListener('click', () => {
			expansion.toggleRoot();
			this.refreshTree();
		});

		if (!expansion.rootExpanded) return;

		const groupsEl = root.createDiv({ cls: 'marker-tree-children' });

		if (this.getGroupMode() === 'type') {
			this.renderTypeMode(groupsEl, tree, compiled);
			return;
		}
		this._typeVisibleKeys = [];

		for (const group of tree.groups) {
			const groupEl = groupsEl.createDiv({
				cls: 'marker-tree-node marker-tree-heading-group',
			});
			const expanded = expansion.isHeadingExpanded(group.key);

			const headingRow = groupEl.createDiv({
				cls: 'marker-tree-row marker-tree-heading-row',
			});
			const chevron = headingRow.createSpan({ cls: 'marker-tree-chevron' });
			setIcon(chevron, 'chevron-right');
			if (expanded) chevron.addClass('is-expanded');

			if (group.level > 0) {
				headingRow.createSpan({
					cls: 'marker-tree-heading-level',
					text: `H${group.level}`,
				});
			}
			const headingText =
				group.level > 0
					? group.text || t('tree.untitledHeading')
					: t('tree.noHeading');
			headingRow.createSpan({
				cls: 'marker-tree-heading-text',
				text: headingText,
				attr: { title: headingText },
			});
			headingRow.createSpan({
				cls: 'marker-tree-badge',
				text: String(group.items.length),
			});
			headingRow.addEventListener('click', () => {
				expansion.toggleHeading(group.key);
				this.refreshTree();
			});

			if (!expanded) continue;

			const itemsEl = groupEl.createDiv({
				cls: 'marker-tree-children marker-tree-items',
			});
			for (const item of group.items) {
				itemsEl.appendChild(this.createMarkerRow(item));
			}
		}
	}

	private renderTypeMode(
		groupsEl: HTMLElement,
		tree: MarkerTreeScan,
		compiled: CompiledMatcher
	): void {
		const expansion = this.activeExpansion();
		const savedOrder = this.plugin.settings
			? this.plugin.settings.treeTypeOrder
			: [];
		const typeGroups = groupMarkersByType(tree, compiled, savedOrder);
		const visibleKeys = typeGroups.map((group) => group.key);
		this._typeOrder = mergeTypeOrder(savedOrder, visibleKeys);
		this._typeVisibleKeys = visibleKeys;
		this._typeGroupsEl = groupsEl;
		this._typeGroupEls.clear();

		for (const group of typeGroups) {
			const expanded = expansion.isTypeExpanded(group.key);
			const groupEl = groupsEl.createDiv({
				cls: 'marker-tree-node marker-tree-type-group',
			});
			groupEl.dataset.typeKey = group.key;
			this._typeGroupEls.set(group.key, groupEl);
			const row = groupEl.createDiv({
				cls: 'marker-tree-row marker-tree-type-row',
			});
			row.dataset.typeKey = group.key;

			const entryItem = group.entry.item;
			const rawKeyword =
				String(entryItem.name || group.key).trim() || group.key;
			// Type rows are group headers, not marker items: tint the row with
			// the marker color and use an accent bar plus a bold label.
			row.setAttribute('style', buildInlineStyle(entryItem));

			const toggle = row.createEl('button', {
				cls: 'marker-tree-type-toggle',
				attr: {
					type: 'button',
					'aria-expanded': String(expanded),
					'aria-label': t('tree.countAria', {
						name: rawKeyword,
						count: group.items.length,
					}),
					title: expanded ? t('tree.collapse') : t('tree.expand'),
				},
			});
			const chevron = toggle.createSpan({ cls: 'marker-tree-chevron' });
			setIcon(chevron, 'chevron-right');
			if (expanded) chevron.addClass('is-expanded');
			toggle.createSpan({ cls: 'marker-tree-type-swatch' });
			toggle.createSpan({
				cls: 'marker-tree-type-label',
				text: rawKeyword,
				attr: { title: rawKeyword },
			});
			toggle.createSpan({
				cls: 'marker-tree-badge',
				text: String(group.items.length),
			});
			toggle.addEventListener('click', (event) => {
				event.stopPropagation();
				expansion.toggleType(group.key);
				const scrollTop = this.listEl.scrollTop;
				this.refreshTree();
				this.listEl.scrollTop = scrollTop;
				this.focusTypeControl(group.key, 'toggle');
			});

			const handle = row.createSpan({
				cls: 'marker-tree-drag-handle',
				attr: {
					'aria-hidden': 'true',
					title: t('tree.dragToReorder'),
				},
			});
			setIcon(handle, 'grip-vertical');
			this.attachTypeDrag(groupEl, handle, group.key);

			const more = row.createEl('button', {
				cls: 'marker-tree-type-more',
				attr: {
					type: 'button',
					'aria-label': t('tree.reorderAria', { name: rawKeyword }),
					'aria-haspopup': 'menu',
					title: t('tree.reorderOptions'),
				},
			});
			setIcon(more, 'more-vertical');
			more.addEventListener('click', (event) => {
				event.preventDefault();
				event.stopPropagation();
				this.openTypeMenu(more, group.key);
			});

			row.addEventListener('keydown', (event) => {
				if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
					return;
				}
				if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
				event.preventDefault();
				event.stopPropagation();
				this.moveVisibleTypeKey(
					group.key,
					event.key === 'ArrowUp' ? -1 : 1,
					'toggle'
				);
			});

			if (!expanded) continue;
			const itemsEl = groupEl.createDiv({
				cls: 'marker-tree-children marker-tree-items',
			});
			for (const item of group.items) {
				itemsEl.appendChild(this.createMarkerRow(item));
			}
		}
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
		void this.plugin.setMarkerTreeTypeOrder(nextOrder);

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

	private createMarkerRow(item: MarkerTreeItem): HTMLElement {
		const row = createDiv();
		row.className = 'marker-tree-row marker-tree-item-row';
		row.setAttribute('role', 'button');
		row.tabIndex = 0;
		row.title = item.fullLine || `${item.matched} ${item.rest}`.trim();

		const keyword = createSpan();
		keyword.className = `${tagClasses(item.entry.item)} marker-tree-keyword`;
		keyword.setAttribute('style', buildInlineStyle(item.entry.item));
		// Show the configured keyword that matched so each badge reflects the
		// keyword variant while the marker's style stays shared.
		keyword.textContent = item.entry.core || item.matched;
		row.appendChild(keyword);

		const content = createSpan();
		content.className = 'marker-tree-content';
		content.textContent = item.summary || '';
		if (item.summary) content.title = item.rest || item.summary;
		row.appendChild(content);

		const jump = () => {
			const view = this.plugin.getCurrentMarkdownView();
			if (view) this.plugin.revealInEditor(view, item.line, item.ch);
		};
		row.addEventListener('click', jump);
		row.addEventListener('keydown', (event) => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				jump();
			}
		});
		return row;
	}

	private renderEmpty(message: string, iconName: string): void {
		this.listEl.empty();
		const empty = this.listEl.createDiv({ cls: 'marker-tree-empty' });
		const icon = empty.createDiv({ cls: 'marker-tree-empty-icon' });
		setIcon(icon, iconName);
		empty.createSpan({ text: message });
	}
}
