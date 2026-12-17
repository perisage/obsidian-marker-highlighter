import { normalizeKeyword } from './markers';
import type {
	CompiledMatcher,
	MarkerItem,
	MarkerTreeScan,
	MarkerTreeTypeGroup,
} from './types';

export function markerTypeKey(item: Pick<MarkerItem, 'name'>): string {
	return normalizeKeyword(item.name) || 'Marker';
}

export function compareMarkerTypeEntries(
	a: { key: string },
	b: { key: string }
): number {
	const ak = String(a.key || '').toLowerCase();
	const bk = String(b.key || '').toLowerCase();
	const primary = ak.localeCompare(bk, 'en', { sensitivity: 'base' });
	if (primary !== 0) return primary;
	return String(a.key || '').localeCompare(String(b.key || ''));
}

// Regroups the heading-based scan result by enabled marker identity (name).
// All keywords of a marker merge into one group. Types present in the note
// follow the user's saved order first; any new/unlisted type is appended in
// alphabetical order (e.g. fixme, test, todo, wip).
export function groupMarkersByType(
	tree: MarkerTreeScan | null | undefined,
	compiled: CompiledMatcher | null | undefined,
	savedOrder?: readonly string[] | null
): MarkerTreeTypeGroup[] {
	const buckets = new Map<string, MarkerTreeTypeGroup>();
	const entries = compiled && Array.isArray(compiled.entries) ? compiled.entries : [];
	for (const entry of entries) {
		const key = markerTypeKey(entry.item);
		if (!buckets.has(key)) {
			buckets.set(key, { key, entry, items: [] });
		}
	}
	const sourceGroups = tree && Array.isArray(tree.groups) ? tree.groups : [];
	for (const group of sourceGroups) {
		for (const item of group.items) {
			const key = markerTypeKey(item.entry.item);
			const bucket = buckets.get(key);
			if (bucket) bucket.items.push(item);
		}
	}
	const present = Array.from(buckets.values()).filter((bucket) => bucket.items.length > 0);
	const byKey = new Map(present.map((bucket) => [bucket.key, bucket]));
	const ordered: MarkerTreeTypeGroup[] = [];
	const used = new Set<string>();
	const order: readonly string[] = Array.isArray(savedOrder)
		? (savedOrder as readonly string[])
		: [];
	for (const key of order) {
		const bucket = byKey.get(key);
		if (bucket && !used.has(bucket.key)) {
			used.add(bucket.key);
			ordered.push(bucket);
		}
	}
	const rest = present
		.filter((bucket) => !used.has(bucket.key))
		.sort(compareMarkerTypeEntries);
	ordered.push(...rest);
	return ordered;
}

// Move `fromKey` immediately before/after `toKey`; returns a new array.
export function moveTypeKey(
	order: unknown,
	fromKey: string,
	toKey: string,
	before: boolean
): string[] {
	const list: string[] = Array.isArray(order) ? (order as string[]).slice() : [];
	const fromIdx = list.indexOf(fromKey);
	if (fromIdx < 0 || fromKey === toKey) return list;
	list.splice(fromIdx, 1);
	let toIdx = list.indexOf(toKey);
	if (toIdx < 0) return Array.isArray(order) ? (order as string[]).slice() : [];
	if (!before) toIdx += 1;
	list.splice(toIdx, 0, fromKey);
	return list;
}

// Rename a marker's key inside the saved type order (called when a marker is
// renamed in settings) while keeping order stable and de-duplicating.
export function replaceTreeTypeKey(
	order: readonly string[],
	oldName: string,
	newName: string
): string[] {
	const from = normalizeKeyword(oldName).toLowerCase();
	const to = normalizeKeyword(newName);
	if (!from || !to || from === to.toLowerCase()) return order.slice();
	const result: string[] = [];
	const seen = new Set<string>();
	for (const key of order) {
		const normalized = normalizeKeyword(key);
		const next =
			normalized.toLowerCase() === from ? to : normalized || key;
		const dedupe = next.toLowerCase();
		if (!next || seen.has(dedupe)) continue;
		seen.add(dedupe);
		result.push(next);
	}
	return result;
}
