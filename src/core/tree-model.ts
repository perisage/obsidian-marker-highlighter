import {
	groupMarkersByType,
	mergeTypeOrder,
} from './grouping';
import { filterMarkerTree, normalizeTreeFilterQuery } from './tree-filter';
import type { MarkerTreeExpansionState } from './ui-state';
import type { VaultFilterResult } from './vault-index';
import type {
	CompiledMatcher,
	MarkerTreeItem,
	MarkerTreeMode,
	MarkerTreeScan,
	MatcherEntry,
} from './types';

export type TreeGroupKind = 'heading' | 'type' | 'vault-file';

export type TreeEmptyReason =
	| 'noMarkersInNote'
	| 'excludedNote'
	| 'filterNoMatches'
	| 'vaultEmpty'
	| 'noMarkersInVault';

export interface TreeItemModel {
	key: string;
	signature: string;
	item: MarkerTreeItem;
	/** Target note path for vault entries; null for the current note. */
	path: string | null;
}

export interface TreeGroupModel {
	key: string;
	kind: TreeGroupKind;
	signature: string;
	expanded: boolean;
	count: number;
	level?: number;
	text?: string;
	/** Note path for the root group or a vault file group. */
	path?: string;
	folder?: string;
	/** Underlying marker-type key, heading key or vault file path. */
	rawKey?: string;
	typeKey?: string;
	entry?: MatcherEntry;
	items: TreeItemModel[];
}

export interface TreeRootModel {
	key: string;
	signature: string;
	path: string;
	label: string;
	total: number;
	expanded: boolean;
}

export interface MarkerTreeViewModel {
	scope: 'note' | 'vault';
	root: TreeRootModel | null;
	groups: TreeGroupModel[];
	countText: string;
	emptyReason: TreeEmptyReason | null;
	/** Only present for heading/type note renderings when groups are visible. */
	typeVisibleKeys?: string[];
	typeOrder?: string[];
}

export interface NoteTreeModelInput {
	path: string;
	basename: string;
	source: MarkerTreeScan;
	filterQuery: string;
	mode: MarkerTreeMode;
	compiled: CompiledMatcher;
	savedTypeOrder: readonly string[];
	expansion: MarkerTreeExpansionState;
	filterExpansion: MarkerTreeExpansionState;
	/** True when an exclusion rule removes this note from statistics. */
	excluded?: boolean;
}

export interface VaultTreeModelInput {
	result: VaultFilterResult;
	allTotal: number;
	filterActive: boolean;
	scanning: boolean;
	hasVaultFiles: boolean;
	expansion: MarkerTreeExpansionState;
	pageLimit?: number;
}

function itemSignature(item: MarkerTreeItem, path: string | null): string {
	const marker = item.entry.item;
	return JSON.stringify([
		path,
		item.line,
		item.ch,
		item.matched,
		item.summary,
		item.entry.core,
		marker.name,
		marker.color,
		marker.borderColor,
		marker.borderWidth,
		marker.style,
		marker.radius,
		marker.scope,
	]);
}

function buildItemModel(
	item: MarkerTreeItem,
	prefix: string,
	notePath: string,
	path: string | null
): TreeItemModel {
	const key = `${prefix}:${notePath}:${item.line}:${item.ch}:${item.matched}`;
	return { key, signature: itemSignature(item, path), item, path };
}

function typeGroupSignature(
	groupKey: string,
	expanded: boolean,
	count: number,
	entry: MatcherEntry
): string {
	const marker = entry.item;
	return JSON.stringify([
		'type',
		groupKey,
		expanded,
		count,
		entry.core,
		marker.name,
		entry.visual.inlineStyle,
		entry.visual.className,
	]);
}

function headingGroupSignature(
	key: string,
	level: number,
	text: string,
	expanded: boolean,
	count: number
): string {
	return JSON.stringify(['heading', key, level, text, expanded, count]);
}

function vaultGroupSignature(
	path: string,
	basename: string,
	folder: string,
	expanded: boolean,
	count: number
): string {
	return JSON.stringify(['vault-file', path, basename, folder, expanded, count]);
}

/**
 * Build the Marker Tree view model for the current note. Filtering,
 * grouping and expansion follow the same rules the view previously applied
 * while rebuilding the DOM; unchanged nodes keep stable keys and signatures.
 */
export function buildNoteTreeModel(
	input: NoteTreeModelInput
): MarkerTreeViewModel {
	const filterActive = normalizeTreeFilterQuery(input.filterQuery) !== '';
	const tree = filterMarkerTree(input.source, input.filterQuery);
	const expansion = filterActive ? input.filterExpansion : input.expansion;
	const countText = filterActive
		? `${tree.total}/${input.source.total}`
		: String(tree.total);

	if (input.excluded) {
		return {
			scope: 'note',
			root: null,
			groups: [],
			countText: '0',
			emptyReason: 'excludedNote',
			typeVisibleKeys: [],
		};
	}

	if (input.source.total === 0) {
		return {
			scope: 'note',
			root: null,
			groups: [],
			countText,
			emptyReason: 'noMarkersInNote',
		};
	}
	if (tree.total === 0) {
		return {
			scope: 'note',
			root: null,
			groups: [],
			countText,
			emptyReason: 'filterNoMatches',
		};
	}

	const rootExpanded = expansion.rootExpanded;
	const root: TreeRootModel = {
		key: `root:${input.path}`,
		signature: JSON.stringify([
			'root',
			input.path,
			input.basename,
			tree.total,
			rootExpanded,
		]),
		path: input.path,
		label: input.basename,
		total: tree.total,
		expanded: rootExpanded,
	};
	if (!rootExpanded) {
		return {
			scope: 'note',
			root,
			groups: [],
			countText,
			emptyReason: null,
			typeVisibleKeys: [],
		};
	}

	if (input.mode === 'type') {
		const typeGroups = groupMarkersByType(
			tree,
			input.compiled,
			input.savedTypeOrder
		);
		const typeVisibleKeys = typeGroups.map((group) => group.key);
		const typeOrder = mergeTypeOrder(input.savedTypeOrder, typeVisibleKeys);
		const groups: TreeGroupModel[] = typeGroups.map((group) => {
			const expanded = expansion.isTypeExpanded(group.key);
			return {
				key: `type:${group.key}`,
				kind: 'type',
				signature: typeGroupSignature(
					group.key,
					expanded,
					group.items.length,
					group.entry
				),
				expanded,
				count: group.items.length,
				rawKey: group.key,
				typeKey: group.key,
				entry: group.entry,
				items: expanded
					? group.items.map((item) =>
							buildItemModel(item, 'item', input.path, null)
						)
					: [],
			};
		});
		return {
			scope: 'note',
			root,
			groups,
			countText,
			emptyReason: null,
			typeVisibleKeys,
			typeOrder,
		};
	}

	const groups: TreeGroupModel[] = tree.groups.map((group) => {
		const expanded = expansion.isHeadingExpanded(group.key);
		return {
			key: `heading:${group.key}`,
			kind: 'heading',
			signature: headingGroupSignature(
				group.key,
				group.level,
				group.text,
				expanded,
				group.items.length
			),
			expanded,
			count: group.items.length,
			rawKey: group.key,
			level: group.level,
			text: group.text,
			items: expanded
				? group.items.map((item) =>
						buildItemModel(item, 'item', input.path, null)
					)
				: [],
		};
	});
	return {
		scope: 'note',
		root,
		groups,
		countText,
		emptyReason: null,
		typeVisibleKeys: [],
	};
}

/**
 * Build the file-grouped view model for the vault-wide scope. Files are
 * paginated by `pageLimit` so the DOM stays bounded in large vaults.
 */
export function buildVaultTreeModel(
	input: VaultTreeModelInput
): MarkerTreeViewModel {
	const countText = input.filterActive
		? `${input.result.total}/${input.allTotal}`
		: String(input.result.total);
	let emptyReason: TreeEmptyReason | null = null;
	if (!input.scanning) {
		if (!input.hasVaultFiles) {
			emptyReason = 'vaultEmpty';
		} else if (input.allTotal === 0) {
			emptyReason = 'noMarkersInVault';
		} else if (input.filterActive && input.result.total === 0) {
			emptyReason = 'filterNoMatches';
		}
	}
	if (emptyReason) {
		return {
			scope: 'vault',
			root: null,
			groups: [],
			countText,
			emptyReason,
		};
	}
	const limit =
		typeof input.pageLimit === 'number' && input.pageLimit > 0
			? Math.floor(input.pageLimit)
			: input.result.files.length;
	const files = input.result.files.slice(0, limit);
	const groups: TreeGroupModel[] = files.map((file) => {
		const expanded = input.expansion.isHeadingExpanded(file.path);
		return {
			key: `vault-file:${file.path}`,
			kind: 'vault-file',
			signature: vaultGroupSignature(
				file.path,
				file.basename,
				file.folder,
				expanded,
				file.items.length
			),
			expanded,
			count: file.items.length,
			rawKey: file.path,
			path: file.path,
			text: file.basename,
			folder: file.folder,
			items: expanded
				? file.items.map((item) =>
						buildItemModel(item, 'vault-item', file.path, file.path)
					)
				: [],
		};
	});
	return {
		scope: 'vault',
		root: null,
		groups,
		countText,
		emptyReason: null,
	};
}
