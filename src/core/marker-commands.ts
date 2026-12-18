import { normalizeKeyword } from './markers';
import type { MarkerTreeItem, MarkerTreeScan } from './types';

export interface MarkerTextPosition {
	line: number;
	ch: number;
}

export interface MarkerTextSelection {
	anchor: MarkerTextPosition;
	head: MarkerTextPosition;
}

export interface MarkerTextEdit {
	from: MarkerTextPosition;
	to: MarkerTextPosition;
	text: string;
}

export interface PlannedMarkerEdits {
	edits: MarkerTextEdit[];
	selections: MarkerTextSelection[];
}

export interface MarkerInsertion {
	text: string;
	/** Offset of the caret inside `text` (may equal `text.length`). */
	cursorOffset: number;
}

export interface MarkerWrap {
	text: string;
	contentStart: number;
	contentEnd: number;
}

export function compareMarkerPositions(
	a: MarkerTextPosition,
	b: MarkerTextPosition
): number {
	return a.line - b.line || a.ch - b.ch;
}

/** Flatten a Marker Tree scan into source-ordered marker occurrences. */
export function flattenMarkerScan(scan: MarkerTreeScan): MarkerTreeItem[] {
	const items: MarkerTreeItem[] = [];
	for (const group of scan.groups) {
		for (const item of group.items) items.push(item);
	}
	items.sort((a, b) => a.line - b.line || a.ch - b.ch);
	return items;
}

/**
 * Find the marker after (`direction > 0`) or before (`direction < 0`) the
 * cursor, wrapping around at the end/start of the note. Positions strictly at
 * a marker start skip that marker so repeated jumps cycle through all markers.
 */
export function findAdjacentMarker(
	items: readonly MarkerTreeItem[],
	cursor: MarkerTextPosition,
	direction: 1 | -1
): MarkerTreeItem | null {
	if (items.length === 0) return null;
	if (direction > 0) {
		for (const item of items) {
			if (compareMarkerPositions({ line: item.line, ch: item.ch }, cursor) > 0) {
				return item;
			}
		}
		return items[0] ?? null;
	}
	for (let i = items.length - 1; i >= 0; i--) {
		const item = items[i];
		if (
			item &&
			compareMarkerPositions({ line: item.line, ch: item.ch }, cursor) < 0
		) {
			return item;
		}
	}
	return items[items.length - 1] ?? null;
}

/**
 * Text inserted at the caret for a marker keyword. A trailing space is added
 * when needed; when the caret already sits before whitespace the existing
 * whitespace is reused so no double space is produced.
 */
export function buildMarkerInsertion(
	keyword: string,
	nextChar: string
): MarkerInsertion | null {
	const normalized = normalizeKeyword(keyword);
	if (!normalized) return null;
	if (nextChar === ' ' || nextChar === '\t') {
		return { text: normalized, cursorOffset: normalized.length + 1 };
	}
	return {
		text: `${normalized} `,
		cursorOffset: normalized.length + 1,
	};
}

/**
 * Prefix selected text with a marker keyword, e.g. "TODO: selected text".
 * The offsets delimit the original selected content inside `text`.
 */
export function buildMarkerWrap(
	keyword: string,
	selected: string
): MarkerWrap | null {
	const normalized = normalizeKeyword(keyword);
	if (!normalized || !selected) return null;
	const separator = /^[ \t\r\n]/.test(selected) ? '' : ' ';
	const contentStart = normalized.length + separator.length;
	return {
		text: `${normalized}${separator}${selected}`,
		contentStart,
		contentEnd: contentStart + selected.length,
	};
}

// Character offsets use UTF-16 code units, matching CodeMirror and Obsidian's
// `ch` positions. Only "\n" separates lines in the editor document.
function offsetFromPosition(text: string, position: MarkerTextPosition): number {
	const line = Math.max(0, position.line);
	let offset = 0;
	let currentLine = 0;
	while (currentLine < line) {
		const next = text.indexOf('\n', offset);
		if (next === -1) return text.length;
		offset = next + 1;
		currentLine++;
	}
	return Math.min(text.length, offset + Math.max(0, position.ch));
}

function positionFromOffset(
	text: string,
	offset: number
): MarkerTextPosition {
	const clamped = Math.max(0, Math.min(text.length, offset));
	let line = 0;
	let lineStart = 0;
	for (let i = 0; i < clamped; i++) {
		if (text.charCodeAt(i) === 10) {
			line++;
			lineStart = i + 1;
		}
	}
	return { line, ch: clamped - lineStart };
}

interface OffsetEdit {
	start: number;
	end: number;
	text: string;
	cursorOffset: number;
	contentStart: number;
	contentEnd: number;
	reversed: boolean;
}

interface AppliedOffsetEdit extends OffsetEdit {
	newStart: number;
}

function buildEditedText(
	docText: string,
	edits: readonly OffsetEdit[]
): { newText: string; applied: AppliedOffsetEdit[] } {
	const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
	let out = '';
	let cursor = 0;
	const applied: AppliedOffsetEdit[] = [];
	for (const edit of sorted) {
		if (edit.start < cursor) continue;
		out += docText.slice(cursor, edit.start);
		const newStart = out.length;
		out += edit.text;
		applied.push({ ...edit, newStart });
		cursor = edit.end;
	}
	out += docText.slice(cursor);
	return { newText: out, applied };
}

function toDocumentEdits(
	docText: string,
	applied: readonly AppliedOffsetEdit[]
): MarkerTextEdit[] {
	return applied.map((edit) => ({
		from: positionFromOffset(docText, edit.start),
		to: positionFromOffset(docText, edit.end),
		text: edit.text,
	}));
}

/** Shift an untouched original offset across all insertions before it. */
function shiftOffsetPastEdits(
	offset: number,
	applied: readonly AppliedOffsetEdit[],
	afterEqual: boolean
): number {
	let shift = 0;
	for (const edit of applied) {
		if (
			edit.end < offset ||
			(edit.end === offset && (afterEqual || edit.start < edit.end))
		) {
			shift += edit.text.length - (edit.end - edit.start);
			continue;
		}
		if (edit.start >= offset) break;
	}
	return offset + shift;
}

/**
 * Plan insert-at-cursor edits for every selection. Edits are ordinary range
 * replacements, so applying them through the editor keeps native undo/redo.
 */
export function planMarkerInsertion(
	docText: string,
	selections: readonly MarkerTextSelection[],
	keyword: string
): PlannedMarkerEdits | null {
	if (selections.length === 0) return null;
	const points = new Map<number, MarkerInsertion>();
	for (const selection of selections) {
		const headOffset = offsetFromPosition(docText, selection.head);
		if (points.has(headOffset)) continue;
		const insertion = buildMarkerInsertion(
			keyword,
			docText.charAt(headOffset)
		);
		if (!insertion) return null;
		points.set(headOffset, insertion);
	}
	if (points.size === 0) return null;

	const offsetEdits: OffsetEdit[] = Array.from(points.entries())
		.sort((a, b) => a[0] - b[0])
		.map(([offset, insertion]) => ({
			start: offset,
			end: offset,
			text: insertion.text,
			cursorOffset: insertion.cursorOffset,
			contentStart: 0,
			contentEnd: 0,
			reversed: false,
		}));
	const { newText, applied } = buildEditedText(docText, offsetEdits);
	const cursorByOffset = new Map<number, number>();
	for (const edit of applied) {
		cursorByOffset.set(edit.start, edit.newStart + edit.cursorOffset);
	}

	const newSelections = selections.map((selection): MarkerTextSelection => {
		const anchorOffset = offsetFromPosition(docText, selection.anchor);
		const headOffset = offsetFromPosition(docText, selection.head);
		let newAnchor: number;
		let newHead: number;
		if (anchorOffset === headOffset) {
			const cursor =
				cursorByOffset.get(headOffset) ??
				shiftOffsetPastEdits(headOffset, applied, true);
			newAnchor = cursor;
			newHead = cursor;
		} else {
			// Insertions happen at the caret (head). The anchor stays put
			// when it is before the caret and shifts with the inserted text
			// when it is after it.
			newAnchor = shiftOffsetPastEdits(anchorOffset, applied, false);
			newHead =
				cursorByOffset.get(headOffset) ??
				shiftOffsetPastEdits(headOffset, applied, true);
		}
		return {
			anchor: positionFromOffset(newText, newAnchor),
			head: positionFromOffset(newText, newHead),
		};
	});

	return {
		edits: toDocumentEdits(docText, applied),
		selections: newSelections,
	};
}

/**
 * Plan wrapping every non-empty selection with a marker keyword. The wrapped
 * content stays selected with the original selection direction preserved.
 */
export function planMarkerWrap(
	docText: string,
	selections: readonly MarkerTextSelection[],
	keyword: string
): PlannedMarkerEdits | null {
	const candidates: OffsetEdit[] = [];
	const seen = new Set<string>();
	for (const selection of selections) {
		const anchorOffset = offsetFromPosition(docText, selection.anchor);
		const headOffset = offsetFromPosition(docText, selection.head);
		if (anchorOffset === headOffset) continue;
		const start = Math.min(anchorOffset, headOffset);
		const end = Math.max(anchorOffset, headOffset);
		const key = `${start}:${end}`;
		if (seen.has(key)) continue;
		const wrap = buildMarkerWrap(
			keyword,
			docText.slice(start, end)
		);
		if (!wrap) return null;
		seen.add(key);
		candidates.push({
			start,
			end,
			text: wrap.text,
			cursorOffset: 0,
			contentStart: wrap.contentStart,
			contentEnd: wrap.contentEnd,
			reversed: anchorOffset > headOffset,
		});
	}
	if (candidates.length === 0) return null;
	candidates.sort((a, b) => a.start - b.start || a.end - b.end);

	const offsetEdits: OffsetEdit[] = [];
	let lastEnd = -1;
	for (const candidate of candidates) {
		if (candidate.start < lastEnd) continue;
		offsetEdits.push(candidate);
		lastEnd = candidate.end;
	}
	if (offsetEdits.length === 0) return null;

	const { newText, applied } = buildEditedText(docText, offsetEdits);
	const newSelections = applied.map((edit): MarkerTextSelection => {
		const anchorOffset = edit.reversed
			? edit.newStart + edit.contentEnd
			: edit.newStart + edit.contentStart;
		const headOffset = edit.reversed
			? edit.newStart + edit.contentStart
			: edit.newStart + edit.contentEnd;
		return {
			anchor: positionFromOffset(newText, anchorOffset),
			head: positionFromOffset(newText, headOffset),
		};
	});

	return {
		edits: toDocumentEdits(docText, applied),
		selections: newSelections,
	};
}

/** Apply planned edits to plain text (used by tests and previews). */
export function applyMarkerEdits(
	docText: string,
	edits: readonly MarkerTextEdit[]
): string {
	const offsetEdits = edits
		.map((edit) => ({
			start: offsetFromPosition(docText, edit.from),
			end: offsetFromPosition(docText, edit.to),
			text: edit.text,
			cursorOffset: 0,
			contentStart: 0,
			contentEnd: 0,
			reversed: false,
		}))
		.sort((a, b) => a.start - b.start || a.end - b.end);
	let out = '';
	let cursor = 0;
	for (const edit of offsetEdits) {
		if (edit.start < cursor) continue;
		out += docText.slice(cursor, edit.start) + edit.text;
		cursor = edit.end;
	}
	return out + docText.slice(cursor);
}
