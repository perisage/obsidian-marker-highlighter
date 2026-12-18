import { describe, expect, it } from 'vitest';
import { collectMarkersFromText } from '../src/core/collect';
import { buildMatcher } from '../src/core/keyword';
import {
	applyMarkerEdits,
	buildMarkerInsertion,
	buildMarkerWrap,
	findAdjacentMarker,
	flattenMarkerScan,
	planMarkerInsertion,
	planMarkerWrap,
} from '../src/core/marker-commands';

const matcher = buildMatcher({
	items: [
		{ name: 'Task', keywords: ['TODO:'] },
		{ name: 'Fixme', keywords: ['FIXME:'] },
	],
});

function selection(
	anchorLine: number,
	anchorCh: number,
	headLine: number,
	headCh: number
) {
	return {
		anchor: { line: anchorLine, ch: anchorCh },
		head: { line: headLine, ch: headCh },
	};
}

describe('marker navigation positions', () => {
	const scan = collectMarkersFromText(
		'TODO: first\nplain\nFIXME: second\nTODO: third',
		matcher
	);
	const items = flattenMarkerScan(scan);

	it('flattens occurrences in source order', () => {
		expect(items.map((item) => [item.line, item.ch, item.matched])).toEqual([
			[0, 0, 'TODO:'],
			[2, 0, 'FIXME:'],
			[3, 0, 'TODO:'],
		]);
	});

	it('finds the next and previous marker with wrap-around', () => {
		expect(findAdjacentMarker(items, { line: 0, ch: 0 }, 1)?.line).toBe(2);
		expect(findAdjacentMarker(items, { line: 2, ch: 0 }, 1)?.line).toBe(3);
		expect(findAdjacentMarker(items, { line: 3, ch: 5 }, 1)?.line).toBe(0);
		expect(findAdjacentMarker(items, { line: 3, ch: 5 }, -1)?.line).toBe(3);
		expect(findAdjacentMarker(items, { line: 2, ch: 1 }, -1)?.line).toBe(2);
		expect(findAdjacentMarker(items, { line: 0, ch: 0 }, -1)?.line).toBe(3);
	});

	it('returns null for an empty scan', () => {
		expect(findAdjacentMarker([], { line: 0, ch: 0 }, 1)).toBeNull();
		expect(findAdjacentMarker([], { line: 0, ch: 0 }, -1)).toBeNull();
	});
});

describe('marker insertion and wrapping text', () => {
	it('inserts a keyword with a single trailing space when needed', () => {
		expect(buildMarkerInsertion('TODO:', '')).toEqual({
			text: 'TODO: ',
			cursorOffset: 6,
		});
		expect(buildMarkerInsertion(' TODO: ', 'x')).toEqual({
			text: 'TODO: ',
			cursorOffset: 6,
		});
		expect(buildMarkerInsertion('TODO:', '\n')).toEqual({
			text: 'TODO: ',
			cursorOffset: 6,
		});
		expect(buildMarkerInsertion('TODO:', ' ')).toEqual({
			text: 'TODO:',
			cursorOffset: 6,
		});
		expect(buildMarkerInsertion('TODO:', '\t')).toEqual({
			text: 'TODO:',
			cursorOffset: 6,
		});
		expect(buildMarkerInsertion('   ', 'x')).toBeNull();
	});

	it('wraps selected text and reports the content offsets', () => {
		expect(buildMarkerWrap('TODO:', 'fix it')).toEqual({
			text: 'TODO: fix it',
			contentStart: 6,
			contentEnd: 12,
		});
		expect(buildMarkerWrap('TODO:', '  fix')).toEqual({
			text: 'TODO:  fix',
			contentStart: 5,
			contentEnd: 10,
		});
		expect(buildMarkerWrap('TODO:', '\nnext')).toEqual({
			text: 'TODO:\nnext',
			contentStart: 5,
			contentEnd: 10,
		});
		expect(buildMarkerWrap('TODO:', '')).toBeNull();
		expect(buildMarkerWrap('', 'text')).toBeNull();
	});
});

describe('planMarkerInsertion', () => {
	it('inserts at the caret and places the caret after the space', () => {
		const doc = 'hello world';
		const plan = planMarkerInsertion(
			doc,
			[selection(0, 0, 0, 0)],
			'TODO:'
		);
		expect(plan).not.toBeNull();
		if (!plan) return;
		expect(applyMarkerEdits(doc, plan.edits)).toBe('TODO: hello world');
		expect(plan.selections).toEqual([selection(0, 6, 0, 6)]);
	});

	it('reuses whitespace after the caret instead of doubling it', () => {
		const doc = 'hello world';
		const plan = planMarkerInsertion(
			doc,
			[selection(0, 5, 0, 5)],
			'TODO:'
		);
		if (!plan) throw new Error('expected plan');
		expect(applyMarkerEdits(doc, plan.edits)).toBe('helloTODO: world');
		expect(plan.selections).toEqual([selection(0, 11, 0, 11)]);
	});

	it('inserts at the end of a line and handles multi-line documents', () => {
		const doc = 'a\nb\nc';
		const plan = planMarkerInsertion(
			doc,
			[selection(1, 1, 1, 1)],
			'FIXME:'
		);
		if (!plan) throw new Error('expected plan');
		const next = applyMarkerEdits(doc, plan.edits);
		expect(next).toBe('a\nbFIXME: \nc');
		expect(plan.selections).toEqual([selection(1, 8, 1, 8)]);
	});

	it('supports multiple cursors and maps each caret correctly', () => {
		const doc = 'ab';
		const plan = planMarkerInsertion(
			doc,
			[selection(0, 0, 0, 0), selection(0, 2, 0, 2)],
			'TODO:'
		);
		if (!plan) throw new Error('expected plan');
		expect(applyMarkerEdits(doc, plan.edits)).toBe('TODO: abTODO: ');
		expect(plan.selections).toEqual([
			selection(0, 6, 0, 6),
			selection(0, 14, 0, 14),
		]);
	});

	it('keeps a non-empty selection valid when inserting at its head', () => {
		const doc = 'hello world';
		const plan = planMarkerInsertion(
			doc,
			[selection(0, 0, 0, 5)],
			'TODO:'
		);
		if (!plan) throw new Error('expected plan');
		const next = applyMarkerEdits(doc, plan.edits);
		expect(next).toBe('helloTODO: world');
		expect(plan.selections).toHaveLength(1);
	});

	it('returns null for empty keywords or selections', () => {
		expect(planMarkerInsertion('abc', [selection(0, 0, 0, 0)], '   ')).toBeNull();
		expect(planMarkerInsertion('abc', [], 'TODO:')).toBeNull();
	});
});

describe('planMarkerWrap', () => {
	it('prefixes the selection and keeps the wrapped content selected', () => {
		const doc = 'fix it';
		const plan = planMarkerWrap(doc, [selection(0, 0, 0, 6)], 'TODO:');
		if (!plan) throw new Error('expected plan');
		expect(applyMarkerEdits(doc, plan.edits)).toBe('TODO: fix it');
		expect(plan.selections).toEqual([selection(0, 6, 0, 12)]);
	});

	it('preserves a reversed selection direction', () => {
		const doc = 'fix it';
		const plan = planMarkerWrap(doc, [selection(0, 6, 0, 0)], 'TODO:');
		if (!plan) throw new Error('expected plan');
		expect(applyMarkerEdits(doc, plan.edits)).toBe('TODO: fix it');
		expect(plan.selections).toEqual([selection(0, 12, 0, 6)]);
	});

	it('wraps multi-line selections and reports line/column positions', () => {
		const doc = 'line1\nline2';
		const plan = planMarkerWrap(doc, [selection(0, 0, 1, 5)], 'TODO:');
		if (!plan) throw new Error('expected plan');
		const next = applyMarkerEdits(doc, plan.edits);
		expect(next).toBe('TODO: line1\nline2');
		expect(plan.selections).toEqual([selection(0, 6, 1, 5)]);
	});

	it('wraps every selection with multiple cursors', () => {
		const doc = 'one two three';
		const plan = planMarkerWrap(
			doc,
			[selection(0, 0, 0, 3), selection(0, 8, 0, 13)],
			'TODO:'
		);
		if (!plan) throw new Error('expected plan');
		expect(applyMarkerEdits(doc, plan.edits)).toBe(
			'TODO: one two TODO: three'
		);
		expect(plan.selections).toEqual([
			selection(0, 6, 0, 9),
			selection(0, 20, 0, 25),
		]);
	});

	it('ignores empty selections and rejects missing selection', () => {
		const doc = 'text';
		expect(
			planMarkerWrap(doc, [selection(0, 1, 0, 1)], 'TODO:')
		).toBeNull();
		expect(planMarkerWrap(doc, [], 'TODO:')).toBeNull();
		expect(
			planMarkerWrap(doc, [selection(0, 0, 0, 4)], '   ')
		).toBeNull();
	});
});
