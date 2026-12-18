import type {
	MarkerTreeHeadingGroup,
	MarkerTreeItem,
	MarkerTreeScan,
} from './types';

/** Normalize a filter box value for case-insensitive substring matching. */
export function normalizeTreeFilterQuery(
	query: string | null | undefined
): string {
	return (query || '').trim().toLowerCase();
}

/** Whether one marker item matches an already-normalized filter needle. */
function matchesMarkerFilter(item: MarkerTreeItem, needle: string): boolean {
	const entry = item.entry;
	const fields = [
		entry.item.name,
		item.matched,
		entry.core,
		...entry.item.keywords,
	];
	return fields.some(
		(field) => (field || '').toLowerCase().includes(needle)
	);
}

/**
 * Whether one marker item matches a filter query by marker type name or any
 * keyword (case-insensitive substring). Shared by the note Marker Tree and
 * the vault-wide filter so both search the same fields.
 */
export function markerItemMatchesQuery(
	item: MarkerTreeItem,
	query: string | null | undefined
): boolean {
	const needle = normalizeTreeFilterQuery(query);
	return !needle || matchesMarkerFilter(item, needle);
}

/**
 * Narrow a Marker Tree scan to markers whose type name or any keyword
 * matches the query. Returns the original scan for an empty query; groups
 * without matches are dropped and remaining groups/items keep their order.
 * Never mutates the scan or saved marker/type order.
 */
export function filterMarkerTree(
	tree: MarkerTreeScan,
	query: string | null | undefined
): MarkerTreeScan {
	const needle = normalizeTreeFilterQuery(query);
	if (!needle) return tree;
	const groups: MarkerTreeHeadingGroup[] = [];
	let total = 0;
	for (const group of tree.groups) {
		const items = group.items.filter((item) =>
			matchesMarkerFilter(item, needle)
		);
		if (items.length === 0) continue;
		groups.push({ ...group, items });
		total += items.length;
	}
	return { groups, total };
}
