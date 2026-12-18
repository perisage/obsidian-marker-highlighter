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

export const REGION_BLOCK_LINES = 64;

type FrontmatterStage = 'probe' | 'inside' | 'closed';

interface FenceState {
	char: string;
	length: number;
	quoteDepth: number;
}

interface RegionState {
	frontmatter: FrontmatterStage;
	fence: FenceState | null;
	openState: InlineState;
	quoteDepth: number;
	listStack: number[];
	paragraphOpen: boolean;
	indentedCode: boolean;
}

interface RegionBlock {
	startState: RegionState;
	lines: LineRegionInfo[];
}

function createInitialState(frontmatter: FrontmatterStage): RegionState {
	return {
		frontmatter,
		fence: null,
		openState: null,
		quoteDepth: 0,
		listStack: [],
		paragraphOpen: false,
		indentedCode: false,
	};
}

function cloneRegionState(state: RegionState): RegionState {
	return {
		frontmatter: state.frontmatter,
		fence: state.fence ? { ...state.fence } : null,
		openState: state.openState,
		quoteDepth: state.quoteDepth,
		listStack: state.listStack.slice(),
		paragraphOpen: state.paragraphOpen,
		indentedCode: state.indentedCode,
	};
}

function sameFence(left: FenceState | null, right: FenceState | null): boolean {
	if (left === right) return true;
	if (!left || !right) return false;
	return (
		left.char === right.char &&
		left.length === right.length &&
		left.quoteDepth === right.quoteDepth
	);
}

function regionStatesEqual(left: RegionState, right: RegionState): boolean {
	return (
		left.frontmatter === right.frontmatter &&
		left.openState === right.openState &&
		left.quoteDepth === right.quoteDepth &&
		left.paragraphOpen === right.paragraphOpen &&
		left.indentedCode === right.indentedCode &&
		sameFence(left.fence, right.fence) &&
		left.listStack.length === right.listStack.length &&
		left.listStack.every((value, index) => value === right.listStack[index])
	);
}

// Classifies one line from the running document state and advances that state
// in place. `analyzeMarkdownLines()` and the incremental cache share this step
// so the full and incremental paths can never diverge.
function advanceLine(line: string, state: RegionState): LineRegionInfo {
	if (state.frontmatter === 'probe') {
		if (FRONTMATTER_OPEN_RE.test(line)) {
			state.frontmatter = 'inside';
			return { base: 'frontmatter', spans: [] };
		}
		state.frontmatter = 'closed';
	} else if (state.frontmatter === 'inside') {
		if (FRONTMATTER_CLOSE_RE.test(line)) state.frontmatter = 'closed';
		return { base: 'frontmatter', spans: [] };
	}

	if (state.fence) {
		if (state.fence.quoteDepth > 0) {
			const stripped = stripBlockquoteDepth(line, state.fence.quoteDepth);
			if (stripped !== null) {
				const closer = parseFenceCloser(stripped);
				if (
					closer &&
					closer.char === state.fence.char &&
					closer.length >= state.fence.length
				) {
					state.fence = null;
				}
				return { base: 'codeBlock', spans: [] };
			}
			// The blockquote ended without closing the fence: the fence ends
			// with its container and this line is processed normally below.
			state.fence = null;
		} else {
			const closer = parseFenceCloser(line);
			if (
				closer &&
				closer.char === state.fence.char &&
				closer.length >= state.fence.length
			) {
				state.fence = null;
			}
			return { base: 'codeBlock', spans: [] };
		}
	}

	// A multi-line comment or display math block takes precedence over
	// fence openers and code blocks inside it.
	if (state.openState) {
		const scanned = scanInlineLine(line, state.openState);
		state.openState = scanned.openState;
		state.paragraphOpen = false;
		state.indentedCode = false;
		return { base: 'text', spans: scanned.spans };
	}

	const quote = splitBlockquote(line);
	if (quote.depth !== state.quoteDepth) {
		state.quoteDepth = quote.depth;
		// Separate containers do not share paragraph or list state.
		state.listStack = [];
		state.paragraphOpen = false;
		state.indentedCode = false;
	}

	const content = quote.content;
	if (!content.trim()) {
		state.paragraphOpen = false;
		return state.indentedCode
			? { base: 'codeBlock', spans: [] }
			: { base: 'text', spans: [] };
	}

	const opener = parseFenceOpener(content);
	if (opener) {
		state.fence = { ...opener, quoteDepth: quote.depth };
		state.paragraphOpen = false;
		state.indentedCode = false;
		return { base: 'codeBlock', spans: [] };
	}

	const measured = measureIndent(content);
	const rest = content.slice(measured.index);
	let baseIndent = 0;
	if (quote.depth === 0) {
		while (
			state.listStack.length > 0 &&
			(state.listStack[state.listStack.length - 1] ?? 0) > measured.columns
		) {
			state.listStack.pop();
		}
		baseIndent = state.listStack[state.listStack.length - 1] ?? 0;
	}
	const relativeIndent = measured.columns - baseIndent;

	// Indented code blocks (four columns relative to the current container)
	// cannot interrupt a paragraph, matching CommonMark.
	if (relativeIndent >= 4 && (state.indentedCode || !state.paragraphOpen)) {
		state.indentedCode = true;
		state.paragraphOpen = false;
		return { base: 'codeBlock', spans: [] };
	}
	state.indentedCode = false;

	let isListLine = false;
	if (quote.depth === 0 && relativeIndent < 4) {
		const listMatch = LIST_MARKER_RE.exec(rest);
		if (listMatch) {
			isListLine = true;
			state.listStack.push(
				listContentIndent(
					measured.columns,
					listMatch[1] ?? '',
					listMatch[2] ?? ''
				)
			);
		}
	}

	const scanned = scanInlineLine(line, null);
	state.openState = scanned.openState;
	state.paragraphOpen = isListLine || !ATX_HEADING_RE.test(rest);
	return { base: 'text', spans: scanned.spans };
}

// Classifies every line of a Markdown document once. Used by the editor
// decorations, Reading view post-processor and Marker Tree collection so all
// three views agree on what is body text, frontmatter, code, math or a
// comment.
export function analyzeMarkdownLines(lines: readonly string[]): DocumentRegions {
	if (lines.length === 0) return { lines: [] };
	const result: LineRegionInfo[] = [];
	let state = createInitialState('probe');
	for (let i = 0; i < lines.length; i++) {
		result.push(advanceLine(lines[i] ?? '', state));
	}
	if (state.frontmatter === 'inside') {
		// An unclosed frontmatter opener is plain text: re-run with frontmatter
		// detection disabled.
		result.length = 0;
		state = createInitialState('closed');
		for (let i = 0; i < lines.length; i++) {
			result.push(advanceLine(lines[i] ?? '', state));
		}
	}
	return { lines: result };
}

interface ScanResult {
	infos: LineRegionInfo[];
	blocks: RegionBlock[];
	unclosedFrontmatter: boolean;
}

function scanWithBlocks(
	lines: readonly string[],
	initial: FrontmatterStage
): ScanResult {
	const infos: LineRegionInfo[] = [];
	const blocks: RegionBlock[] = [];
	const state = createInitialState(initial);
	let blockStart = cloneRegionState(state);
	let blockLines: LineRegionInfo[] = [];
	for (const line of lines) {
		if (blockLines.length >= REGION_BLOCK_LINES) {
			blocks.push({ startState: blockStart, lines: blockLines });
			blockStart = cloneRegionState(state);
			blockLines = [];
		}
		const info = advanceLine(line, state);
		blockLines.push(info);
		infos.push(info);
	}
	if (blockLines.length > 0) {
		blocks.push({ startState: blockStart, lines: blockLines });
	}
	return {
		infos,
		blocks,
		unclosedFrontmatter: state.frontmatter === 'inside',
	};
}

function scanInfos(
	lines: readonly string[],
	initial: FrontmatterStage
): LineRegionInfo[] {
	const infos: LineRegionInfo[] = [];
	const state = createInitialState(initial);
	for (const line of lines) infos.push(advanceLine(line, state));
	return infos;
}

export interface RegionCacheUpdate {
	oldStartLine: number;
	oldEndLine: number;
	newStartLine: number;
	newEndLine: number;
	lineCount: number;
	getLine: (lineIndex: number) => string;
}

/**
 * Incremental Markdown region analysis for an editor buffer.
 *
 * Lines are cached in small blocks, each paired with the state entering that
 * block. An edit rescans from the start of the affected block using the new
 * document's lines and stops as soon as the running state matches the cached
 * state at the start of a later untouched block; that block and everything
 * after it are reused. Edits that change block-level state (fences, comments,
 * math, quotes, lists, frontmatter) propagate until state converges again.
 */
export class RegionAnalysisCache {
	private blocks: RegionBlock[] = [];
	private degraded = false;
	private current: DocumentRegions = { lines: [] };
	private scanCount = 0;

	constructor(lines: readonly string[]) {
		this.rebuild(lines);
	}

	/** Latest regions in document line order. Treat as read-only. */
	get regions(): DocumentRegions {
		return this.current;
	}

	/** Lines scanned during the most recent build or update. */
	get lastScannedLines(): number {
		return this.scanCount;
	}

	private rebuild(lines: readonly string[]): void {
		const scanned = scanWithBlocks(lines, 'probe');
		if (scanned.unclosedFrontmatter) {
			this.degraded = true;
			this.blocks = [];
			this.current.lines = scanInfos(lines, 'closed');
			this.scanCount = lines.length;
			return;
		}
		this.degraded = false;
		this.blocks = scanned.blocks;
		this.current.lines = scanned.infos;
		this.scanCount = lines.length;
	}

	private rebuildFreshFromChange(change: RegionCacheUpdate): void {
		const lines: string[] = new Array<string>(Math.max(0, change.lineCount));
		for (let index = 0; index < lines.length; index++) {
			lines[index] = change.getLine(index);
		}
		this.rebuild(lines);
	}

	update(change: RegionCacheUpdate): DocumentRegions {
		if (change.lineCount <= 0) {
			this.degraded = false;
			this.blocks = [];
			this.current.lines = [];
			this.scanCount = 0;
			return this.current;
		}
		if (this.degraded) {
			this.rebuildFreshFromChange(change);
			return this.current;
		}
		const {
			oldStartLine,
			oldEndLine,
			newStartLine,
			newEndLine,
			lineCount,
			getLine,
		} = change;
		const oldTotal = this.current.lines.length;
		if (
			!Number.isInteger(oldStartLine) ||
			!Number.isInteger(oldEndLine) ||
			!Number.isInteger(newStartLine) ||
			!Number.isInteger(newEndLine) ||
			oldStartLine < 0 ||
			oldEndLine < oldStartLine ||
			oldEndLine >= oldTotal ||
			newStartLine < 0 ||
			newEndLine < newStartLine ||
			newStartLine !== oldStartLine ||
			this.blocks.length === 0
		) {
			this.rebuildFreshFromChange(change);
			return this.current;
		}

		let blockStartLine = 0;
		let blockIndex = -1;
		for (let index = 0; index < this.blocks.length; index++) {
			const length = this.blocks[index]?.lines.length ?? 0;
			if (oldStartLine < blockStartLine + length) {
				blockIndex = index;
				break;
			}
			blockStartLine += length;
		}
		if (blockIndex === -1) {
			this.rebuildFreshFromChange(change);
			return this.current;
		}

		const delta = newEndLine - oldEndLine;
		const candidates: { mappedStart: number; block: RegionBlock }[] = [];
		let lineCursor = 0;
		for (const block of this.blocks) {
			if (lineCursor > oldEndLine) {
				candidates.push({
					mappedStart: lineCursor + delta,
					block,
				});
			}
			lineCursor += block.lines.length;
		}

		const prefixBlocks = this.blocks.slice(0, blockIndex);
		const newBlocks: RegionBlock[] = prefixBlocks.slice();
		const generated: LineRegionInfo[] = [];
		const state = cloneRegionState(
			this.blocks[blockIndex]!.startState
		);
		let blockStartState = cloneRegionState(state);
		let blockLines: LineRegionInfo[] = [];
		let position = blockStartLine;
		let reuseIndex = 0;
		let reusedOldStartLine = oldTotal;
		let converged = false;

		while (position < lineCount) {
			while (
				reuseIndex < candidates.length &&
				candidates[reuseIndex]!.mappedStart < position
			) {
				reuseIndex++;
			}
			const candidate = candidates[reuseIndex];
			if (candidate && candidate.mappedStart === position) {
				if (regionStatesEqual(state, candidate.block.startState)) {
					if (blockLines.length > 0) {
						newBlocks.push({
							startState: blockStartState,
							lines: blockLines,
						});
						blockLines = [];
					}
					for (let index = reuseIndex; index < candidates.length; index++) {
						newBlocks.push(candidates[index]!.block);
					}
					reusedOldStartLine = position - delta;
					converged = true;
					break;
				}
				reuseIndex++;
			}

			if (blockLines.length >= REGION_BLOCK_LINES) {
				newBlocks.push({ startState: blockStartState, lines: blockLines });
				blockStartState = cloneRegionState(state);
				blockLines = [];
			}
			const info = advanceLine(getLine(position), state);
			blockLines.push(info);
			generated.push(info);
			position++;
		}

		if (!converged && state.frontmatter === 'inside') {
			this.rebuildFreshFromChange(change);
			return this.current;
		}
		if (blockLines.length > 0) {
			newBlocks.push({ startState: blockStartState, lines: blockLines });
		}

		const totalNewLines = newBlocks.reduce(
			(sum, block) => sum + block.lines.length,
			0
		);
		if (
			reusedOldStartLine < blockStartLine ||
			reusedOldStartLine > oldTotal ||
			totalNewLines !== lineCount
		) {
			this.rebuildFreshFromChange(change);
			return this.current;
		}

		const coalesced: RegionBlock[] = [];
		for (const block of newBlocks) {
			const previous = coalesced[coalesced.length - 1];
			if (
				previous &&
				previous.lines.length + block.lines.length <= REGION_BLOCK_LINES
			) {
				coalesced[coalesced.length - 1] = {
					startState: previous.startState,
					lines: previous.lines.concat(block.lines),
				};
			} else {
				coalesced.push(block);
			}
		}
		this.blocks = coalesced;

		const removeCount = reusedOldStartLine - blockStartLine;
		if (generated.length > 8192) {
			const prefix = this.current.lines.slice(0, blockStartLine);
			const reused = this.current.lines.slice(reusedOldStartLine);
			this.current.lines = prefix.concat(generated, reused);
		} else {
			this.current.lines.splice(
				blockStartLine,
				removeCount,
				...generated
			);
		}
		this.scanCount = generated.length;
		return this.current;
	}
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
