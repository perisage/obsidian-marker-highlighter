import { describe, expect, it } from 'vitest';
import {
	addKeywordsToDraft,
	appendColonToKeyword,
	finalizeDraftForSave,
	ignoreKeywordWarning,
	parseKeywordInput,
	removeKeywordAt,
	type MarkerDraftFields,
} from '../src/core/marker-draft';
import {
	buildCustomMarkerDragOrder,
	dropIndexFromCenters,
	removeItemWithIndex,
	restoreItemAtIndex,
} from '../src/core/order';
import type { MarkerItem } from '../src/core/types';
import {
	MarkerTreeExpansionState,
	isInsidePopover,
	shouldDismissPopover,
	toggleFlag,
	toggleSetMember,
} from '../src/core/ui-state';

function item(name: string, preset = false): MarkerItem {
	return {
		name,
		keywords: [`${name}:`],
		color: '#fff3a3',
		borderColor: '#9a8a3c',
		borderWidth: 0,
		style: 'rounded',
		radius: 4,
		scope: 'keyword',
		matchMode: 'word',
		caseSensitive: false,
		indicator: 'none',
		matchRegions: [],
		enabled: true,
		preset,
		ignoredKeywordWarnings: [],
	};
}

function draft(overrides: Partial<MarkerDraftFields> = {}): MarkerDraftFields {
	return {
		name: '',
		keywords: [],
		ignoredKeywordWarnings: [],
		...overrides,
	};
}

describe('drag drop index', () => {
	it('counts item centers strictly above the pointer', () => {
		expect(dropIndexFromCenters([], 100)).toBe(0);
		expect(dropIndexFromCenters([10, 30, 50], 5)).toBe(0);
		expect(dropIndexFromCenters([10, 30, 50], 20)).toBe(1);
		expect(dropIndexFromCenters([10, 30, 50], 35)).toBe(2);
		expect(dropIndexFromCenters([10, 30, 50], 100)).toBe(3);
		// A pointer exactly on a center stays before it.
		expect(dropIndexFromCenters([10, 30, 50], 30)).toBe(1);
	});
});

describe('custom marker drag order', () => {
	it('places the dragged custom marker at the drop slot', () => {
		const items = [
			item('TASK', true),
			item('First'),
			item('Second'),
			item('WIP', true),
			item('Third'),
		];
		// Dragging First (index 1) below Third: remaining DOM wrappers are 2 and 4.
		const order = buildCustomMarkerDragOrder(items, [2, 4], 1, 2);
		expect(order?.map((entry) => entry.name)).toEqual([
			'Second',
			'Third',
			'First',
		]);
		const movedUp = buildCustomMarkerDragOrder(items, [1, 2], 4, 0);
		expect(movedUp?.map((entry) => entry.name)).toEqual([
			'Third',
			'First',
			'Second',
		]);
	});

	it('ignores missing, out-of-range and preset wrapper indices', () => {
		const items = [
			item('TASK', true),
			item('First'),
			item('Second'),
		];
		const order = buildCustomMarkerDragOrder(
			items,
			[null, undefined, Number.NaN, 99, -1, 0, 2],
			1,
			0
		);
		expect(order?.map((entry) => entry.name)).toEqual(['First', 'Second']);
	});

	it('clamps the drop slot and rejects non-custom drags', () => {
		const items = [item('TASK', true), item('First'), item('Second')];
		expect(
			buildCustomMarkerDragOrder(items, [2], 1, -5)?.map((e) => e.name)
		).toEqual(['First', 'Second']);
		expect(
			buildCustomMarkerDragOrder(items, [1], 2, 99)?.map((e) => e.name)
		).toEqual(['First', 'Second']);
		expect(buildCustomMarkerDragOrder(items, [1, 2], 0, 1)).toBeNull();
		expect(buildCustomMarkerDragOrder(items, [1, 2], -1, 1)).toBeNull();
		expect(buildCustomMarkerDragOrder(items, [1, 2], 99, 1)).toBeNull();
		expect(
			buildCustomMarkerDragOrder(items, [1, 2], Number.NaN, 1)
		).toBeNull();
	});

	it('removes and restores markers at their saved position for Undo', () => {
		const a = item('A');
		const b = item('B');
		const c = item('C');
		const items = [a, b, c];
		const removedIndex = removeItemWithIndex(items, b);
		expect(removedIndex).toBe(1);
		expect(items).toEqual([a, c]);
		restoreItemAtIndex(items, b, removedIndex);
		expect(items).toEqual([a, b, c]);

		expect(removeItemWithIndex(items, item('Missing'))).toBe(-1);
		restoreItemAtIndex(items, item('Missing'), -1);
		expect(items.map((entry) => entry.name)).toEqual([
			'A',
			'B',
			'C',
			'Missing',
		]);
		// An index past the current end is clamped to the end.
		restoreItemAtIndex(items, item('Tail'), 99);
		expect(items[items.length - 1]?.name).toBe('Tail');
	});
});

describe('collapse state', () => {
	it('toggles set membership and boolean flags', () => {
		const set = new Set<string>(['a']);
		expect(toggleSetMember(set, 'a')).toBe(false);
		expect(set.has('a')).toBe(false);
		expect(toggleSetMember(set, 'b')).toBe(true);
		expect(set.has('b')).toBe(true);

		const flags: Record<'custom' | 'presets', boolean> = {
			custom: false,
			presets: false,
		};
		expect(toggleFlag(flags, 'custom')).toBe(true);
		expect(flags.custom).toBe(true);
		expect(toggleFlag(flags, 'custom')).toBe(false);
		expect(flags.presets).toBe(false);
	});

	it('keeps Marker Tree expansion within a note and resets on note switch', () => {
		const state = new MarkerTreeExpansionState();
		expect(state.rootExpanded).toBe(true);
		expect(state.isHeadingExpanded('h1')).toBe(false);
		expect(state.isTypeExpanded('task')).toBe(true);

		expect(state.syncPath('a.md')).toBe(true);
		state.toggleRoot();
		state.toggleHeading('h1');
		state.toggleType('task');
		expect(state.rootExpanded).toBe(false);
		expect(state.isHeadingExpanded('h1')).toBe(true);
		expect(state.isTypeExpanded('task')).toBe(false);

		// Refreshing the same note keeps every choice.
		expect(state.syncPath('a.md')).toBe(false);
		expect(state.rootExpanded).toBe(false);
		expect(state.isHeadingExpanded('h1')).toBe(true);
		expect(state.isTypeExpanded('task')).toBe(false);

		// Switching notes (or leaving the editor) resets to defaults.
		expect(state.syncPath('b.md')).toBe(true);
		expect(state.rootExpanded).toBe(true);
		expect(state.isHeadingExpanded('h1')).toBe(false);
		expect(state.isTypeExpanded('task')).toBe(true);

		state.toggleHeading('h2');
		expect(state.syncPath(null)).toBe(true);
		expect(state.isHeadingExpanded('h2')).toBe(false);
	});

	it('supports a headings-expanded default for filtered views', () => {
		const state = new MarkerTreeExpansionState(true);
		expect(state.isHeadingExpanded('h1')).toBe(true);
		expect(state.isHeadingExpanded('h2')).toBe(true);
		state.toggleHeading('h1');
		expect(state.isHeadingExpanded('h1')).toBe(false);
		expect(state.isHeadingExpanded('h2')).toBe(true);
		state.toggleHeading('h1');
		expect(state.isHeadingExpanded('h1')).toBe(true);
	});
});

describe('color popover dismissal', () => {
	const contains = (hits: readonly unknown[]): { contains(node: Node): boolean } => ({
		contains: (node: Node) => hits.includes(node),
	});

	it('detects targets inside the popover or its anchor across realms', () => {
		const target = {} as Node;
		const other = {} as Node;
		expect(isInsidePopover(null, contains([]), contains([]))).toBe(true);
		expect(isInsidePopover(target, contains([target]), contains([]))).toBe(
			true
		);
		expect(isInsidePopover(target, contains([]), contains([target]))).toBe(
			true
		);
		expect(isInsidePopover(other, contains([target]), contains([target]))).toBe(
			false
		);
	});

	it('closes on Escape or outside interaction only', () => {
		expect(shouldDismissPopover('keydown', 'Escape', true)).toBe(true);
		expect(shouldDismissPopover('keydown', 'Escape', false)).toBe(true);
		expect(shouldDismissPopover('keydown', 'Enter', false)).toBe(false);
		expect(shouldDismissPopover('keydown', 'Tab', true)).toBe(false);
		expect(shouldDismissPopover('pointerdown', undefined, true)).toBe(false);
		expect(shouldDismissPopover('mousedown', undefined, false)).toBe(true);
		expect(shouldDismissPopover('click', undefined, false)).toBe(true);
		expect(shouldDismissPopover('input', undefined, true)).toBe(false);
		expect(shouldDismissPopover('focusin', undefined, false)).toBe(true);
	});
});

describe('marker draft editing', () => {
	it('parses comma, full-width comma and newline separated keywords', () => {
		expect(parseKeywordInput(' TODO: , fixme: ,, \n待办: ，WIP: ')).toEqual([
			'TODO:',
			'fixme:',
			'待办:',
			'WIP:',
		]);
		expect(parseKeywordInput('   ')).toEqual([]);
	});

	it('adds keywords, skips duplicates and derives a missing name', () => {
		const blank = draft();
		const first = addKeywordsToDraft(blank, ['TODO:', 'todo:', 'TBD:']);
		expect(first).toEqual({ added: true, duplicate: 'todo:' });
		expect(blank.keywords).toEqual(['TODO:', 'TBD:']);
		expect(blank.name).toBe('TODO');

		const onlyDup = addKeywordsToDraft(blank, ['tbd:']);
		expect(onlyDup).toEqual({ added: false, duplicate: 'tbd:' });
		expect(blank.keywords).toEqual(['TODO:', 'TBD:']);

		const named = draft({ name: 'My Marker' });
		addKeywordsToDraft(named, ['WIP:']);
		expect(named.name).toBe('My Marker');
		expect(named.keywords).toEqual(['WIP:']);
	});

	it('removes a keyword chip and its ignored warning', () => {
		const current = draft({
			keywords: ['TODO:', 'TBD:'],
			ignoredKeywordWarnings: ['todo:', 'keep:'],
		});
		expect(removeKeywordAt(current, 0)).toBe('TODO:');
		expect(current.keywords).toEqual(['TBD:']);
		expect(current.ignoredKeywordWarnings).toEqual(['keep:']);
		expect(removeKeywordAt(current, 5)).toBeNull();
		expect(removeKeywordAt(current, -1)).toBeNull();
	});

	it('appends a colon once and clears the matching ignored warning', () => {
		const current = draft({
			keywords: ['TODO', 'fixme', '待办：'],
			ignoredKeywordWarnings: ['todo', 'fixme'],
		});
		expect(appendColonToKeyword(current, 'todo')).toBe(true);
		expect(current.keywords).toEqual(['TODO:', 'fixme', '待办：']);
		expect(current.ignoredKeywordWarnings).toEqual(['fixme']);

		expect(appendColonToKeyword(current, 'TODO:')).toBe(false);
		expect(appendColonToKeyword(current, '待办：')).toBe(false);
		expect(appendColonToKeyword(current, 'missing')).toBe(false);
		expect(appendColonToKeyword(current, '')).toBe(false);
		expect(current.keywords).toEqual(['TODO:', 'fixme', '待办：']);
	});

	it('records ignored warnings lowercase without duplicates', () => {
		const current = draft();
		expect(ignoreKeywordWarning(current, ' TODO ')).toBe(true);
		expect(current.ignoredKeywordWarnings).toEqual(['todo']);
		expect(ignoreKeywordWarning(current, 'TODO')).toBe(false);
		expect(ignoreKeywordWarning(current, '   ')).toBe(false);
		expect(current.ignoredKeywordWarnings).toEqual(['todo']);
	});

	it('normalizes values saved to the marker and prunes stale warnings', () => {
		const current = draft({
			name: '  My Marker  ',
			keywords: [' TODO: ', 'todo:', '', 'TBD: '],
			ignoredKeywordWarnings: ['todo:', 'tbd:', 'removed:'],
		});
		finalizeDraftForSave(current);
		expect(current.name).toBe('My Marker');
		expect(current.keywords).toEqual(['TODO:', 'TBD:']);
		expect(current.ignoredKeywordWarnings).toEqual(['todo:', 'tbd:']);
	});
});
