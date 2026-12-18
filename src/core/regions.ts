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
	region: 'inlineCode' | 'comment' | 'math';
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
type InlineState = CommentKind | 'math' | null;

const FRONTMATTER_OPEN_RE = /^\uFEFF?---\s*$/;
const FRONTMATTER_CLOSE_RE = /^(---|\.\.\.)\s*$/;
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const ATX_HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const LIST_MARKER_RE = /^([-+*]|\d{1,9}[.)])([ \t]+|$)/;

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

function findUnescaped(line: string, needle: string, from: number): number {
	let index = line.indexOf(needle, from);
	while (index !== -1) {
		if (!isEscaped(line, index)) return index;
		index = line.indexOf(needle, index + 1);
	}
	return -1;
}

// CommonMark-ish inline math: the opening `$` must be followed by
// non-whitespace and the closing `$` must be preceded by non-whitespace and not
// followed by a digit, so prices such as "$5 and $10" stay plain text.
function findInlineMathClose(line: string, from: number): number {
	let i = from;
	while (i < line.length) {
		const index = line.indexOf('$', i);
		if (index === -1) return -1;
		if (!isEscaped(line, index)) {
			const before = line[index - 1] ?? '';
			const after = line[index + 1] ?? '';
			if (before && !/\s/.test(before) && !/\d/.test(after)) return index;
		}
		i = index + 1;
	}
	return -1;
}

// Splits leading blockquote markers (`>`, `> >`, with up to three leading
// spaces before each marker) from the line content.
function splitBlockquote(line: string): { depth: number; content: string } {
	let i = 0;
	let depth = 0;
	while (i < line.length) {
		let spaces = 0;
		while (spaces < 3 && line[i] === ' ') {
			spaces++;
			i++;
		}
		if (line[i] !== '>') {
			i -= spaces;
			break;
		}
		depth++;
		i++;
		if (line[i] === ' ') i++;
	}
	return { depth, content: line.slice(i) };
}

// Removes exactly `depth` blockquote markers from the start of a line, or
// returns null when the line no longer belongs to that blockquote.
function stripBlockquoteDepth(line: string, depth: number): string | null {
	let i = 0;
	for (let d = 0; d < depth; d++) {
		let spaces = 0;
		while (spaces < 3 && line[i] === ' ') {
			spaces++;
			i++;
		}
		if (line[i] !== '>') return null;
		i++;
		if (line[i] === ' ') i++;
	}
	return line.slice(i);
}

// Leading whitespace width in columns, expanding tabs to 4-column stops.
function measureIndent(text: string): { columns: number; index: number } {
	let columns = 0;
	let index = 0;
	while (index < text.length) {
		const ch = text[index];
		if (ch === ' ') {
			columns++;
			index++;
		} else if (ch === '\t') {
			columns += 4 - (columns % 4);
			index++;
		} else {
			break;
		}
	}
	return { columns, index };
}

function listContentIndent(
	indent: number,
	marker: string,
	trailing: string
): number {
	let column = indent + marker.length;
	if (!trailing) return column + 1;
	for (const ch of trailing) {
		column += ch === '\t' ? 4 - (column % 4) : 1;
	}
	return column;
}

interface InlineScan {
	spans: RegionSpan[];
	openState: InlineState;
}

function scanInlineLine(line: string, openState: InlineState): InlineScan {
	const spans: RegionSpan[] = [];
	let state = openState;
	let i = 0;
	while (i < line.length) {
		if (state === 'math') {
			const end = findUnescaped(line, '$$', i);
			if (end === -1) {
				if (i < line.length) {
					spans.push({ from: i, to: line.length, region: 'math' });
				}
				return { spans, openState: 'math' };
			}
			spans.push({ from: i, to: end + 2, region: 'math' });
			i = end + 2;
			state = null;
			continue;
		}

		if (state) {
			const closer = state === 'html' ? '-->' : '%%';
			const end = line.indexOf(closer, i);
			if (end === -1) {
				if (i < line.length) {
					spans.push({ from: i, to: line.length, region: 'comment' });
				}
				return { spans, openState: state };
			}
			spans.push({ from: i, to: end + closer.length, region: 'comment' });
			i = end + closer.length;
			state = null;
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

		if (line[i] === '$' && !isEscaped(line, i)) {
			if (line.startsWith('$$', i)) {
				const end = findUnescaped(line, '$$', i + 2);
				if (end === -1) {
					// Display math continues on the following lines.
					spans.push({ from: i, to: line.length, region: 'math' });
					return { spans, openState: 'math' };
				}
				spans.push({ from: i, to: end + 2, region: 'math' });
				i = end + 2;
				continue;
			}
			const next = line[i + 1] ?? '';
			if (next && !/\s/.test(next)) {
				const end = findInlineMathClose(line, i + 1);
				if (end !== -1) {
					spans.push({ from: i, to: end + 1, region: 'math' });
					i = end + 1;
					continue;
				}
			}
			i++;
			continue;
		}

		if (line.startsWith('<!--', i)) {
			const end = line.indexOf('-->', i + 4);
			if (end === -1) {
				spans.push({ from: i, to: line.length, region: 'comment' });
				return { spans, openState: 'html' };
			}
			spans.push({ from: i, to: end + 3, region: 'comment' });
			i = end + 3;
			continue;
		}

		if (line.startsWith('%%', i)) {
			const end = line.indexOf('%%', i + 2);
			if (end === -1) {
				spans.push({ from: i, to: line.length, region: 'comment' });
				return { spans, openState: 'obsidian' };
			}
			spans.push({ from: i, to: end + 2, region: 'comment' });
			i = end + 2;
			continue;
		}

		i++;
	}
	// An empty line inside a multi-line comment keeps the comment open.
	return { spans, openState: state };
}

// Classifies every line of a Markdown document once. Used by the editor
// decorations, Reading view post-processor and Marker Tree collection so all
// three views agree on what is body text, frontmatter, code, math or a
// comment.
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

	let fence: { char: string; length: number; quoteDepth: number } | null = null;
	let openState: InlineState = null;
	let listStack: number[] = [];
	let paragraphOpen = false;
	let indentedCode = false;
	let quoteDepth = 0;

	for (let i = start; i < lines.length; i++) {
		const line = lines[i] ?? '';

		if (fence) {
			if (fence.quoteDepth > 0) {
				const stripped = stripBlockquoteDepth(line, fence.quoteDepth);
				if (stripped !== null) {
					result[i] = { base: 'codeBlock', spans: [] };
					const closer = parseFenceCloser(stripped);
					if (closer && closer.char === fence.char && closer.length >= fence.length) {
						fence = null;
					}
					continue;
				}
				// The blockquote ended without closing the fence: the fence ends
				// with its container and this line is processed normally below.
				fence = null;
			} else {
				result[i] = { base: 'codeBlock', spans: [] };
				const closer = parseFenceCloser(line);
				if (closer && closer.char === fence.char && closer.length >= fence.length) {
					fence = null;
				}
				continue;
			}
		}

		// A multi-line comment or display math block takes precedence over
		// fence openers and code blocks inside it.
		if (openState) {
			const scanned = scanInlineLine(line, openState);
			openState = scanned.openState;
			result[i] = { base: 'text', spans: scanned.spans };
			paragraphOpen = false;
			indentedCode = false;
			continue;
		}

		const quote = splitBlockquote(line);
		if (quote.depth !== quoteDepth) {
			quoteDepth = quote.depth;
			// Separate containers do not share paragraph or list state.
			listStack = [];
			paragraphOpen = false;
			indentedCode = false;
		}

		const content = quote.content;
		if (!content.trim()) {
			if (indentedCode) {
				result[i] = { base: 'codeBlock', spans: [] };
			}
			paragraphOpen = false;
			continue;
		}

		const opener = parseFenceOpener(content);
		if (opener) {
			result[i] = { base: 'codeBlock', spans: [] };
			fence = { ...opener, quoteDepth: quote.depth };
			paragraphOpen = false;
			indentedCode = false;
			continue;
		}

		const measured = measureIndent(content);
		const rest = content.slice(measured.index);
		let baseIndent = 0;
		if (quote.depth === 0) {
			while (
				listStack.length > 0 &&
				(listStack[listStack.length - 1] ?? 0) > measured.columns
			) {
				listStack.pop();
			}
			baseIndent = listStack[listStack.length - 1] ?? 0;
		}
		const relativeIndent = measured.columns - baseIndent;

		// Indented code blocks (four columns relative to the current container)
		// cannot interrupt a paragraph, matching CommonMark.
		if (relativeIndent >= 4 && (indentedCode || !paragraphOpen)) {
			result[i] = { base: 'codeBlock', spans: [] };
			indentedCode = true;
			paragraphOpen = false;
			continue;
		}
		indentedCode = false;

		let isListLine = false;
		if (quote.depth === 0 && relativeIndent < 4) {
			const listMatch = LIST_MARKER_RE.exec(rest);
			if (listMatch) {
				isListLine = true;
				listStack.push(
					listContentIndent(
						measured.columns,
						listMatch[1] ?? '',
						listMatch[2] ?? ''
					)
				);
			}
		}

		const scanned = scanInlineLine(line, null);
		openState = scanned.openState;
		result[i] = { base: 'text', spans: scanned.spans };
		paragraphOpen = isListLine || !ATX_HEADING_RE.test(rest);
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
	// Frontmatter is rendered by Obsidian as note Properties, comments are not
	// note content, and math is rendered by MathJax, so none of them can ever
	// be highlighted.
	if (
		region === 'frontmatter' ||
		region === 'comment' ||
		region === 'math' ||
		!item
	) {
		return false;
	}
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
	if (
		region === 'frontmatter' ||
		region === 'comment' ||
		region === 'math' ||
		!compiled
	) {
		return false;
	}
	return compiled.entries.some((entry) => markerAllowsRegion(entry.item, region));
}

// Maps a Reading-view DOM text ancestor to the same region vocabulary used by
// the Markdown text scanner. Frontmatter includes Obsidian's rendered
// Properties panel (`.metadata-container`); both are always rejected, so a
// note's properties never get decorated. Comments are not present in rendered
// content; math is rendered by MathJax and always rejected.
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
		if (
			classes?.contains('math') ||
			classes?.contains('math-block') ||
			classes?.contains('math-inline') ||
			classes?.contains('MathJax') ||
			el.tagName === 'MJX-CONTAINER'
		) {
			return 'math';
		}
		if (el.tagName === 'PRE' || classes?.contains('code-block')) {
			return 'codeBlock';
		}
		if (el.tagName === 'CODE') inlineCode = true;
	}
	return inlineCode ? 'inlineCode' : 'text';
}
