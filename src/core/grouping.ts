import type {
	CompiledMatcher,
	MarkerTreeScan,
	MarkerTreeTypeGroup,
} from './types';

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

// Regroups the heading-based scan result by enabled marker type. Types present
// in the note follow the user's saved order first; any new/unlisted type is
// appended in alphabetical order (e.g. fixme, test, todo, wip).
export function groupMarkersByType(
	tree: MarkerTreeScan | null | undefined,
	compiled: CompiledMatcher | null | undefined,
	savedOrder?: readonly string[] | null
): MarkerTreeTypeGroup[] {
	const buckets = new Map<string, MarkerTreeTypeGroup>();
	const entries = compiled && Array.isArray(compiled.entries) ? compiled.entries : [];
	for (const entry of entries) {
		buckets.set(entry.core, { key: entry.core, entry, items: [] });
	}
	const sourceGroups = tree && Array.isArray(tree.groups) ? tree.groups : [];
	for (const group of sourceGroups) {
		for (const item of group.items) {
			const core = item.entry.core;
			const bucket = core ? buckets.get(core) : undefined;
			if (bucket) bucket.items.push(item);
		}
	}
	const present = Array.from(buckets.values()).filter((bucket) => bucket.items.length > 0);
	const byKey = new Map(present.map((bucket) => [bucket.key, bucket]));
	const ordered: MarkerTreeTypeGroup[] = [];
	const used = new Set<string>();
	const legacyOrderKey = (key: string): string =>
		(key || '').replace(/[:：]+$/, '').toLowerCase();
	const order: readonly string[] = Array.isArray(savedOrder)
		? (savedOrder as readonly string[])
		: [];
	for (const key of order) {
		let bucket = byKey.get(key) ?? null;
		// Older versions stored type keys with trailing colons stripped
		// (e.g. "TODO" for "TODO:"); keep that saved drag order working.
		if (!bucket || used.has(bucket.key)) {
			const legacy = legacyOrderKey(key);
			bucket =
				present.find(
					(candidate) =>
						!used.has(candidate.key) &&
						legacyOrderKey(candidate.key) === legacy
				) ?? null;
		}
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
