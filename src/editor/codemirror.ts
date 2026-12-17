import { StateEffect, type Range } from '@codemirror/state';
import {
	Decoration,
	ViewPlugin,
	type DecorationSet,
	type EditorView,
	type ViewUpdate,
} from '@codemirror/view';
import { resolveMatch } from '../core/keyword';
import {
	buildInlineStyle,
	normalizeIndicator,
	normalizeScope,
	tagClasses,
} from '../core/style';
import type {
	CompiledMatcher,
	HighlightRuntime,
	MarkerIndicator,
	MarkerItem,
} from '../core/types';

// Used to force existing editor views to rebuild their decorations after a
// settings change.
export const refreshEffect = StateEffect.define<null>();

interface ParagraphSeed {
	line: number;
	item: MarkerItem;
	indicator: MarkerIndicator;
}

interface IndicatorVisual {
	item: MarkerItem;
	indicator: Exclude<MarkerIndicator, 'none'>;
}

const ATX_HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const FENCE_RE = /^ {0,3}(?:`{3,}|~{3,})/;

function isBoundaryLine(text: string): boolean {
	return !text.trim() || ATX_HEADING_RE.test(text) || FENCE_RE.test(text);
}

function paragraphLines(view: EditorView, startLine: number): number[] {
	const doc = view.state.doc;
	const start = doc.line(startLine);
	if (isBoundaryLine(start.text)) return [startLine];

	let first = startLine;
	while (first > 1) {
		const previous = doc.line(first - 1);
		if (isBoundaryLine(previous.text)) break;
		first--;
	}
	let last = startLine;
	while (last < doc.lines) {
		const next = doc.line(last + 1);
		if (isBoundaryLine(next.text)) break;
		last++;
	}

	const lines: number[] = [];
	for (let n = first; n <= last; n++) lines.push(n);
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

function buildDecorations(view: EditorView, compiled: CompiledMatcher): DecorationSet {
	const source = compiled.regexp;
	if (!source) return Decoration.none;
	const flags = source.flags.includes('g') ? source.flags : `${source.flags}g`;
	const regexp = new RegExp(source.source, flags);
	const doc = view.state.doc;
	const decorations: Range<Decoration>[] = [];
	const paragraphBgLines = new Map<number, MarkerItem>();
	const indicatorLines = new Map<number, IndicatorVisual>();
	const inlineLineScopes = new Map<number, MarkerItem>();
	const paragraphSeeds: ParagraphSeed[] = [];

	for (const lineNumber of visibleLineNumbers(view)) {
		const line = doc.line(lineNumber);
		if (!line.text) continue;
		regexp.lastIndex = 0;
		let match: RegExpExecArray | null;
		while ((match = regexp.exec(line.text)) !== null) {
			if (match[0] === '') {
				regexp.lastIndex++;
				continue;
			}
			const resolved = resolveMatch(compiled, match);
			if (!resolved) continue;
			const item = resolved.entry.item;
			const scope = normalizeScope(item.scope);
			const indicator = normalizeIndicator(item.indicator);
			const from = line.from + resolved.index;
			const to = line.from + resolved.end;

			// The keyword itself always keeps its own highlight tag so markers
			// stay visible inside line/paragraph backgrounds.
			if (to > from) {
				decorations.push(
					Decoration.mark({
						class: tagClasses(item),
						attributes: { style: buildInlineStyle(item) },
					}).range(from, to)
				);
			}

			if (scope === 'line' && !inlineLineScopes.has(lineNumber)) {
				inlineLineScopes.set(lineNumber, item);
			}
			if (scope === 'paragraph') {
				paragraphSeeds.push({ line: lineNumber, item, indicator });
			}
			// Indicators belong to the source line that actually contains the
			// match. Paragraph borders are extended below; the short line-start
			// bar is never copied onto every line of the paragraph.
			if (indicator !== 'none' && !indicatorLines.has(lineNumber)) {
				indicatorLines.set(lineNumber, { item, indicator });
			}
		}
	}

	// A paragraph scope extends to every contiguous non-blank source line
	// around the matched line, skipping headings and fenced code boundaries.
	for (const seed of paragraphSeeds) {
		for (const n of paragraphLines(view, seed.line)) {
			if (!paragraphBgLines.has(n)) paragraphBgLines.set(n, seed.item);
			if (seed.indicator === 'line' && !indicatorLines.has(n)) {
				indicatorLines.set(n, { item: seed.item, indicator: 'line' });
			}
		}
	}

	for (const [lineNumber, item] of inlineLineScopes) {
		const line = doc.line(lineNumber);
		const end = line.from + line.text.trimEnd().length;
		if (end <= line.from) continue;
		decorations.push(
			Decoration.mark({
				class: 'cc-scope-line',
				attributes: { style: buildInlineStyle(item) },
			}).range(line.from, end)
		);
	}

	const decoratedLines = new Set<number>([
		...paragraphBgLines.keys(),
		...indicatorLines.keys(),
	]);
	for (const lineNumber of Array.from(decoratedLines).sort((a, b) => a - b)) {
		const bgItem = paragraphBgLines.get(lineNumber);
		const indicatorVisual = indicatorLines.get(lineNumber);
		const classes: string[] = [];
		if (bgItem) classes.push('cc-paragraph-bg');
		if (indicatorVisual?.indicator === 'marker') {
			classes.push('cc-indicator-marker');
		} else if (indicatorVisual?.indicator === 'line') {
			classes.push('cc-indicator-line');
		}
		const styleItem = indicatorVisual?.item ?? bgItem;
		if (classes.length === 0 || !styleItem) continue;
		decorations.push(
			Decoration.line({
				class: classes.join(' '),
				attributes: { style: buildInlineStyle(styleItem) },
			}).range(doc.line(lineNumber).from)
		);
	}

	return Decoration.set(decorations, true);
}

export function buildEditorExtension(runtime: HighlightRuntime) {
	return ViewPlugin.fromClass(
		class {
			compiled: CompiledMatcher;
			decorations: DecorationSet = Decoration.none;

			constructor(view: EditorView) {
				this.compiled = runtime.compiled;
				this.decorations = buildDecorations(view, this.compiled);
			}

			rebuild(view: EditorView) {
				this.compiled = runtime.compiled;
				this.decorations = buildDecorations(view, this.compiled);
			}

			update(update: ViewUpdate) {
				const forced = update.transactions.some((tr) =>
					tr.effects.some((effect) => effect.is(refreshEffect))
				);
				if (
					forced ||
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
