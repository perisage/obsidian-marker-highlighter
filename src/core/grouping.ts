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

// Merge a saved type order with the types currently visible in the tree.
// Saved keys (including types from other notes) keep their order; any visible
// type missing from the saved order is appended in the given order.
export function mergeTypeOrder(
	savedOrder: unknown,
	visibleKeys: readonly string[]
): string[] {
	const result: string[] = [];
	const seen = new Set<string>();
	const add = (key: unknown) => {
		if (typeof key !== 'string') return;
		const value = key.trim();
		if (!value || seen.has(value)) return;
		seen.add(value);
		result.push(value);
	};
	if (Array.isArray(savedOrder)) {
		for (const key of savedOrder) add(key);
	}
	for (const key of visibleKeys) add(key);
	return result;
}

// Put `nextVisibleOrder` into the slots occupied by `visibleKeys` in the full
// order while hidden types stay where they are. Returns a new array.
export function reorderVisibleTypeKeys(
	fullOrder: readonly string[],
	visibleKeys: readonly string[],
	nextVisibleOrder: readonly string[]
): string[] {
	const visible = new Set(visibleKeys);
	const queue = nextVisibleOrder.slice();
	const result = fullOrder.map((key) => {
		if (!visible.has(key)) return key;
		const next = queue.shift();
		return next ?? key;
	});
	for (const key of queue) result.push(key);
	return result;
}

// Move a key by `delta` positions (adjacent reordering). Out-of-range moves
// return an unchanged copy.
export function moveTypeKeyRelative(
	order: readonly string[],
	key: string,
	delta: number
): string[] {
	const list = order.slice();
	const from = list.indexOf(key);
	if (from < 0 || !Number.isFinite(delta) || delta === 0) return list;
	const to = from + Math.trunc(delta);
	if (to < 0 || to >= list.length || to === from) return list;
	list.splice(from, 1);
	list.splice(to, 0, key);
	return list;
}

// Move a key to the first or last position. Already-at-edge moves return an
// unchanged copy.
export function moveTypeKeyToEdge(
	order: readonly string[],
	key: string,
	edge: 'top' | 'bottom'
): string[] {
	const list = order.slice();
	const from = list.indexOf(key);
	if (from < 0) return list;
	if (edge === 'top' && from === 0) return list;
	if (edge === 'bottom' && from === list.length - 1) return list;
	list.splice(from, 1);
	if (edge === 'top') list.unshift(key);
	else list.push(key);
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
