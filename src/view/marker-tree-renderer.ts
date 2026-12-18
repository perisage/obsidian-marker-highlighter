import { setIcon } from 'obsidian';
import { buildInlineStyle, tagClasses } from '../core/style';
import { planKeyedUpdate } from '../core/tree-diff';
import type {
	MarkerTreeViewModel,
	TreeGroupModel,
	TreeItemModel,
	TreeRootModel,
} from '../core/tree-model';
import { t } from '../i18n';

export interface MarkerTreeRenderHandlers {
	onToggleRoot(): void;
	onToggleHeading(key: string): void;
	onToggleType(key: string): void;
	onToggleVaultFile(path: string): void;
	onActivateItem(item: TreeItemModel): void;
	onAttachTypeDrag(groupEl: HTMLElement, handle: HTMLElement, key: string): void;
	onOpenTypeMenu(trigger: HTMLButtonElement, key: string): void;
	onTypeRowKeydown(event: KeyboardEvent, key: string): void;
	isCurrentItem(key: string): boolean;
}

export interface TreeEmptyDisplay {
	message: string;
	icon: string;
}

interface DesiredNode {
	key: string;
	signature: string;
	create: () => HTMLElement;
	update?: (el: HTMLElement) => void;
}

/**
 * Reconciles a container's direct children against keyed desired nodes:
 * unchanged nodes keep their DOM identity, changed nodes are recreated, and
 * nodes are moved only when their order differs.
 */
class KeyedReconciler {
	private records = new Map<string, { el: HTMLElement; signature: string }>();

	constructor(private container: HTMLElement) {}

	update(desired: DesiredNode[]): void {
		const plan = planKeyedUpdate(
			Array.from(this.records.entries(), ([key, record]) => ({
				key,
				signature: record.signature,
			})),
			desired.map((entry) => ({
				key: entry.key,
				signature: entry.signature,
			}))
		);
		for (const key of plan.remove) {
			const record = this.records.get(key);
			if (record) {
				record.el.remove();
				this.records.delete(key);
			}
		}
		const desiredByKey = new Map(desired.map((entry) => [entry.key, entry]));
		for (const key of [...plan.create, ...plan.update]) {
			const entry = desiredByKey.get(key);
			if (!entry) continue;
			const previous = this.records.get(key);
			const el = entry.create();
			el.dataset.key = key;
			if (previous) previous.el.remove();
			this.records.set(key, { el, signature: entry.signature });
		}
		desired.forEach((entry, index) => {
			const record = this.records.get(entry.key);
			if (!record) return;
			entry.update?.(record.el);
			const current = this.container.children[index] ?? null;
			if (current !== record.el) {
				this.container.insertBefore(record.el, current);
			}
		});
	}

	clear(): void {
		for (const record of this.records.values()) record.el.remove();
		this.records.clear();
	}
}

interface GroupContent {
	reconciler: KeyedReconciler;
}

interface RootRecord {
	key: string;
	signature: string;
	el: HTMLElement;
	expanded: boolean;
	childrenEl: HTMLElement | null;
	groupsReconciler: KeyedReconciler | null;
}

interface FocusSnapshot {
	key: string;
}

/**
 * Imperative DOM renderer for the Marker Tree. All rows are rendered from a
 * pure view model and reconciled by key so refreshes preserve scroll, focus
 * and existing node identity (required by type drag reordering).
 */
export class MarkerTreeRenderer {
	private topReconciler: KeyedReconciler;
	private rootRecord: RootRecord | null = null;
	private groupContents = new WeakMap<HTMLElement, GroupContent>();
	private emptyEl: HTMLElement | null = null;
	private emptyMessage = '';
	private typeGroupEls = new Map<string, HTMLElement>();
	private typeGroupsContainer: HTMLElement | null = null;
	private itemRowEls = new Map<string, HTMLElement>();

	constructor(
		private listEl: HTMLElement,
		private handlers: MarkerTreeRenderHandlers
	) {
		this.topReconciler = new KeyedReconciler(listEl);
	}

	getTypeGroupEls(): Map<string, HTMLElement> {
		return this.typeGroupEls;
	}

	getTypeGroupsContainer(): HTMLElement | null {
		return this.typeGroupsContainer;
	}

	updateCurrentItem(key: string | null): void {
		for (const [itemKey, el] of this.itemRowEls) {
			el.classList.toggle('is-current', itemKey === key);
		}
	}

	render(model: MarkerTreeViewModel | null, empty: TreeEmptyDisplay | null): void {
		const scrollTop = this.listEl.scrollTop;
		const focus = this.captureFocus();
		this.typeGroupEls.clear();
		this.typeGroupsContainer = null;
		this.itemRowEls.clear();

		if (empty || !model) {
			this.clearTree();
			this.showEmpty(empty);
			this.listEl.scrollTop = scrollTop;
			return;
		}
		this.removeEmpty();

		if (model.root) {
			this.topReconciler.clear();
			this.renderRoot(model.root, model.groups);
		} else {
			this.destroyRoot();
			this.renderGroupsInto(this.listEl, model.groups, true);
		}
		this.listEl.scrollTop = scrollTop;
		if (focus) this.restoreFocus(focus);
	}

	private el<K extends keyof HTMLElementTagNameMap>(
		tag: K,
		className?: string
	): HTMLElementTagNameMap[K] {
		return createEl(tag, className ? { cls: className } : undefined);
	}

	private captureFocus(): FocusSnapshot | null {
		const active = this.listEl.ownerDocument.activeElement as HTMLElement | null;
		if (!active || !this.listEl.contains(active)) {
			return null;
		}
		const key = active.dataset ? active.dataset.focusKey : undefined;
		return key ? { key } : null;
	}

	private restoreFocus(snapshot: FocusSnapshot): void {
		const candidates =
			this.listEl.querySelectorAll<HTMLElement>('[data-focus-key]');
		for (const el of Array.from(candidates)) {
			if (el.dataset.focusKey === snapshot.key && el.isConnected) {
				el.focus({ preventScroll: true });
				return;
			}
		}
	}

	private clearTree(): void {
		this.topReconciler.clear();
		this.destroyRoot();
	}

	private destroyRoot(): void {
		if (this.rootRecord) {
			this.rootRecord.el.remove();
			this.rootRecord = null;
		}
	}

	private showEmpty(empty: TreeEmptyDisplay | null): void {
		if (!empty) {
			this.removeEmpty();
			return;
		}
		if (this.emptyEl && this.emptyMessage === empty.message) return;
		this.removeEmpty();
		const wrap = this.el('div', 'marker-tree-empty');
		const icon = this.el('div', 'marker-tree-empty-icon');
		setIcon(icon, empty.icon);
		wrap.appendChild(icon);
		const text = this.el('span');
		text.textContent = empty.message;
		wrap.appendChild(text);
		this.listEl.appendChild(wrap);
		this.emptyEl = wrap;
		this.emptyMessage = empty.message;
	}

	private removeEmpty(): void {
		if (!this.emptyEl) return;
		this.emptyEl.remove();
		this.emptyEl = null;
		this.emptyMessage = '';
	}

	private renderRoot(root: TreeRootModel, groups: TreeGroupModel[]): void {
		if (
			!this.rootRecord ||
			this.rootRecord.key !== root.key ||
			this.rootRecord.signature !== root.signature
		) {
			this.destroyRoot();
			const record = this.createRootRecord(root);
			this.rootRecord = record;
			this.listEl.appendChild(record.el);
		}
		const record = this.rootRecord;
		if (!record) return;
		if (record.expanded && record.groupsReconciler && record.childrenEl) {
			this.renderGroupsInto(record.childrenEl, groups, false);
		}
	}

	private createRootRecord(root: TreeRootModel): RootRecord {
		const node = this.el(
			'div',
			'marker-tree-node marker-tree-root-node'
		);
		const row = this.el('div', 'marker-tree-row marker-tree-root-row');
		const chevron = this.el('span', 'marker-tree-chevron');
		setIcon(chevron, 'chevron-right');
		if (root.expanded) chevron.classList.add('is-expanded');
		row.appendChild(chevron);
		const icon = this.el('span', 'marker-tree-file-icon');
		setIcon(icon, 'file-text');
		row.appendChild(icon);
		const label = this.el('span', 'marker-tree-root-label');
		label.textContent = root.label;
		label.setAttribute('title', root.path);
		row.appendChild(label);
		const badge = this.el('span', 'marker-tree-badge');
		badge.textContent = String(root.total);
		row.appendChild(badge);
		row.addEventListener('click', () => this.handlers.onToggleRoot());
		node.appendChild(row);

		let childrenEl: HTMLElement | null = null;
		let groupsReconciler: KeyedReconciler | null = null;
		if (root.expanded) {
			childrenEl = this.el('div', 'marker-tree-children');
			groupsReconciler = new KeyedReconciler(childrenEl);
			node.appendChild(childrenEl);
		}
		return {
			key: root.key,
			signature: root.signature,
			el: node,
			expanded: root.expanded,
			childrenEl,
			groupsReconciler,
		};
	}

	private renderGroupsInto(
		container: HTMLElement,
		groups: TreeGroupModel[],
		isTopLevel: boolean
	): void {
		if (groups.some((group) => group.kind === 'type')) {
			this.typeGroupsContainer = container;
		}
		const desired: DesiredNode[] = groups.map((group) => ({
			key: group.key,
			signature: group.signature,
			create: () => this.createGroupNode(group),
			update: (el) => this.updateGroupNode(el, group),
		}));
		if (isTopLevel) {
			this.topReconciler.update(desired);
		} else {
			const reconciler = this.rootRecord?.groupsReconciler;
			reconciler?.update(desired);
		}
	}

	private updateGroupNode(el: HTMLElement, group: TreeGroupModel): void {
		if (group.kind === 'type' && group.rawKey) {
			this.typeGroupEls.set(group.rawKey, el);
		}
		if (!group.expanded) return;
		const content = this.groupContents.get(el);
		if (!content) return;
		content.reconciler.update(this.itemDesireds(group.items));
	}

	private itemDesireds(items: TreeItemModel[]): DesiredNode[] {
		return items.map((item) => ({
			key: item.key,
			signature: item.signature,
			create: () => this.createItemRow(item),
			update: (el) => {
				this.itemRowEls.set(item.key, el);
				el.classList.toggle(
					'is-current',
					this.handlers.isCurrentItem(item.key)
				);
			},
		}));
	}

	private createGroupNode(group: TreeGroupModel): HTMLElement {
		let node: HTMLElement;
		if (group.kind === 'heading') {
			node = this.createHeadingNode(group);
		} else if (group.kind === 'type') {
			node = this.createTypeNode(group);
		} else {
			node = this.createVaultFileNode(group);
		}
		if (group.expanded) {
			const itemsEl = this.el(
				'div',
				'marker-tree-children marker-tree-items'
			);
			const reconciler = new KeyedReconciler(itemsEl);
			this.groupContents.set(node, { reconciler });
			node.appendChild(itemsEl);
			reconciler.update(this.itemDesireds(group.items));
		}
		return node;
	}

	private createHeadingNode(group: TreeGroupModel): HTMLElement {
		const node = this.el('div', 'marker-tree-node marker-tree-heading-group');
		const row = this.el('div', 'marker-tree-row marker-tree-heading-row');
		const chevron = this.el('span', 'marker-tree-chevron');
		setIcon(chevron, 'chevron-right');
		if (group.expanded) chevron.classList.add('is-expanded');
		row.appendChild(chevron);
		const level = group.level ?? 0;
		if (level > 0) {
			const levelEl = this.el('span', 'marker-tree-heading-level');
			levelEl.textContent = `H${level}`;
			row.appendChild(levelEl);
		}
		const headingText =
			level > 0
				? group.text || t('tree.untitledHeading')
				: t('tree.noHeading');
		const text = this.el('span', 'marker-tree-heading-text');
		text.textContent = headingText;
		text.setAttribute('title', headingText);
		row.appendChild(text);
		const badge = this.el('span', 'marker-tree-badge');
		badge.textContent = String(group.count);
		row.appendChild(badge);
		row.addEventListener('click', () => {
			if (group.rawKey) this.handlers.onToggleHeading(group.rawKey);
		});
		node.appendChild(row);
		return node;
	}

	private createTypeNode(group: TreeGroupModel): HTMLElement {
		const key = group.rawKey ?? group.key;
		const entry = group.entry;
		const node = this.el('div', 'marker-tree-node marker-tree-type-group');
		node.dataset.typeKey = key;
		const row = this.el('div', 'marker-tree-row marker-tree-type-row');
		row.dataset.typeKey = key;
		if (entry) {
			row.setAttribute('style', buildInlineStyle(entry.item));
		}
		const rawKeyword =
			String((entry && entry.item.name) || key).trim() || key;

		const toggle = this.el('button', 'marker-tree-type-toggle');
		toggle.setAttribute('type', 'button');
		toggle.setAttribute('aria-expanded', String(group.expanded));
		toggle.setAttribute(
			'aria-label',
			t('tree.countAria', { name: rawKeyword, count: group.count })
		);
		toggle.setAttribute(
			'title',
			group.expanded ? t('tree.collapse') : t('tree.expand')
		);
		toggle.dataset.focusKey = `type-toggle:${key}`;
		const chevron = this.el('span', 'marker-tree-chevron');
		setIcon(chevron, 'chevron-right');
		if (group.expanded) chevron.classList.add('is-expanded');
		toggle.appendChild(chevron);
		const swatch = this.el('span', 'marker-tree-type-swatch');
		toggle.appendChild(swatch);
		const label = this.el('span', 'marker-tree-type-label');
		label.textContent = rawKeyword;
		label.setAttribute('title', rawKeyword);
		toggle.appendChild(label);
		const badge = this.el('span', 'marker-tree-badge');
		badge.textContent = String(group.count);
		toggle.appendChild(badge);
		toggle.addEventListener('click', (event) => {
			event.stopPropagation();
			this.handlers.onToggleType(key);
		});

		const handle = this.el('span', 'marker-tree-drag-handle');
		handle.setAttribute('aria-hidden', 'true');
		handle.setAttribute('title', t('tree.dragToReorder'));
		setIcon(handle, 'grip-vertical');
		this.handlers.onAttachTypeDrag(node, handle, key);

		const more = this.el('button', 'marker-tree-type-more');
		more.setAttribute('type', 'button');
		more.setAttribute(
			'aria-label',
			t('tree.reorderAria', { name: rawKeyword })
		);
		more.setAttribute('aria-haspopup', 'menu');
		more.setAttribute('title', t('tree.reorderOptions'));
		more.dataset.focusKey = `type-more:${key}`;
		setIcon(more, 'more-vertical');
		more.addEventListener('click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			this.handlers.onOpenTypeMenu(more, key);
		});

		row.addEventListener('keydown', (event) => {
			this.handlers.onTypeRowKeydown(event, key);
		});
		row.appendChild(toggle);
		row.appendChild(handle);
		row.appendChild(more);
		node.appendChild(row);
		return node;
	}

	private createVaultFileNode(group: TreeGroupModel): HTMLElement {
		const path = group.path ?? group.rawKey ?? '';
		const node = this.el('div', 'marker-tree-node marker-tree-vault-group');
		node.dataset.path = path;
		const row = this.el('div', 'marker-tree-row marker-tree-vault-row');
		const chevron = this.el('span', 'marker-tree-chevron');
		setIcon(chevron, 'chevron-right');
		if (group.expanded) chevron.classList.add('is-expanded');
		row.appendChild(chevron);
		const icon = this.el('span', 'marker-tree-file-icon');
		setIcon(icon, 'file-text');
		row.appendChild(icon);
		const label = this.el('span', 'marker-tree-root-label');
		label.textContent = group.text || path;
		label.setAttribute('title', path);
		row.appendChild(label);
		if (group.folder) {
			const folder = this.el('span', 'marker-tree-vault-folder');
			folder.textContent = group.folder;
			folder.setAttribute('title', group.folder);
			row.appendChild(folder);
		}
		const badge = this.el('span', 'marker-tree-badge');
		badge.textContent = String(group.count);
		row.appendChild(badge);
		row.addEventListener('click', () => {
			this.handlers.onToggleVaultFile(path);
		});
		node.appendChild(row);
		return node;
	}

	private createItemRow(model: TreeItemModel): HTMLElement {
		const item = model.item;
		const row = this.el('div', 'marker-tree-row marker-tree-item-row');
		if (this.handlers.isCurrentItem(model.key)) row.classList.add('is-current');
		row.setAttribute('role', 'button');
		row.tabIndex = 0;
		row.dataset.focusKey = `item:${model.key}`;
		row.title = item.fullLine || `${item.matched} ${item.rest}`.trim();

		const keyword = this.el('span', `${tagClasses(item.entry.item)} marker-tree-keyword`);
		keyword.setAttribute('style', buildInlineStyle(item.entry.item));
		// Show the configured keyword that matched so each badge reflects the
		// keyword variant while the marker's style stays shared.
		keyword.textContent = item.entry.core || item.matched;
		row.appendChild(keyword);

		const content = this.el('span', 'marker-tree-content');
		content.textContent = item.summary || '';
		if (item.summary) content.title = item.rest || item.summary;
		row.appendChild(content);

		const activate = () => this.handlers.onActivateItem(model);
		row.addEventListener('click', activate);
		row.addEventListener('keydown', (event) => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				activate();
			}
		});
		return row;
	}
}
