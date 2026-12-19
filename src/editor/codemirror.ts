import { StateEffect, type Range, type Text } from '@codemirror/state';
import {
	Decoration,
	ViewPlugin,
	type DecorationSet,
	type EditorView,
	type ViewUpdate,
} from '@codemirror/view';
import { matcherHasPattern, scanMatcherMatches } from '../core/keyword';
import {
	isMatchHighlightable,
	lineRegionInfoAt,
	RegionAnalysisCache,
	type DocumentRegions,
	type LineRegionInfo,
} from '../core/regions';
import { NO_EXCLUSION } from '../core/exclusions';
import type {
	CompiledMatcher,
	ExclusionRuntime,
	HighlightRuntime,
	MarkerIndicator,
	MarkerVisual,
} from '../core/types';
import { resolveChangedLineRange } from './change-range';

// Used to force existing editor views to rebuild their decorations after a
// settings change.
export const refreshEffect = StateEffect.define<null>();

interface ParagraphSeed {
	line: number;
	visual: MarkerVisual;
}

interface IndicatorVisual {
	visual: MarkerVisual;
	indicator: Exclude<MarkerIndicator, 'none'>;
}

const ATX_HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const FENCE_LINE_RE = /^ {0,3}(?:`{3,}|~{3,})/;

// Paragraph scopes stay inside one base region: they never spill into or out
// of frontmatter and fenced code blocks. Headings are only boundaries in body
// text, and fence delimiter lines only inside code blocks.
function isParagraphBoundary(
	text: string,
	info: LineRegionInfo | undefined,
	base: LineRegionInfo['base']
): boolean {
	if (!text.trim()) return true;
	const lineBase = info?.base ?? 'text';
	if (lineBase !== base) return true;
	if (base === 'text') return ATX_HEADING_RE.test(text);
	if (base === 'codeBlock') return FENCE_LINE_RE.test(text);
	return false;
}

function paragraphLines(
	view: EditorView,
	startLine: number,
	regions: DocumentRegions
): number[] {
	const doc = view.state.doc;
	const start = doc.line(startLine);
	const startInfo = lineRegionInfoAt(regions, startLine - 1);
	const base = startInfo.base;
	if (isParagraphBoundary(start.text, startInfo, base)) return [startLine];

	let first = startLine;
	while (first > 1) {
		const previous = doc.line(first - 1);
		if (
			isParagraphBoundary(
				previous.text,
				lineRegionInfoAt(regions, first - 2),
				base
			)
		) {
			break;
		}
		first--;
	}
	let last = startLine;
	while (last < doc.lines) {
		const next = doc.line(last + 1);
		if (
			isParagraphBoundary(
				next.text,
				lineRegionInfoAt(regions, last),
				base
			)
		) {
			break;
		}
		last++;
	}

	const lines: number[] = [];
	for (let n = first; n <= last; n++) lines.push(n);
	return lines;
}

function readDocumentLines(doc: Text): string[] {
	const lines = new Array<string>(doc.lines);
	for (let n = 1; n <= doc.lines; n++) lines[n - 1] = doc.line(n).text;
	return lines;
}

function visibleLineNumbers(view: EditorView): number[] {
	const doc = view.state.doc;
	const numbers = new Set<number>();
	for (const visible of view.visibleRanges) {
		const from = doc.lineAt(Math.max(0, Math.min(visible.from, doc.length))).number;
		const to = doc.lineAt(Math.max(0, Math.min(visible.to, doc.length))).number;
		for (let n = from; n <= to; n++) numbers.add(n);
	}
	return Array.from(numbers).sort((a, b) => a - b);
}

function buildDecorations(
	view: EditorView,
	compiled: CompiledMatcher,
	regions: DocumentRegions,
	excluded = NO_EXCLUSION
): DecorationSet {
	if (excluded.skipHighlight) return Decoration.none;
	if (!matcherHasPattern(compiled)) return Decoration.none;
	const doc = view.state.doc;
	const decorations: Range<Decoration>[] = [];
	const paragraphBgLines = new Map<number, MarkerVisual>();
	const indicatorLines = new Map<number, IndicatorVisual>();
	const inlineLineScopes = new Map<number, MarkerVisual>();
	const paragraphSeeds: ParagraphSeed[] = [];

	for (const lineNumber of visibleLineNumbers(view)) {
		const line = doc.line(lineNumber);
		if (!line.text) continue;
		const lineInfo = lineRegionInfoAt(regions, lineNumber - 1);
		for (const resolved of scanMatcherMatches(compiled, line.text)) {
			const item = resolved.entry.item;
			const visual = resolved.entry.visual;
			// Frontmatter and comments are always skipped; code blocks and
			// inline code are skipped unless this marker opts into the region.
			if (!isMatchHighlightable(item, lineInfo, resolved.index)) continue;
			const from = line.from + resolved.index;
			const to = line.from + resolved.end;

			// The keyword itself always keeps its own highlight tag so markers
			// stay visible inside line/paragraph backgrounds.
			if (to > from) {
				decorations.push(
					Decoration.mark({
						class: visual.className,
						attributes: { style: visual.inlineStyle },
					}).range(from, to)
				);
			}

			if (visual.scope === 'line' && !inlineLineScopes.has(lineNumber)) {
				inlineLineScopes.set(lineNumber, visual);
			}
			if (visual.scope === 'paragraph') {
				paragraphSeeds.push({ line: lineNumber, visual });
			}
			// Indicators belong to the source line that actually contains the
			// match. Paragraph borders are extended below; the short line-start
			// bar is never copied onto every line of the paragraph.
			if (visual.indicator !== 'none' && !indicatorLines.has(lineNumber)) {
				indicatorLines.set(lineNumber, {
					visual,
					indicator: visual.indicator,
				});
			}
		}
	}

	// A paragraph scope extends to every contiguous non-blank source line
	// around the matched line within the same base region.
	for (const seed of paragraphSeeds) {
		for (const n of paragraphLines(view, seed.line, regions)) {
			if (!paragraphBgLines.has(n)) paragraphBgLines.set(n, seed.visual);
			if (seed.visual.indicator === 'line' && !indicatorLines.has(n)) {
				indicatorLines.set(n, { visual: seed.visual, indicator: 'line' });
			}
		}
	}

	for (const [lineNumber, visual] of inlineLineScopes) {
		const line = doc.line(lineNumber);
		const end = line.from + line.text.trimEnd().length;
		if (end <= line.from) continue;
		decorations.push(
			Decoration.mark({
				class: 'cc-scope-line',
				attributes: { style: visual.inlineStyle },
			}).range(line.from, end)
		);
	}

	const decoratedLines = new Set<number>([
		...paragraphBgLines.keys(),
		...indicatorLines.keys(),
	]);
	for (const lineNumber of Array.from(decoratedLines).sort((a, b) => a - b)) {
		const bgVisual = paragraphBgLines.get(lineNumber);
		const indicatorVisual = indicatorLines.get(lineNumber);
		const classes: string[] = [];
		if (bgVisual) classes.push('cc-paragraph-bg');
		if (indicatorVisual?.indicator === 'marker') {
			classes.push('cc-indicator-marker');
		} else if (indicatorVisual?.indicator === 'line') {
			classes.push('cc-indicator-line');
		}
		const styleVisual = indicatorVisual?.visual ?? bgVisual;
		if (classes.length === 0 || !styleVisual) continue;
		decorations.push(
			Decoration.line({
				class: classes.join(' '),
				attributes: { style: styleVisual.inlineStyle },
			}).range(doc.line(lineNumber).from)
		);
	}

	return Decoration.set(decorations, true);
}

export function buildEditorExtension(
	runtime: HighlightRuntime,
	exclusionRuntime?: ExclusionRuntime,
	getPath?: (view: EditorView) => string | null
) {
	return ViewPlugin.fromClass(
		class {
			compiled: CompiledMatcher;
			exclusionSignature: string;
			exclusionPath: string | null = null;
			excluded = NO_EXCLUSION;
			decorations: DecorationSet = Decoration.none;
			private regionsDoc: Text | null = null;
			private regionsCache: RegionAnalysisCache;

			constructor(view: EditorView) {
				this.compiled = runtime.compiled;
				this.exclusionSignature = exclusionRuntime?.signature ?? '';
				this.regionsDoc = view.state.doc;
				this.regionsCache = new RegionAnalysisCache(
					readDocumentLines(view.state.doc)
				);
				this.refreshExclusion(view);
				this.decorations = this.build(view);
			}

			private refreshExclusion(view: EditorView): boolean {
				const exclusion = exclusionRuntime;
				if (!exclusion) {
					this.excluded = NO_EXCLUSION;
					this.exclusionPath = null;
					return false;
				}
				const path = getPath ? getPath(view) : null;
				const changed =
					this.exclusionSignature !== exclusion.signature ||
					this.exclusionPath !== path;
				this.exclusionSignature = exclusion.signature;
				this.exclusionPath = path;
				const resolved =
					path === null
						? NO_EXCLUSION
						: exclusion.compiled.test(path);
				this.excluded = resolved;
				return changed;
			}

			private build(view: EditorView): DecorationSet {
				return buildDecorations(
					view,
					this.compiled,
					this.regionsCache.regions,
					this.excluded
				);
			}

			private resetRegions(doc: Text): void {
				this.regionsDoc = doc;
				this.regionsCache = new RegionAnalysisCache(
					readDocumentLines(doc)
				);
			}

			private updateRegions(update: ViewUpdate): void {
				const oldDoc = update.startState.doc;
				const newDoc = update.state.doc;
				if (this.regionsDoc !== oldDoc) {
					this.resetRegions(newDoc);
					return;
				}
				const range = resolveChangedLineRange(
					oldDoc,
					newDoc,
					update.changes
				);
				if (!range) {
					this.resetRegions(newDoc);
					return;
				}
				this.regionsCache.update({
					...range,
					lineCount: newDoc.lines,
					getLine: (lineIndex) => newDoc.line(lineIndex + 1).text,
				});
				this.regionsDoc = newDoc;
			}

			rebuild(view: EditorView) {
				this.compiled = runtime.compiled;
				if (this.regionsDoc !== view.state.doc) {
					this.resetRegions(view.state.doc);
				}
				this.refreshExclusion(view);
				this.decorations = this.build(view);
			}

			update(update: ViewUpdate) {
				const forced = update.transactions.some((tr) =>
					tr.effects.some((effect) => effect.is(refreshEffect))
				);
				if (update.docChanged) this.updateRegions(update);
				const exclusionChanged =
					(exclusionRuntime && this.exclusionSignature !== exclusionRuntime.signature) ||
					(exclusionRuntime && getPath && this.exclusionPath !== getPath(update.view));
				if (
					forced ||
					exclusionChanged ||
					this.compiled !== runtime.compiled ||
					update.docChanged ||
					update.viewportChanged
				) {
					this.rebuild(update.view);
				}
			}
		},
		{ decorations: (v) => v.decorations }
	);
}
