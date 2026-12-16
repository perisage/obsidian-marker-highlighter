import { ItemView, setIcon, type WorkspaceLeaf } from 'obsidian';
import { collectTodosFromText } from '../core/collect';
import { TODO_TREE_ICON_ID, VIEW_TYPE_TODO_TREE } from '../core/constants';
import { groupTodosByType, moveTypeKey } from '../core/grouping';
import { buildInlineStyle, tagClasses } from '../core/style';
import type {
	CompiledMatcher,
	MarkerHighlighterSettings,
	TodoTreeItem,
	TodoTreeScan,
} from '../core/types';
import type MarkerHighlighterPlugin from '../main';

export class TodoTreeView extends ItemView {
	plugin: MarkerHighlighterPlugin;
	private expandedHeadings = new Set<string>();
	// Types in "Group by todo type" are expanded by default; this set only
	// tracks the ones the user explicitly collapsed.
	private collapsedTypes = new Set<string>();
	private rootExpanded = true;
	private _renderedPath: string | null = null;
	private _refreshTimer: number | null = null;
	private _dragTypeKey: string | null = null;
	private _suppressTypeClick = false;
	private _currentTypeOrder: string[] = [];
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
		return VIEW_TYPE_TODO_TREE;
	}

	getDisplayText(): string {
		return 'Todo tree';
	}

	getIcon(): string {
		return TODO_TREE_ICON_ID;
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass('todo-tree-view');

		const toolbar = this.contentEl.createDiv({ cls: 'todo-tree-toolbar' });
		const titleWrap = toolbar.createDiv({ cls: 'todo-tree-title-wrap' });
		const titleIcon = titleWrap.createSpan({ cls: 'todo-tree-title-icon' });
		setIcon(titleIcon, TODO_TREE_ICON_ID);
		titleWrap.createSpan({ cls: 'todo-tree-title', text: 'Todo tree' });
		this.countEl = titleWrap.createSpan({ cls: 'todo-tree-count', text: '0' });

		const modeSwitch = toolbar.createDiv({ cls: 'todo-tree-mode-switch' });
		const makeModeButton = (
			mode: 'heading' | 'type',
			iconName: string,
			label: string
		): HTMLButtonElement => {
			const btn = modeSwitch.createEl('button', {
				cls: 'todo-tree-mode-btn',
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
			// groups todos by todo type, so it reuses the Todo Tree icon.
			heading: makeModeButton('heading', 'list-tree', 'Group by heading'),
			type: makeModeButton('type', TODO_TREE_ICON_ID, 'Group by todo type'),
		};
		this.syncModeButtons();

		const refreshBtn = toolbar.createEl('button', {
			cls: 'todo-tree-icon-button',
			attr: {
				type: 'button',
				'aria-label': 'Refresh todo tree',
				title: 'Refresh todo tree',
			},
		});
		setIcon(refreshBtn, 'refresh-cw');
		refreshBtn.addEventListener('click', () => this.refreshTree());

		this.listEl = this.contentEl.createDiv({ cls: 'todo-tree-list' });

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
		this.syncModeButtons();

		const view = this.plugin.getCurrentMarkdownView();
		const file = view && view.file;
		const path = file ? file.path : null;

		if (this._renderedPath !== path) {
			this._renderedPath = path;
			this.expandedHeadings.clear();
			this.collapsedTypes.clear();
			this.rootExpanded = true;
			this._currentTypeOrder = [];
			this._dragTypeKey = null;
		}

		if (!view || !file) {
			this.countEl.setText('0');
			this.renderEmpty('No active Markdown note.', 'file-question');
			return;
		}

		const compiled: CompiledMatcher | null = this.plugin.runtime
			? this.plugin.runtime.compiled
			: null;
		if (!compiled || !compiled.entries || compiled.entries.length === 0) {
			this.countEl.setText('0');
			this.renderEmpty('No highlighters enabled.', TODO_TREE_ICON_ID);
			return;
		}

		const text =
			typeof view.getViewData === 'function'
				? view.getViewData()
				: view.editor
					? view.editor.getValue()
					: '';
		const tree: TodoTreeScan = collectTodosFromText(text, compiled);
		this.countEl.setText(String(tree.total));

		if (tree.total === 0) {
			this.renderEmpty('No todos in this note.', TODO_TREE_ICON_ID);
			return;
		}

		this.listEl.empty();
		const root = this.listEl.createDiv({
			cls: 'todo-tree-node todo-tree-root-node',
		});

		const rootRow = root.createDiv({ cls: 'todo-tree-row todo-tree-root-row' });
		const rootChevron = rootRow.createSpan({ cls: 'todo-tree-chevron' });
		setIcon(rootChevron, 'chevron-right');
		if (this.rootExpanded) rootChevron.addClass('is-expanded');
		const fileIcon = rootRow.createSpan({ cls: 'todo-tree-file-icon' });
		setIcon(fileIcon, 'file-text');
		rootRow.createSpan({
			cls: 'todo-tree-root-label',
			text: file.basename,
			attr: { title: file.path },
		});
		rootRow.createSpan({ cls: 'todo-tree-badge', text: String(tree.total) });
		rootRow.addEventListener('click', () => {
			this.rootExpanded = !this.rootExpanded;
			this.refreshTree();
		});

		if (!this.rootExpanded) return;

		const groupsEl = root.createDiv({ cls: 'todo-tree-children' });

		if (this.getGroupMode() === 'type') {
			this.renderTypeMode(groupsEl, tree, compiled);
			return;
		}
		this._currentTypeOrder = [];

		for (const group of tree.groups) {
			const groupEl = groupsEl.createDiv({
				cls: 'todo-tree-node todo-tree-heading-group',
			});
			const expanded = this.expandedHeadings.has(group.key);

			const headingRow = groupEl.createDiv({
				cls: 'todo-tree-row todo-tree-heading-row',
			});
			const chevron = headingRow.createSpan({ cls: 'todo-tree-chevron' });
			setIcon(chevron, 'chevron-right');
			if (expanded) chevron.addClass('is-expanded');

			if (group.level > 0) {
				headingRow.createSpan({
					cls: 'todo-tree-heading-level',
					text: `H${group.level}`,
				});
			}
			headingRow.createSpan({
				cls: 'todo-tree-heading-text',
				text: group.text,
				attr: { title: group.text },
			});
			headingRow.createSpan({
				cls: 'todo-tree-badge',
				text: String(group.items.length),
			});
			headingRow.addEventListener('click', () => {
				if (this.expandedHeadings.has(group.key)) {
					this.expandedHeadings.delete(group.key);
				} else {
					this.expandedHeadings.add(group.key);
				}
				this.refreshTree();
			});

			if (!expanded) continue;

			const itemsEl = groupEl.createDiv({
				cls: 'todo-tree-children todo-tree-items',
			});
			for (const item of group.items) {
				itemsEl.appendChild(this.createTodoRow(item));
			}
		}
	}

	private renderTypeMode(
		groupsEl: HTMLElement,
		tree: TodoTreeScan,
		compiled: CompiledMatcher
	): void {
		const typeGroups = groupTodosByType(
			tree,
			compiled,
			this.plugin.settings ? this.plugin.settings.treeTypeOrder : []
		);
		this._currentTypeOrder = typeGroups.map((group) => group.key);

		for (const group of typeGroups) {
			const expanded = !this.collapsedTypes.has(group.key);
			const groupEl = groupsEl.createDiv({
				cls: 'todo-tree-node todo-tree-type-group',
			});
			const row = groupEl.createDiv({ cls: 'todo-tree-row todo-tree-type-row' });
			row.setAttribute('draggable', 'true');
			row.dataset.typeKey = group.key;
			row.title = 'Click to expand or collapse · drag to reorder';

			const chevron = row.createSpan({ cls: 'todo-tree-chevron' });
			setIcon(chevron, 'chevron-right');
			if (expanded) chevron.addClass('is-expanded');

			const rawKeyword =
				String(group.entry.item.keyword || group.key).trim() || group.key;
			const keyword = row.createSpan({
				cls: `${tagClasses(group.entry.item)} todo-tree-type-keyword`,
				text: rawKeyword,
				attr: { title: rawKeyword },
			});
			keyword.setAttribute('style', buildInlineStyle(group.entry.item));
			row.createSpan({ cls: 'todo-tree-badge', text: String(group.items.length) });

			const handle = row.createSpan({
				cls: 'todo-tree-drag-handle',
				attr: { 'aria-hidden': 'true', title: 'Drag to reorder' },
			});
			setIcon(handle, 'grip-vertical');

			row.addEventListener('click', () => {
				if (this._suppressTypeClick) return;
				if (this.collapsedTypes.has(group.key)) {
					this.collapsedTypes.delete(group.key);
				} else {
					this.collapsedTypes.add(group.key);
				}
				this.refreshTree();
			});
			this.attachTypeDrag(row, group.key);

			if (!expanded) continue;
			const itemsEl = groupEl.createDiv({
				cls: 'todo-tree-children todo-tree-items',
			});
			for (const item of group.items) {
				itemsEl.appendChild(this.createTodoRow(item));
			}
		}
	}

	private attachTypeDrag(row: HTMLElement, key: string): void {
		const clearIndicators = () => {
			if (!this.listEl) return;
			this.listEl.querySelectorAll<HTMLElement>('.todo-tree-type-row').forEach((el) => {
				el.removeClass('is-dragging');
				el.removeClass('is-drop-before');
				el.removeClass('is-drop-after');
			});
		};

		row.addEventListener('dragstart', (event) => {
			if (!event.dataTransfer) return;
			event.stopPropagation();
			this._dragTypeKey = key;
			this._suppressTypeClick = true;
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', key);
			row.addClass('is-dragging');
		});

		row.addEventListener('dragend', () => {
			this._dragTypeKey = null;
			clearIndicators();
			window.setTimeout(() => {
				this._suppressTypeClick = false;
			}, 80);
		});

		row.addEventListener('dragover', (event) => {
			if (!this._dragTypeKey || this._dragTypeKey === key) return;
			event.preventDefault();
			event.stopPropagation();
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
			const rect = row.getBoundingClientRect();
			const before = event.clientY < rect.top + rect.height / 2;
			row.toggleClass('is-drop-before', before);
			row.toggleClass('is-drop-after', !before);
		});

		row.addEventListener('dragleave', (event) => {
			const related = event.relatedTarget as Node | null;
			if (related && row.contains(related)) return;
			row.removeClass('is-drop-before');
			row.removeClass('is-drop-after');
		});

		row.addEventListener('drop', (event) => {
			if (!this._dragTypeKey || this._dragTypeKey === key) return;
			event.preventDefault();
			event.stopPropagation();
			const rect = row.getBoundingClientRect();
			const before = event.clientY < rect.top + rect.height / 2;
			const fromKey = this._dragTypeKey;
			this._dragTypeKey = null;
			clearIndicators();
			window.setTimeout(() => {
				this._suppressTypeClick = false;
			}, 120);

			const nextOrder = moveTypeKey(this._currentTypeOrder, fromKey, key, before);
			if (nextOrder.join('\u0000') === this._currentTypeOrder.join('\u0000')) return;
			this._currentTypeOrder = nextOrder;
			void this.plugin.setTodoTreeTypeOrder(nextOrder);
			this.refreshTree();
		});
	}

	private createTodoRow(item: TodoTreeItem): HTMLElement {
		const row = createDiv();
		row.className = 'todo-tree-row todo-tree-item-row';
		row.setAttribute('role', 'button');
		row.tabIndex = 0;
		row.title = item.fullLine || `${item.matched} ${item.rest}`.trim();

		const keyword = createSpan();
		keyword.className = `${tagClasses(item.entry.item)} todo-tree-keyword`;
		keyword.setAttribute('style', buildInlineStyle(item.entry.item));
		keyword.textContent = item.matched;
		row.appendChild(keyword);

		const content = createSpan();
		content.className = 'todo-tree-content';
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
		const empty = this.listEl.createDiv({ cls: 'todo-tree-empty' });
		const icon = empty.createDiv({ cls: 'todo-tree-empty-icon' });
		setIcon(icon, iconName);
		empty.createSpan({ text: message });
	}
}
