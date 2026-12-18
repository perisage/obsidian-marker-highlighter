import { ChangeSet, Text, type ChangeSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { resolveChangedLineRange } from '../src/editor/change-range';

const lines = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];

function resolve(spec: ChangeSpec) {
	const oldDoc = Text.of(lines);
	const changes = ChangeSet.of(spec, oldDoc.length);
	const newDoc = changes.apply(oldDoc);
	return resolveChangedLineRange(oldDoc, newDoc, changes);
}

function lineStart(lineIndex: number): number {
	return Text.of(lines).line(lineIndex + 1).from;
}

function lineEnd(lineIndex: number): number {
	return Text.of(lines).line(lineIndex + 1).to;
}

describe('editor changed line range', () => {
	it('returns null for an empty changeset', () => {
		expect(resolve(ChangeSet.empty(Text.of(lines).length))).toBeNull();
	});

	it('maps same-line insertions and replacements', () => {
		expect(
			resolve({
				from: lineStart(1) + 2,
				to: lineStart(1) + 2,
				insert: 'X',
			})
		).toEqual({
			oldStartLine: 1,
			oldEndLine: 1,
			newStartLine: 1,
			newEndLine: 1,
		});
		expect(
			resolve({
				from: lineStart(2),
				to: lineStart(2) + 2,
				insert: 'ga',
			})
		).toEqual({
			oldStartLine: 2,
			oldEndLine: 2,
			newStartLine: 2,
			newEndLine: 2,
		});
	});

	it('maps newline insertions at line ends and starts', () => {
		expect(
			resolve({ from: lineEnd(1), to: lineEnd(1), insert: '\n' })
		).toEqual({
			oldStartLine: 1,
			oldEndLine: 1,
			newStartLine: 1,
			newEndLine: 2,
		});
		expect(
			resolve({ from: lineStart(2), to: lineStart(2), insert: '\n' })
		).toEqual({
			oldStartLine: 2,
			oldEndLine: 2,
			newStartLine: 2,
			newEndLine: 3,
		});
	});

	it('maps newline deletions that join or remove lines', () => {
		expect(
			resolve({ from: lineEnd(1), to: lineStart(2), insert: '' })
		).toEqual({
			oldStartLine: 1,
			oldEndLine: 2,
			newStartLine: 1,
			newEndLine: 1,
		});
		expect(
			resolve({ from: lineStart(1), to: lineStart(3), insert: '' })
		).toEqual({
			oldStartLine: 1,
			oldEndLine: 3,
			newStartLine: 1,
			newEndLine: 1,
		});
	});

	it('maps multi-line replacements and document end edits', () => {
		expect(
			resolve({ from: lineStart(1), to: lineEnd(3), insert: 'x\ny' })
		).toEqual({
			oldStartLine: 1,
			oldEndLine: 3,
			newStartLine: 1,
			newEndLine: 2,
		});
		expect(
			resolve({ from: lineEnd(4), to: lineEnd(4), insert: '!' })
		).toEqual({
			oldStartLine: 4,
			oldEndLine: 4,
			newStartLine: 4,
			newEndLine: 4,
		});
	});

	it('unions several changed ranges from one transaction', () => {
		expect(
			resolve([
				{
					from: lineStart(1) + 1,
					to: lineStart(1) + 1,
					insert: 'X',
				},
				{
					from: lineStart(3),
					to: lineStart(3),
					insert: '\n',
				},
			])
		).toEqual({
			oldStartLine: 1,
			oldEndLine: 3,
			newStartLine: 1,
			newEndLine: 4,
		});
	});
});
