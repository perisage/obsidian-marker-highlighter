/**
 * Keyed list reconciliation planning for Marker Tree updates.
 *
 * The view renders nodes keyed by stable identifiers and compares content
 * signatures so unchanged rows are reused (keeping scroll, focus and DOM
 * identity) instead of rebuilding the whole list on every refresh.
 */

export interface KeyedEntry {
	key: string;
	signature: string;
}

export interface KeyedUpdatePlan {
	/** Keys present previously but missing from the next list. */
	remove: string[];
	/** Keys that did not exist previously. */
	create: string[];
	/** Keys whose content signature changed. */
	update: string[];
	/** Keys reused untouched. */
	reuse: string[];
	/** Desired key order. */
	order: string[];
}

/**
 * Compare two ordered keyed lists. Order changes are reflected in `order`;
 * the DOM adapter moves nodes whose position differs.
 */
export function planKeyedUpdate(
	previous: readonly KeyedEntry[],
	next: readonly KeyedEntry[]
): KeyedUpdatePlan {
	const previousSignatures = new Map<string, string>();
	for (const entry of previous) previousSignatures.set(entry.key, entry.signature);
	const nextKeys = new Set<string>();
	const create: string[] = [];
	const update: string[] = [];
	const reuse: string[] = [];
	const order: string[] = [];
	for (const entry of next) {
		nextKeys.add(entry.key);
		order.push(entry.key);
		const previousSignature = previousSignatures.get(entry.key);
		if (previousSignature === undefined) {
			create.push(entry.key);
		} else if (previousSignature !== entry.signature) {
			update.push(entry.key);
		} else {
			reuse.push(entry.key);
		}
	}
	const remove = previous
		.map((entry) => entry.key)
		.filter((key) => !nextKeys.has(key));
	return { remove, create, update, reuse, order };
}
