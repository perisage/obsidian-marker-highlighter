import type { ChangeSet, Text } from '@codemirror/state';

export interface ChangedLineRange {
	oldStartLine: number;
	oldEndLine: number;
	newStartLine: number;
	newEndLine: number;
}

function clampPosition(doc: Text, position: number): number {
	return Math.max(0, Math.min(position, doc.length));
}

/**
 * Maps a CodeMirror ChangeSet to inclusive 0-based line ranges in the old and
 * new documents. Multiple changes in one transaction are covered by the union
 * of their line ranges. Returns null when the changeset is empty.
 */
export function resolveChangedLineRange(
	oldDoc: Text,
	newDoc: Text,
	changes: ChangeSet
): ChangedLineRange | null {
	if (changes.empty) return null;
	let oldStartLine = Number.POSITIVE_INFINITY;
	let oldEndLine = -1;
	let newStartLine = Number.POSITIVE_INFINITY;
	let newEndLine = -1;
	changes.iterChangedRanges(
		(fromA, toA, fromB, toB) => {
			const oldFrom =
				oldDoc.lineAt(clampPosition(oldDoc, fromA)).number - 1;
			const oldTo = oldDoc.lineAt(clampPosition(oldDoc, toA)).number - 1;
			const newFrom =
				newDoc.lineAt(clampPosition(newDoc, fromB)).number - 1;
			const newTo = newDoc.lineAt(clampPosition(newDoc, toB)).number - 1;
			oldStartLine = Math.min(oldStartLine, oldFrom);
			oldEndLine = Math.max(oldEndLine, oldTo);
			newStartLine = Math.min(newStartLine, newFrom);
			newEndLine = Math.max(newEndLine, newTo);
		},
		true
	);
	if (!Number.isFinite(oldStartLine) || !Number.isFinite(newStartLine)) {
		return null;
	}
	return { oldStartLine, oldEndLine, newStartLine, newEndLine };
}
