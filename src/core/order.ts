import type { MarkerItem } from './types';

/**
 * Move one custom marker before or after another custom marker. Built-in
 * presets keep their existing array positions; only slots occupied by custom
 * markers are reshuffled. Mutates `items` in place and reports whether the
 * visible order changed.
 */
export function moveCustomMarker(
	items: MarkerItem[],
	from: MarkerItem,
	to: MarkerItem,
	before: boolean
): boolean {
	if (from === to || from.preset === true || to.preset === true) return false;
	const custom: MarkerItem[] = [];
	const slots: number[] = [];
	items.forEach((item, index) => {
		if (item.preset !== true) {
			custom.push(item);
			slots.push(index);
		}
	});
	const fromIndex = custom.indexOf(from);
	const targetIndexBefore = custom.indexOf(to);
	if (fromIndex === -1 || targetIndexBefore === -1) return false;
	custom.splice(fromIndex, 1);
	const targetIndex = custom.indexOf(to);
	if (targetIndex === -1) return false;
	custom.splice(before ? targetIndex : targetIndex + 1, 0, from);

	let changed = false;
	slots.forEach((slot, index) => {
		const next = custom[index];
		if (next && items[slot] !== next) {
			items[slot] = next;
			changed = true;
		}
	});
	return changed;
}

/**
 * Apply a full ordering of all custom markers (as produced by a live drag),
 * keeping built-in presets in their existing array slots. Returns whether
 * the persisted array changed.
 */
export function applyCustomMarkerOrder(
	items: MarkerItem[],
	orderedCustom: readonly MarkerItem[]
): boolean {
	if (orderedCustom.some((item) => item.preset === true)) return false;
	const slots: number[] = [];
	const current: MarkerItem[] = [];
	items.forEach((item, index) => {
		if (item.preset !== true) {
			current.push(item);
			slots.push(index);
		}
	});
	if (current.length !== orderedCustom.length) return false;
	if (!orderedCustom.every((item) => current.includes(item))) return false;

	let changed = false;
	slots.forEach((slot, index) => {
		const next = orderedCustom[index];
		if (next && items[slot] !== next) {
			items[slot] = next;
			changed = true;
		}
	});
	return changed;
}
