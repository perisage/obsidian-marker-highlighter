import type {
	CompiledMatcher,
	MarkerItem,
	TextRegion,
} from './types';

export interface RegionSpan {
	/** Start column in the line (inclusive). */
	from: number;
	/** End column in the line (exclusive). */
	to: number;
	region: 'inlineCode' | 'comment';
}

export type LineBaseRegion = 'text' | 'frontmatter' | 'codeBlock';

export interface LineRegionInfo {
	base: LineBaseRegion;
	/** Inline spans inside a `text` line, sorted and non-overlapping. */
	spans: RegionSpan[];
}

export interface DocumentRegions {
	lines: LineRegionInfo[];
}

type CommentKind = 'html' | 'obsidian';

const FRONTMATTER_OPEN_RE = /^\uFEFF?---\s*$/;
const FRONTMATTER_CLOSE_RE = /^(---|\.\.\.)\s*$/;
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

const EMPTY_LINE: LineRegionInfo = { base: 'text', spans: [] };

function parseFenceOpener(line: string): { char: string; length: number } | null {
	const match = FENCE_OPEN_RE.exec(line);
	if (!match || !match[1]) return null;
	const marker = match[1];
	const info = match[2] ?? '';
	// A backtick fence's info string cannot contain a backtick; lines such as
	// ```code``` are inline code spans, not fenced code blocks.
	if ((marker[0] ?? '') === '`' && info.includes('`')) return null;
	return { char: marker[0] ?? '`', length: marker.length };
}

function parseFenceCloser(line: string): { char: string; length: number } | null {
	const match = FENCE_CLOSE_RE.exec(line);
	if (!match || !match[1]) return null;
	const marker = match[1];
	return { char: marker[0] ?? '`', length: marker.length };
}

function isEscaped(text: string, index: number): boolean {
	let backslashes = 0;
	for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) backslashes++;
	return backslashes % 2 === 1;
}

// Finds the next backtick run of exactly `length` characters, starting at
// `from`. Runs of a different length are skipped, matching CommonMark.
function findClosingBackticks(line: string, from: number, length: number): number {
	let i = from;
	while (i < line.length) {
		const index = line.indexOf('`', i);
		if (index === -1) return -1;
		let end = index;
		while (line[end] === '`') end++;
		if (end - index === length) return index;
		i = end;
	}
	return -1;
}

interface InlineScan {
	spans: RegionSpan[];
	openComment: CommentKind | null;
}

function scanInlineLine(
	line: string,
	openComment: CommentKind | null
): InlineScan {
	const spans: RegionSpan[] = [];
	let comment = openComment;
	let i = 0;
	while (i < line.length) {
		if (comment) {
			const closer = comment === 'html' ? '-->' : '%%';
			const end = line.indexOf(closer, i);
			if (end === -1) {
				if (i < line.length) {
					spans.push({ from: i, to: line.length, region: 'comment' });
				}
				return { spans, openComment: comment };
			}
			spans.push({ from: i, to: end + closer.length, region: 'comment' });
			i = end + closer.length;
			comment = null;
			continue;
		}

		if (line[i] === '`' && !isEscaped(line, i)) {
			let runEnd = i;
			while (line[runEnd] === '`') runEnd++;
			const runLength = runEnd - i;
			const closerIndex = findClosingBackticks(line, runEnd, runLength);
			if (closerIndex === -1) {
				// Unmatched backticks stay literal text.
				i = runEnd;
				continue;
			}
			spans.push({
				from: i,
				to: closerIndex + runLength,
				region: 'inlineCode',
			});
			i = closerIndex + runLength;
			continue;
		}

		if (line.startsWith('<!--', i)) {
			const end = line.indexOf('-->', i + 4);
			if (end === -1) {
				spans.push({ from: i, to: line.length, region: 'comment' });
				return { spans, openComment: 'html' };
			}
			spans.push({ from: i, to: end + 3, region: 'comment' });
			i = end + 3;
			continue;
		}

		if (line.startsWith('%%', i)) {
			const end = line.indexOf('%%', i + 2);
			if (end === -1) {
				spans.push({ from: i, to: line.length, region: 'comment' });
				return { spans, openComment: 'obsidian' };
			}
			spans.push({ from: i, to: end + 2, region: 'comment' });
			i = end + 2;
			continue;
		}

		i++;
	}
	// An empty line inside a multi-line comment keeps the comment open.
	return { spans, openComment: comment };
}

// Classifies every line of a Markdown document once. Used by the editor
// decorations, Reading view post-processor and Marker Tree collection so all
// three views agree on what is body text, frontmatter, code or a comment.
export function analyzeMarkdownLines(lines: readonly string[]): DocumentRegions {
	const result: LineRegionInfo[] = lines.map(() => ({ base: 'text', spans: [] }));
	if (lines.length === 0) return { lines: result };

	let start = 0;
	const first = lines[0] ?? '';
	if (FRONTMATTER_OPEN_RE.test(first)) {
		for (let i = 1; i < lines.length; i++) {
			if (FRONTMATTER_CLOSE_RE.test(lines[i] ?? '')) {
				for (let j = 0; j <= i; j++) {
					result[j] = { base: 'frontmatter', spans: [] };
				}
				start = i + 1;
				break;
			}
		}
	}

	let fence: { char: string; length: number } | null = null;
	let comment: CommentKind | null = null;

	for (let i = start; i < lines.length; i++) {
		const line = lines[i] ?? '';

		if (fence) {
			result[i] = { base: 'codeBlock', spans: [] };
			const closer = parseFenceCloser(line);
			if (closer && closer.char === fence.char && closer.length >= fence.length) {
				fence = null;
			}
			continue;
		}

		// A multi-line comment takes precedence over fence openers inside it.
		if (comment) {
			const scanned = scanInlineLine(line, comment);
			comment = scanned.openComment;
			result[i] = { base: 'text', spans: scanned.spans };
			continue;
		}

		const opener = parseFenceOpener(line);
		if (opener) {
			result[i] = { base: 'codeBlock', spans: [] };
			fence = opener;
			continue;
		}

		const scanned = scanInlineLine(line, null);
		comment = scanned.openComment;
		result[i] = { base: 'text', spans: scanned.spans };
	}

	return { lines: result };
}

export function analyzeMarkdownRegions(
	text: string | null | undefined
): DocumentRegions {
	return analyzeMarkdownLines((text || '').split(/\r?\n/));
}

export function lineRegionInfoAt(
	regions: DocumentRegions | null | undefined,
	lineIndex: number
): LineRegionInfo {
	return regions?.lines[lineIndex] ?? EMPTY_LINE;
}

// Returns the region covering a column of a line. A column at the boundary of
// a span belongs to the following span when `column < span.to`.
export function regionAt(
	info: LineRegionInfo | null | undefined,
	column: number
): TextRegion {
	if (!info) return 'text';
	if (info.base !== 'text') return info.base;
	for (const span of info.spans) {
		if (column < span.from) return 'text';
		if (column < span.to) return span.region;
	}
	return 'text';
}

export function markerAllowsRegion(
	item: Pick<MarkerItem, 'matchRegions'> | null | undefined,
	region: TextRegion
): boolean {
	if (region === 'text') return true;
	// Frontmatter is rendered by Obsidian as note Properties and comments are
	// not note content, so neither can ever be highlighted.
	if (region === 'frontmatter' || region === 'comment' || !item) return false;
	return Array.isArray(item.matchRegions) && item.matchRegions.includes(region);
}

export function isMatchHighlightable(
	item: Pick<MarkerItem, 'matchRegions'> | null | undefined,
	lineInfo: LineRegionInfo | null | undefined,
	column: number
): boolean {
	return markerAllowsRegion(item, regionAt(lineInfo, column));
}

// Whether any enabled marker compiled into the matcher opts into `region`.
// Views use this to skip whole nodes/blocks that can never match.
export function matcherUsesRegion(
	compiled: CompiledMatcher | null | undefined,
	region: TextRegion
): boolean {
	if (region === 'text') return true;
	if (region === 'frontmatter' || region === 'comment' || !compiled) return false;
	return compiled.entries.some((entry) => markerAllowsRegion(entry.item, region));
}

// Maps a Reading-view DOM text ancestor to the same region vocabulary used by
// the Markdown text scanner. Frontmatter includes Obsidian's rendered
// Properties panel (`.metadata-container`); both are always rejected, so a
// note's properties never get decorated. Comments are not present in rendered
// content.
export function classifyReadingRegion(
	element: Element | null | undefined
): TextRegion {
	let inlineCode = false;
	for (let el = element ?? null; el; el = el.parentElement) {
		const classes = el.classList;
		if (
			classes?.contains('frontmatter') ||
			classes?.contains('metadata-container')
		) {
			return 'frontmatter';
		}
		if (el.tagName === 'PRE' || classes?.contains('code-block')) {
			return 'codeBlock';
		}
		if (el.tagName === 'CODE') inlineCode = true;
	}
	return inlineCode ? 'inlineCode' : 'text';
}
