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

/**
 * Insertion slot for a drag gesture: the number of item centers above the
 * pointer position. Shared by custom-marker cards and Marker Tree type rows
 * so both gestures use the same midpoint rule.
 */
export function dropIndexFromCenters(
	centers: readonly number[],
	pointerPosition: number
): number {
	let index = 0;
	for (const center of centers) {
		if (center < pointerPosition) index++;
	}
	return index;
}

/**
 * Assemble the custom-marker order after a card drag from the data-index
 * values read from the rendered DOM. Invalid or out-of-range indices are
 * ignored and non-custom (preset) entries are excluded. Returns null when the
 * dragged card is missing, isn't a custom marker, or already carries a preset.
 */
export function buildCustomMarkerDragOrder(
	items: readonly MarkerItem[],
	otherIndices: readonly (number | null | undefined)[],
	draggedIndex: number | null | undefined,
	dropIndex: number
): MarkerItem[] | null {
	if (
		typeof draggedIndex !== 'number' ||
		!Number.isInteger(draggedIndex) ||
		draggedIndex < 0 ||
		draggedIndex >= items.length
	) {
		return null;
	}
	const dragged = items[draggedIndex];
	if (!dragged || dragged.preset === true) return null;
	const ordered: MarkerItem[] = [];
	for (const index of otherIndices) {
		if (
			typeof index !== 'number' ||
			!Number.isInteger(index) ||
			index < 0 ||
			index >= items.length
		) {
			continue;
		}
		const entry = items[index];
		if (!entry || entry.preset === true || entry === dragged) continue;
		ordered.push(entry);
	}
	const at = Math.max(0, Math.min(ordered.length, Math.trunc(dropIndex)));
	ordered.splice(at, 0, dragged);
	return ordered;
}

/** Remove one item in place and return its old index, or -1 if absent. */
export function removeItemWithIndex(
	items: MarkerItem[],
	item: MarkerItem
): number {
	const index = items.indexOf(item);
	if (index !== -1) items.splice(index, 1);
	return index;
}

/**
 * Undo helper: put a removed item back at its saved position. A missing
 * saved index (-1) appends at the end and out-of-range indices clamp to the
 * current list length.
 */
export function restoreItemAtIndex(
	items: MarkerItem[],
	item: MarkerItem,
	index: number
): void {
	const at =
		index < 0 ? items.length : Math.min(Math.trunc(index), items.length);
	items.splice(at, 0, item);
}
