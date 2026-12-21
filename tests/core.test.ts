import { ChangeSet, Text, type ChangeSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
	collectMarkersFromText,
	stripInlineMarkdown,
	summarizeMarkerRest,
} from '../src/core/collect';
import {
	compareMarkerTypeEntries,
	groupMarkersByType,
	mergeTypeOrder,
	moveTypeKey,
	moveTypeKeyRelative,
	moveTypeKeyToEdge,
	reorderVisibleTypeKeys,
	replaceTreeTypeKey,
} from '../src/core/grouping';
import {
	applyCustomMarkerOrder,
	moveCustomMarker,
} from '../src/core/order';
import {
	buildMatcher,
	deriveMarkerName,
	ensureUniqueMarkerNames,
	keywordNeedsSymbolWarning,
	normalizeKeyword,
	resolveMatch,
	scanMatcherMatches,
	validateMarkerKeyword,
	validateMarkerKeywords,
	validateMarkerName,
} from '../src/core/keyword';
import {
	defaultItems,
	defaultPresetSignature,
	previewBuiltinPresetReset,
	presetsDifferFromDefaults,
	resetBuiltinPresets,
	shouldShowPresetUpdateNotice,
} from '../src/core/presets';
import {
	analyzeMarkdownLines,
	analyzeMarkdownRegions,
	classifyReadingRegion,
	isMatchHighlightable,
	markerAllowsRegion,
	matcherUsesRegion,
	regionAt,
	REGION_BLOCK_LINES,
	RegionAnalysisCache,
} from '../src/core/regions';
import { resolveChangedLineRange } from '../src/editor/change-range';
import {
	buildInlineStyle,
	clampBorderWidth,
	clampRadius,
	contrastText,
	normalizeIndicator,
	normalizeItem,
	normalizeMatchMode,
	normalizeMatchRegions,
	normalizeScope,
	normalizeStyle,
	tagClasses,
} from '../src/core/style';
import { filterMarkerTree } from '../src/core/tree-filter';
import type { MarkerItem } from '../src/core/types';

function matches(compiled: ReturnType<typeof buildMatcher>, text: string): string[] {
	const regexp = compiled.regexp;
	if (!regexp) return [];
	const re = new RegExp(regexp.source, regexp.flags);
	return Array.from(
		text.matchAll(re),
		(m) => resolveMatch(compiled, m)?.matched ?? m[0]
	);
}

function customItem(overrides: Partial<MarkerItem>): MarkerItem {
	const item: MarkerItem = {
		...normalizeItem({}),
		preset: false,
		...overrides,
	};
	if (overrides.name === undefined) {
		item.name = deriveMarkerName(item.keywords);
	}
	return {
		...item,
		keywords: [...item.keywords],
		ignoredKeywordWarnings: [...item.ignoredKeywordWarnings],
	};
}

describe('built-in preset matcher', () => {
	const matcher = buildMatcher({ items: defaultItems() });

	it('matches presets literally as configured (colon included)', () => {
		expect(matches(matcher, 'TODO: fix')).toEqual(['TODO:']);
		expect(matches(matcher, 'todo: fix')).toEqual(['todo:']);
		expect(matches(matcher, 'Todo: fix')).toEqual(['Todo:']);
		expect(matches(matcher, '这里TODO: 修复')).toEqual(['TODO:']);
		for (const keyword of [
			'TODO:',
			'TBD:',
			'TASK:',
			'FIXME:',
			'WIP:',
			'PROGRESS:',
			'DEBUG:',
			'HACK:',
			'XXX:',
			'BUG:',
			'Q&A:',
			'QUESTION:',
			'NOTE:',
			'INFO:',
			'TIP:',
			'REVIEW:',
			'DEPRECATED:',
			'TEST:',
			'WARN:',
			'WARNING:',
			'CAUTION:',
		]) {
			expect(matches(matcher, `${keyword} item`)).toEqual([keyword]);
		}
	});

	it('does not match bare words, substrings, or full-width colon unless configured', () => {
		expect(matches(matcher, 'todo x').length).toBe(0);
		expect(matches(matcher, 'TODO')).toEqual([]);
		expect(matches(matcher, 'MYTODO: x')).toEqual([]);
		expect(matches(matcher, 'TODO_LIST: x')).toEqual([]);
		expect(matches(matcher, 'mytodo: x')).toEqual([]);
		expect(matches(matcher, 'TODO：x')).toEqual([]);
	});

	it('has 11 named presets with unique keyword sets', () => {
		const items = defaultItems();
		expect(items).toHaveLength(11);
		expect(items.every((item) => item.preset && item.enabled)).toBe(true);
		expect(items.map((item) => item.name)).toEqual([
			'TASK',
			'WIP',
			'FIXME',
			'HACK',
			'BUG',
			'REVIEW',
			'TEST',
			'NOTE',
			'QUESTION',
			'WARN',
			'DEPRECATED',
		]);
		expect(
			Object.fromEntries(items.map((item) => [item.name, item.keywords]))
		).toEqual({
			TASK: ['TODO:', 'TBD:', 'TASK:'],
			WIP: ['WIP:', 'PROGRESS:', 'DEBUG:'],
			FIXME: ['FIXME:'],
			HACK: ['HACK:', 'XXX:'],
			BUG: ['BUG:'],
			REVIEW: ['REVIEW:'],
			TEST: ['TEST:'],
			NOTE: ['NOTE:', 'INFO:', 'TIP:'],
			QUESTION: ['Q&A:', 'QUESTION:'],
			WARN: ['WARN:', 'WARNING:', 'CAUTION:'],
			DEPRECATED: ['DEPRECATED:'],
		});
		expect(
			new Set(items.flatMap((item) => item.keywords.map((k) => k.toLowerCase())).values())
				.size
		).toBe(21);
		const byName = new Map(items.map((item) => [item.name, item]));
		expect(byName.get('WIP')).toMatchObject({
			color: '#9be7d8',
			borderColor: '#2a9d8f',
			borderWidth: 1,
			style: 'pill',
			radius: 999,
		});
		expect(byName.get('HACK')).toMatchObject({
			color: '#e8dccb',
			borderColor: '#9a7b52',
			borderWidth: 1,
			style: 'square',
		});
	});
});

describe('custom keyword matcher', () => {
	it('precomputes normalized visual fields once per marker', () => {
		const compiled = buildMatcher({
			items: [
				{
					keyword: 'TODO:',
					style: 'pill',
					radius: 12,
					scope: 'weird',
					indicator: 'line',
					color: '#e0f78f',
					borderColor: '#8ba31e',
					borderWidth: 1,
				},
				{
					name: 'Multi',
					keywords: ['WIP:', 'FIXME:'],
					style: 'rounded',
					radius: 4,
					color: '#fff3a3',
				},
			],
		});
		for (const entry of compiled.entries) {
			expect(entry.visual.scope).toBe(normalizeScope(entry.item.scope));
			expect(entry.visual.indicator).toBe(
				normalizeIndicator(entry.item.indicator)
			);
			expect(entry.visual.className).toBe(tagClasses(entry.item));
			expect(entry.visual.inlineStyle).toBe(buildInlineStyle(entry.item));
		}
		const legacy = compiled.entries.find((entry) => entry.core === 'TODO:');
		expect(legacy?.item.name).toBe('TODO');
		expect(legacy?.visual.scope).toBe('keyword');
		expect(legacy?.visual.indicator).toBe('line');
		expect(legacy?.visual.className).toBe('cc-tag cc-style-pill');
		expect(legacy?.visual.inlineStyle).toContain('--cc-bg:#e0f78f');
		expect(legacy?.visual.inlineStyle).toContain('--cc-radius:12px');

		const wip = compiled.entries.find((entry) => entry.core === 'WIP:');
		const fixme = compiled.entries.find((entry) => entry.core === 'FIXME:');
		expect(wip?.item).toBe(fixme?.item);
		expect(wip?.visual).toBe(fixme?.visual);
	});

	it('matches bare custom keyword without requiring a colon', () => {
		const matcher = buildMatcher({
			items: [customItem({ keywords: ['TODO'] })],
		});
		expect(matches(matcher, 'TODO fix')).toEqual(['TODO']);
		expect(matches(matcher, 'todo fix')).toEqual(['todo']);
		expect(matches(matcher, '这里TODO fix')).toEqual(['TODO']);
		expect(matches(matcher, 'TODO_LIST')).toEqual([]);
		expect(matches(matcher, 'MYTODO fix')).toEqual([]);
		expect(matches(matcher, 'TODO: fix')).toEqual(['TODO']);
	});

	it('prefers longer keywords when both TODO: and TODO are configured', () => {
		const matcher = buildMatcher({
			items: [
				...defaultItems(),
				customItem({ keywords: ['TODO'] }),
			],
		});
		expect(matches(matcher, 'TODO: fix')).toEqual(['TODO:']);
		expect(matches(matcher, 'TODO fix')).toEqual(['TODO']);
	});

	it('applies word-boundary guards only when the keyword edge is a word char', () => {
		const matcher = buildMatcher({
			items: [
				customItem({ keywords: ['NOTE!'] }),
				customItem({ keywords: ['@PERI'] }),
			],
		});
		expect(matches(matcher, 'xx NOTE!yy')).toEqual(['NOTE!']);
		expect(matches(matcher, 'NOTE!x')).toEqual(['NOTE!']);
		expect(matches(matcher, 'xxNOTE!')).toEqual([]);
		expect(matches(matcher, 'foo @PERI bar')).toEqual(['@PERI']);
		expect(matches(matcher, 'foo@PERIbar')).toEqual([]);
	});

	it('matches any keyword of a multi-keyword marker with shared config', () => {
		const task = customItem({
			name: 'Task',
			keywords: ['TODO:', 'TBD:', 'Task:'],
			scope: 'line',
			indicator: 'marker',
			matchMode: 'word',
		});
		const compiled = buildMatcher({ items: [task] });
		const matched = matches(compiled, 'TODO: one\nTBD: two\nTask: three\nTODO: four');
		expect(matched).toEqual(['TODO:', 'TBD:', 'Task:', 'TODO:']);
		const re = new RegExp(compiled.regexp?.source ?? '', 'gim');
		const found = Array.from('TBD: two'.matchAll(re), (m) => resolveMatch(compiled, m));
		expect(found[0]?.entry.item.name).toBe('Task');
		expect(found[0]?.entry.item.keywords).toEqual(['TODO:', 'TBD:', 'Task:']);
		expect(found[0]?.entry.item.scope).toBe('line');
		expect(found[0]?.entry.core).toBe('TBD:');
		expect(found[0]?.matched).toBe('TBD:');
	});
});

describe('enhanced matching modes and scopes', () => {
	it('matches substrings in contains mode', () => {
		const matcher = buildMatcher({
			items: [customItem({ keywords: ['TODO'], matchMode: 'contains' })],
		});
		expect(matches(matcher, 'MYTODO_LIST and todo')).toEqual(['TODO', 'todo']);
		expect(matches(matcher, 'no match here')).toEqual([]);
	});

	it('matches only at the start of a line (allowing indentation)', () => {
		const matcher = buildMatcher({
			items: [customItem({ keywords: ['TODO:'], matchMode: 'line-start' })],
		});
		expect(matches(matcher, 'TODO: first')).toEqual(['TODO:']);
		expect(matches(matcher, '  \tTODO: indented')).toEqual(['TODO:']);
		expect(matches(matcher, 'task TODO: middle')).toEqual([]);
		expect(matches(matcher, '- TODO: list item')).toEqual([]);
		expect(matches(matcher, 'MYTODO: prefix')).toEqual([]);

		const regexp = matcher.regexp;
		if (!regexp) throw new Error('expected a compiled matcher');
		const re = new RegExp(regexp.source, regexp.flags);
		const match = re.exec('  TODO: indented');
		if (!match) throw new Error('expected a line-start match');
		const resolved = resolveMatch(matcher, match);
		expect(resolved?.index).toBe(2);
		expect(resolved?.end).toBe(7);
		expect(resolved?.matched).toBe('TODO:');
	});

	it('keeps default word matching for legacy items without new fields', () => {
		const item = normalizeItem({ keyword: 'TODO:' });
		expect(item.name).toBe('TODO');
		expect(item.keywords).toEqual(['TODO:']);
		expect(item.scope).toBe('keyword');
		expect(item.matchMode).toBe('word');
		expect(item.indicator).toBe('none');
		const matcher = buildMatcher({ items: [item] });
		expect(matches(matcher, 'TODO: start')).toEqual(['TODO:']);
		expect(matches(matcher, 'MYTODO: x')).toEqual([]);
	});

	it('normalizes scope, match mode and indicator with safe fallbacks', () => {
		const parsed = normalizeItem({
			keyword: 'TODO:',
			scope: 'paragraph',
			matchMode: 'line-start',
			indicator: 'line',
		});
		expect(parsed.scope).toBe('paragraph');
		expect(parsed.matchMode).toBe('line-start');
		expect(parsed.indicator).toBe('line');
		expect(normalizeScope('weird')).toBe('keyword');
		expect(normalizeMatchMode(undefined)).toBe('word');
		expect(normalizeIndicator('weird')).toBe('none');
	});

	it('collects line-start markers using the keyword position, not indentation', () => {
		const matcher = buildMatcher({
			items: [
				customItem({
					keywords: ['TODO:'],
					matchMode: 'line-start',
					scope: 'paragraph',
					indicator: 'marker',
				}),
			],
		});
		const tree = collectMarkersFromText('  TODO: indented task\n', matcher);
		expect(tree.total).toBe(1);
		const item = tree.groups[0]?.items[0];
		expect(item).toMatchObject({
			line: 0,
			ch: 2,
			matched: 'TODO:',
			summary: 'indented task',
		});
		expect('rest' in item!).toBe(false);
		expect('fullLine' in item!).toBe(false);
	});
});

function documentLines(doc: Text): string[] {
	const lines: string[] = [];
	for (let number = 1; number <= doc.lines; number++) {
		lines.push(doc.line(number).text);
	}
	return lines;
}

function applyCacheEdit(
	cache: RegionAnalysisCache,
	lines: readonly string[],
	buildSpec: (doc: Text) => ChangeSpec
): string[] {
	const oldDoc = Text.of(lines);
	const changes = ChangeSet.of(buildSpec(oldDoc), oldDoc.length);
	const newDoc = changes.apply(oldDoc);
	const nextLines = documentLines(newDoc);
	const range = resolveChangedLineRange(oldDoc, newDoc, changes);
	expect(range).not.toBeNull();
	if (range) {
		cache.update({
			...range,
			lineCount: nextLines.length,
			getLine: (index) => nextLines[index] ?? '',
		});
	}
	return nextLines;
}

function replaceDocumentLine(
	doc: Text,
	lineIndex: number,
	text: string
): { from: number; to: number; insert: string } {
	const line = doc.line(lineIndex + 1);
	return { from: line.from, to: line.to, insert: text };
}

function expectIncrementalMatchesFull(
	cache: RegionAnalysisCache,
	lines: readonly string[]
): void {
	expect(cache.regions.lines).toEqual(analyzeMarkdownLines(lines).lines);
}

describe('unified Markdown regions', () => {
	it('classifies closed YAML frontmatter at the top of the note', () => {
		const doc = analyzeMarkdownRegions(
			['---', 'title: TODO: frontmatter', '---', 'TODO: body'].join('\n')
		);
		expect(doc.lines.map((line) => line.base)).toEqual([
			'frontmatter',
			'frontmatter',
			'frontmatter',
			'text',
		]);
		expect(regionAt(doc.lines[1], 0)).toBe('frontmatter');

		const closedWithDots = analyzeMarkdownLines(['---', 'a: 1', '...', 'text']);
		expect(closedWithDots.lines.map((line) => line.base)).toEqual([
			'frontmatter',
			'frontmatter',
			'frontmatter',
			'text',
		]);

		const unclosed = analyzeMarkdownRegions(
			['---', 'title: TODO: still text', 'TODO: body'].join('\n')
		);
		expect(unclosed.lines.map((line) => line.base)).toEqual([
			'text',
			'text',
			'text',
		]);
	});

	it('classifies fenced code blocks for backticks, tildes and fence lengths', () => {
		const doc = analyzeMarkdownRegions(
			[
				'```ts',
				'const x = "TODO:";',
				'```',
				'~~~',
				'TODO: tilde block',
				'~~~',
				'````md',
				'```',
				'TODO: four-backtick block',
				'~~~',
				'````',
				'TODO: body after fences',
			].join('\n')
		);
		expect(doc.lines.map((line) => line.base)).toEqual([
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'text',
		]);

		const unclosed = analyzeMarkdownLines(['```', 'TODO: code', '~~~']);
		expect(unclosed.lines.every((line) => line.base === 'codeBlock')).toBe(true);

		const mismatched = analyzeMarkdownLines(['````', '```', '~~~', '````']);
		expect(mismatched.lines.every((line) => line.base === 'codeBlock')).toBe(
			true
		);
	});

	it('treats backtick info strings with backticks as inline code, not a fence', () => {
		const line = '```code```';
		const doc = analyzeMarkdownLines([line, 'TODO: body']);
		expect(doc.lines[0]?.base).toBe('text');
		expect(regionAt(doc.lines[0], 0)).toBe('inlineCode');
		expect(regionAt(doc.lines[0], line.length)).toBe('text');
		// Not a fence opener, so the following line stays body text.
		expect(doc.lines[1]?.base).toBe('text');
	});

	it('classifies inline code spans with multi-backtick and escape handling', () => {
		const line = '`TODO:` and ``code `TODO:` here`` end';
		const info = analyzeMarkdownLines([line]).lines[0];
		expect(regionAt(info, 0)).toBe('inlineCode');
		const firstEnd = line.indexOf('`', 1);
		expect(regionAt(info, firstEnd)).toBe('inlineCode');
		const doubleStart = line.indexOf('``');
		expect(regionAt(info, doubleStart)).toBe('inlineCode');
		// Single backticks inside a double-backtick span are part of the code.
		expect(regionAt(info, line.indexOf('`TODO:` here') + 6)).toBe('inlineCode');
		expect(regionAt(info, line.indexOf(' and ') + 1)).toBe('text');
		expect(regionAt(info, line.length)).toBe('text');

		const escaped = analyzeMarkdownLines(['\\`TODO: escaped\\`']);
		expect(escaped.lines[0]?.spans).toEqual([]);
		const unmatched = analyzeMarkdownLines(['a `TODO: no closer']);
		expect(unmatched.lines[0]?.spans).toEqual([]);
	});

	it('classifies HTML and Obsidian comments across lines', () => {
		const doc = analyzeMarkdownLines([
			'before <!-- hidden `TODO:` --> after TODO: visible',
			'<!--',
			'TODO: hidden html',
			'-->',
			'%%',
			'TODO: hidden obsidian',
			'%%',
			'end %% inline %% tail',
		]);
		const first = doc.lines[0];
		if (!first) throw new Error('expected line info');
		const commentStart = 'before '.length;
		expect(regionAt(first, 0)).toBe('text');
		expect(regionAt(first, commentStart)).toBe('comment');
		// The backticks inside the comment do not create an inline code span.
		expect(regionAt(first, commentStart + '<!-- hidden '.length)).toBe(
			'comment'
		);
		const afterComment = first.spans[0]?.to ?? 0;
		expect(regionAt(first, afterComment + 1)).toBe('text');
		expect(regionAt(doc.lines[1], 0)).toBe('comment');
		expect(regionAt(doc.lines[2], 0)).toBe('comment');
		expect(regionAt(doc.lines[3], 0)).toBe('comment');
		expect(regionAt(doc.lines[4], 0)).toBe('comment');
		expect(regionAt(doc.lines[5], 0)).toBe('comment');
		expect(regionAt(doc.lines[6], 0)).toBe('comment');
		expect(regionAt(doc.lines[7], 0)).toBe('text');
		const tailCommentStart = 'end '.length;
		expect(regionAt(doc.lines[7], tailCommentStart)).toBe('comment');
		expect(
			regionAt(doc.lines[7], 'end %% inline %%'.length + 1)
		).toBe('text');

		// Blank lines inside a multi-line comment keep the comment state.
		const blankInsideComment = analyzeMarkdownLines([
			'<!--',
			'',
			'TODO: hidden after blank line',
			'-->',
			'TODO: visible',
		]);
		expect(regionAt(blankInsideComment.lines[2], 0)).toBe('comment');
		expect(regionAt(blankInsideComment.lines[4], 0)).toBe('text');

		// A fence opener inside a multi-line comment stays comment text.
		const fenceInsideComment = analyzeMarkdownLines([
			'<!--',
			'```',
			'TODO: hidden',
			'-->',
			'TODO: visible',
		]);
		expect(fenceInsideComment.lines.map((line) => line.base)).toEqual([
			'text',
			'text',
			'text',
			'text',
			'text',
		]);
		expect(regionAt(fenceInsideComment.lines[2], 0)).toBe('comment');
		expect(regionAt(fenceInsideComment.lines[4], 0)).toBe('text');
	});

	it('does not parse comments inside inline code or code blocks', () => {
		const inlineLine = '`%% not a comment`';
		const inlineDoc = analyzeMarkdownLines([inlineLine]);
		expect(inlineDoc.lines[0]?.spans).toEqual([
			{ from: 0, to: inlineLine.length, region: 'inlineCode' },
		]);
		const blockDoc = analyzeMarkdownLines([
			'```',
			'<!-- inside code -->',
			'```',
		]);
		expect(blockDoc.lines[1]).toEqual({ base: 'codeBlock', spans: [] });
	});

	it('normalizes matchRegions and enforces per-region policy', () => {
		const normalized = normalizeItem({
			keywords: ['TODO:'],
			matchRegions: ['inlineCode', 'bogus', 'codeBlock', 'inlineCode', 42],
		});
		expect(normalized.matchRegions).toEqual(['codeBlock', 'inlineCode']);
		expect(normalizeItem({ keywords: ['TODO:'] }).matchRegions).toEqual([]);
		expect(normalizeMatchRegions('codeBlock')).toEqual([]);
		expect(normalizeMatchRegions(null)).toEqual([]);

		const plain = customItem({ keywords: ['TODO:'] });
		const codeAware = customItem({
			keywords: ['TODO:'],
			matchRegions: ['codeBlock', 'inlineCode'],
		});
		const inlineInfo = {
			base: 'text' as const,
			spans: [{ from: 3, to: 12, region: 'inlineCode' as const }],
		};
		expect(markerAllowsRegion(plain, 'text')).toBe(true);
		expect(markerAllowsRegion(plain, 'comment')).toBe(false);
		expect(markerAllowsRegion(codeAware, 'comment')).toBe(false);
		expect(markerAllowsRegion(codeAware, 'frontmatter')).toBe(false);
		expect(markerAllowsRegion(codeAware, 'codeBlock')).toBe(true);
		expect(isMatchHighlightable(plain, inlineInfo, 0)).toBe(true);
		expect(isMatchHighlightable(plain, inlineInfo, 3)).toBe(false);
		expect(isMatchHighlightable(codeAware, inlineInfo, 3)).toBe(true);
		expect(isMatchHighlightable(plain, { base: 'codeBlock', spans: [] }, 0)).toBe(
			false
		);
		expect(
			isMatchHighlightable(codeAware, { base: 'codeBlock', spans: [] }, 0)
		).toBe(true);
		expect(
			isMatchHighlightable(codeAware, { base: 'frontmatter', spans: [] }, 0)
		).toBe(false);
		expect(regionAt(inlineInfo, 3)).toBe('inlineCode');
		expect(regionAt(inlineInfo, 12)).toBe('text');

		const plainMatcher = buildMatcher({ items: [plain] });
		const codeMatcher = buildMatcher({ items: [codeAware] });
		expect(matcherUsesRegion(plainMatcher, 'text')).toBe(true);
		expect(matcherUsesRegion(plainMatcher, 'codeBlock')).toBe(false);
		expect(matcherUsesRegion(codeMatcher, 'codeBlock')).toBe(true);
		expect(matcherUsesRegion(codeMatcher, 'frontmatter')).toBe(false);
		expect(matcherUsesRegion(codeMatcher, 'comment')).toBe(false);
	});

	it('classifies fenced code blocks inside blockquotes', () => {
		const doc = analyzeMarkdownLines([
			'> ```js',
			'> TODO: hidden in quoted fence',
			'> ```',
			'TODO: visible after quoted fence',
			'> > ~~~',
			'> > TODO: hidden in nested fence',
			'> > ~~~',
			'> ```',
			'> TODO: hidden in unclosed fence',
			'TODO: visible after quote ends',
		]);
		expect(doc.lines.map((line) => line.base)).toEqual([
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'text',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'codeBlock',
			'text',
		]);
	});

	it('classifies inline and display math and never allows markers inside', () => {
		const doc = analyzeMarkdownLines([
			'price $5 and $10 TODO: visible',
			'inline $a + TODO: hidden$ TODO: visible',
			'$$ TODO: hidden $$ TODO: visible',
			'$$',
			'TODO: hidden display',
			'$$',
			'TODO: visible after math',
		]);
		expect(doc.lines.map((line) => line.base)).toEqual([
			'text',
			'text',
			'text',
			'text',
			'text',
			'text',
			'text',
		]);
		const priceLine = doc.lines[0];
		if (!priceLine) throw new Error('expected line info');
		expect(regionAt(priceLine, 0)).toBe('text');
		expect(regionAt(priceLine, 'price $5 and '.length)).toBe('text');
		expect(priceLine.spans).toEqual([]);
		const inlineLine = doc.lines[1];
		if (!inlineLine) throw new Error('expected line info');
		expect(regionAt(inlineLine, 'inline '.length)).toBe('math');
		expect(
			regionAt(inlineLine, inlineLine.spans[0]?.to ?? 0)
		).toBe('text');
		const singleLineDisplay = doc.lines[2];
		if (!singleLineDisplay) throw new Error('expected line info');
		expect(regionAt(singleLineDisplay, 0)).toBe('math');
		expect(
			regionAt(singleLineDisplay, singleLineDisplay.spans[0]?.to ?? 0)
		).toBe('text');
		for (const index of [3, 4, 5]) {
			const info = doc.lines[index];
			if (!info) throw new Error('expected line info');
			expect(regionAt(info, 0)).toBe('math');
		}
		const afterMath = doc.lines[6];
		if (!afterMath) throw new Error('expected line info');
		expect(regionAt(afterMath, 0)).toBe('text');
	});

	it('classifies indented code blocks while respecting paragraphs and lists', () => {
		const doc = analyzeMarkdownLines([
			'paragraph TODO: visible',
			'    TODO: still paragraph continuation',
			'',
			'    TODO: hidden indented code',
			'',
			'TODO: visible after indented code',
			'',
			'- TODO: list item',
			'    - TODO: nested item',
			'        TODO: list continuation',
			'',
			'- item',
			'',
			'      TODO: hidden code in list',
			'TODO: after list',
		]);
		expect(doc.lines.map((line) => line.base)).toEqual([
			'text',
			'text',
			'text',
			'codeBlock',
			'codeBlock',
			'text',
			'text',
			'text',
			'text',
			'text',
			'text',
			'text',
			'text',
			'codeBlock',
			'text',
		]);
	});

	it('classifies Reading-view elements with the shared region vocabulary', () => {
		type FakeElement = {
			tagName: string;
			classList: { contains: (name: string) => boolean };
			parentElement: Element | null;
		};
		const makeEl = (
			tagName: string,
			classes: string[] = [],
			parent: FakeElement | null = null
		): Element =>
			({
				tagName,
				classList: { contains: (name: string) => classes.includes(name) },
				parentElement: parent as unknown as Element | null,
			}) as unknown as Element;
		expect(classifyReadingRegion(makeEl('SPAN', ['math']))).toBe('math');
		expect(
			classifyReadingRegion(makeEl('MJX-CONTAINER', [], makeEl('DIV')))
		).toBe('math');
		expect(classifyReadingRegion(makeEl('CODE', [], makeEl('PRE')))).toBe(
			'codeBlock'
		);
		expect(classifyReadingRegion(makeEl('CODE', [], makeEl('P')))).toBe(
			'inlineCode'
		);
		expect(
			classifyReadingRegion(
				makeEl('A', ['internal-link'], makeEl('P'))
			)
		).toBe('text');
		expect(
			classifyReadingRegion(
				makeEl('SPAN', [], makeEl('DIV', ['metadata-container']))
			)
		).toBe('frontmatter');
		const mathMatcher = buildMatcher({
			items: [
				customItem({
					keywords: ['TODO:'],
					matchRegions: ['codeBlock', 'inlineCode'],
				}),
			],
		});
		expect(matcherUsesRegion(mathMatcher, 'math')).toBe(false);
		expect(
			markerAllowsRegion(
				customItem({
					keywords: ['TODO:'],
					matchRegions: ['codeBlock', 'inlineCode'],
				}),
				'math'
			)
		).toBe(false);
	});

	it('incrementally updates harmless edits and reuses untouched blocks', () => {
		const lines: string[] = [];
		for (let index = 0; index < 300; index++) {
			if (index === 40) lines.push('TODO: task forty');
			else if (index === 120) lines.push('```ts');
			else if (index === 121) lines.push('const value = "TODO: hidden";');
			else if (index === 122) lines.push('```');
			else lines.push(`Body line ${index}`);
		}
		const cache = new RegionAnalysisCache(lines);
		expect(cache.lastScannedLines).toBe(300);
		expectIncrementalMatchesFull(cache, lines);
		const before = cache.regions.lines;
		const untouchedBefore = before[10];
		const untouchedAfter = before[290];

		let next = applyCacheEdit(cache, lines, (doc) => {
			const line = doc.line(201);
			return {
				from: line.from,
				to: line.to,
				insert: 'Body line 200 edited',
			};
		});
		expect(cache.lastScannedLines).toBeLessThanOrEqual(
			REGION_BLOCK_LINES + 2
		);
		expect(cache.regions.lines[10]).toBe(untouchedBefore);
		expect(cache.regions.lines[290]).toBe(untouchedAfter);
		expectIncrementalMatchesFull(cache, next);

		next = applyCacheEdit(cache, next, (doc) => {
			const line = doc.line(61);
			return {
				from: line.to,
				to: line.to,
				insert: '\nInserted continuation line',
			};
		});
		expect(cache.lastScannedLines).toBeLessThanOrEqual(
			REGION_BLOCK_LINES + 2
		);
		expectIncrementalMatchesFull(cache, next);

		next = applyCacheEdit(cache, next, (doc) => {
			const line = doc.line(62);
			return {
				from: line.to - 7,
				to: line.to,
				insert: '',
			};
		});
		expectIncrementalMatchesFull(cache, next);
	});

	it('propagates state changes until region state converges again', () => {
		let lines = Array.from({ length: 300 }, (_, index) => `Body ${index}`);
		const cache = new RegionAnalysisCache(lines);
		const replaceLine = (index: number, text: string): void => {
			lines = applyCacheEdit(cache, lines, (doc) =>
				replaceDocumentLine(doc, index, text)
			);
			expectIncrementalMatchesFull(cache, lines);
		};

		replaceLine(5, '```ts');
		expect(cache.lastScannedLines).toBe(lines.length);
		expect(regionAt(cache.regions.lines[20], 0)).toBe('codeBlock');
		expect(regionAt(cache.regions.lines[299], 0)).toBe('codeBlock');

		replaceLine(150, '```');
		expect(regionAt(cache.regions.lines[150], 0)).toBe('codeBlock');
		expect(regionAt(cache.regions.lines[151], 0)).toBe('text');

		lines = applyCacheEdit(cache, lines, (doc) => {
			const line = doc.line(221);
			return {
				from: line.from,
				to: line.to,
				insert: 'Body 220 edited after fence',
			};
		});
		expectIncrementalMatchesFull(cache, lines);
		expect(cache.lastScannedLines).toBeLessThanOrEqual(
			REGION_BLOCK_LINES + 2
		);
	});

	it('propagates comments, math, quotes and list edits', () => {
		let lines = Array.from({ length: 160 }, (_, index) => `Line ${index}`);
		const cache = new RegionAnalysisCache(lines);
		const replaceLine = (index: number, text: string): void => {
			lines = applyCacheEdit(cache, lines, (doc) =>
				replaceDocumentLine(doc, index, text)
			);
			expectIncrementalMatchesFull(cache, lines);
		};

		replaceLine(3, '<!--');
		expect(regionAt(cache.regions.lines[20], 0)).toBe('comment');
		replaceLine(40, '-->');
		expect(regionAt(cache.regions.lines[20], 0)).toBe('comment');
		expect(regionAt(cache.regions.lines[41], 0)).toBe('text');

		replaceLine(50, '%%');
		replaceLine(70, '%%');
		expect(regionAt(cache.regions.lines[60], 0)).toBe('comment');
		expect(regionAt(cache.regions.lines[71], 0)).toBe('text');

		replaceLine(42, '> quoted line');
		replaceLine(43, '- list item');
		replaceLine(44, '      indented code in list');
		replaceLine(75, '$$');
		replaceLine(100, '$$');
		expect(regionAt(cache.regions.lines[90], 0)).toBe('math');
		expect(regionAt(cache.regions.lines[101], 0)).toBe('text');
	});

	it('reuses closed frontmatter and falls back for unclosed frontmatter', () => {
		let lines = ['---', 'title: test', '---'];
		for (let index = 0; index < 180; index++) {
			lines.push(`Body line ${index}`);
		}
		const cache = new RegionAnalysisCache(lines);
		let edited = applyCacheEdit(cache, lines, (doc) => {
			const line = doc.line(120);
			return {
				from: line.from,
				to: line.to,
				insert: 'Body line edited',
			};
		});
		expect(cache.lastScannedLines).toBeLessThanOrEqual(
			REGION_BLOCK_LINES + 2
		);
		expectIncrementalMatchesFull(cache, edited);

		edited = applyCacheEdit(cache, edited, (doc) =>
			replaceDocumentLine(doc, 1, 'title: changed')
		);
		expectIncrementalMatchesFull(cache, edited);
		expect(regionAt(cache.regions.lines[1], 0)).toBe('frontmatter');

		// Removing the closing delimiter leaves an unclosed opener, which must
		// behave like plain text for every line.
		edited = applyCacheEdit(cache, edited, (doc) =>
			replaceDocumentLine(doc, 2, 'Body line 0')
		);
		expectIncrementalMatchesFull(cache, edited);
		expect(regionAt(cache.regions.lines[0], 0)).toBe('text');
		expect(regionAt(cache.regions.lines[1], 0)).toBe('text');

		edited = applyCacheEdit(cache, edited, (doc) => {
			const line = doc.line(100);
			return { from: line.from, to: line.to, insert: 'Still unclosed' };
		});
		expect(cache.lastScannedLines).toBe(edited.length);
		expectIncrementalMatchesFull(cache, edited);

		// Closing frontmatter again restores normal incremental mode.
		edited = applyCacheEdit(cache, edited, (doc) =>
			replaceDocumentLine(doc, 2, '---')
		);
		expectIncrementalMatchesFull(cache, edited);
		expect(regionAt(cache.regions.lines[1], 0)).toBe('frontmatter');
		edited = applyCacheEdit(cache, edited, (doc) => {
			const line = doc.line(150);
			return { from: line.from, to: line.to, insert: 'Body line tail' };
		});
		expect(cache.lastScannedLines).toBeLessThanOrEqual(
			REGION_BLOCK_LINES + 2
		);
		expectIncrementalMatchesFull(cache, edited);
	});

	it('handles empty, boundary, replacement and multi-change edits', () => {
		let lines = Array.from({ length: 130 }, (_, index) => `Line ${index}`);
		const cache = new RegionAnalysisCache(lines);
		expectIncrementalMatchesFull(cache, lines);

		let next = applyCacheEdit(cache, lines, (doc) =>
			replaceDocumentLine(doc, 0, '# First line')
		);
		expectIncrementalMatchesFull(cache, next);

		next = applyCacheEdit(cache, next, (doc) => {
			const line = doc.line(doc.lines);
			return {
				from: line.to,
				to: line.to,
				insert: '\nAppended line',
			};
		});
		expectIncrementalMatchesFull(cache, next);

		next = applyCacheEdit(cache, next, (doc) => {
			const from = doc.line(20).from;
			const to = doc.line(41).from;
			return { from, to, insert: '' };
		});
		expectIncrementalMatchesFull(cache, next);

		next = applyCacheEdit(cache, next, (doc) => [
			{
				from: doc.line(10).from,
				to: doc.line(10).to,
				insert: 'Changed line 10',
			},
			{
				from: doc.line(90).from,
				to: doc.line(90).from,
				insert: 'Inserted before line 90\n',
			},
		]);
		expectIncrementalMatchesFull(cache, next);

		const empty = new RegionAnalysisCache([]);
		expect(empty.regions.lines).toEqual([]);
		const blank = new RegionAnalysisCache(['']);
		expectIncrementalMatchesFull(blank, ['']);
		const blankEdited = applyCacheEdit(blank, [''], (doc) => ({
			from: 0,
			to: doc.length,
			insert: 'TODO: first\nsecond',
		}));
		expectIncrementalMatchesFull(blank, blankEdited);
	});
});

describe('marker schema normalization and migration', () => {
	it('normalizes keyword by trimming only', () => {
		expect(normalizeKeyword('  TODO:  ')).toBe('TODO:');
		expect(normalizeKeyword(undefined)).toBe('');
	});

	it('derives marker names from keywords without trailing colons', () => {
		expect(deriveMarkerName(['FIXME:'])).toBe('FIXME');
		expect(deriveMarkerName(['Q&A：'])).toBe('Q&A');
		expect(deriveMarkerName(['  '])).toBe('Marker');
		expect(deriveMarkerName([])).toBe('Marker');
	});

	it('migrates legacy single keyword items into name + keywords', () => {
		const migrated = normalizeItem({
			keyword: 'FIXME:',
			color: '#ffffff',
			borderColor: '#000000',
			borderWidth: 99,
			style: 'weird',
			enabled: false,
			preset: false,
			ignoreKeywordWarning: true,
		});
		expect(migrated.name).toBe('FIXME');
		expect(migrated.keywords).toEqual(['FIXME:']);
		expect(migrated.ignoredKeywordWarnings).toEqual(['fixme:']);
		expect(migrated.style).toBe('realistic');
		expect(migrated.borderWidth).toBe(8);
		expect(migrated.enabled).toBe(false);
		expect(migrated.preset).toBe(false);
		expect(normalizeItem(undefined).color).toBe('#b1ffff');
		expect(normalizeItem(undefined).name).toBe('Marker');
		expect(normalizeItem(undefined).keywords).toEqual([]);
		expect(normalizeItem(undefined).ignoredKeywordWarnings).toEqual([]);
		expect(normalizeStyle('pill')).toBe('pill');
		expect(clampBorderWidth(-1)).toBe(0);
		expect(clampBorderWidth('abc')).toBe(0);
		expect(clampRadius(5000, 8)).toBe(999);
		expect(clampRadius('abc', 8)).toBe(8);
	});

	it('normalizes multi-keyword items and dedupes case-insensitively', () => {
		const item = normalizeItem({
			name: '  Task  ',
			keywords: ['TODO:', 'tbd:', 'todo:', '  ', 'Task:'],
			ignoredKeywordWarnings: ['TBD:', 'tbd:', '  '],
		});
		expect(item.name).toBe('Task');
		expect(item.keywords).toEqual(['TODO:', 'tbd:', 'Task:']);
		expect(item.ignoredKeywordWarnings).toEqual(['tbd:']);
		expect(normalizeItem({ keywords: ['Q&A:'] }).name).toBe('Q&A');
	});

	it('makes migrated marker names unique with suffixes', () => {
		const items = [
			normalizeItem({ keyword: 'TODO:' }),
			normalizeItem({ keyword: 'TODO' }),
			normalizeItem({ name: 'todo', keywords: ['TODO!'] }),
		];
		expect(ensureUniqueMarkerNames(items)).toBe(true);
		expect(items.map((item) => item.name)).toEqual(['TODO', 'TODO (2)', 'todo (3)']);
		expect(ensureUniqueMarkerNames(items)).toBe(false);
	});

	it('warns only when keyword ends with a letter, number or underscore', () => {
		for (const [keyword, expected] of [
			['todo', true],
			['Todo', true],
			['待办', true],
			['foo_bar', true],
			['C++', false],
			['TODO:', false],
			['TODO：', false],
			['NOTE!', false],
			['TODO#', false],
			['', false],
			['  ', false],
		] as const) {
			expect(keywordNeedsSymbolWarning(keyword)).toBe(expected);
		}
	});

	it('computes contrast text and inline style', () => {
		expect(contrastText('#b1ffff')).toBe('#141414');
		expect(contrastText('#6b6b6b')).toBe('#f7f7f7');
		expect(contrastText('not-a-color')).toBe('#141414');
		const style = buildInlineStyle(
			normalizeItem({
				name: 'Test',
				keywords: ['TEST:'],
				color: '#e0f78f',
				borderColor: '#8ba31e',
				borderWidth: 1,
				style: 'pill',
				radius: 12,
			})
		);
		expect(style).toContain('--cc-bg:#e0f78f');
		expect(style).toContain('--cc-fg:#141414');
		expect(style).toContain('--cc-border-width:1px');
		expect(style).toContain('--cc-radius:12px');
	});
});

describe('preset reset', () => {
	it('resets presets to defaults while preserving custom markers', () => {
		const firstCustom = customItem({ keywords: ['FIRST:'], color: '#111111' });
		const secondCustom = customItem({
			keywords: ['SECOND:'],
			color: '#222222',
			enabled: false,
			ignoredKeywordWarnings: ['second'],
		});
		const editedPreset = normalizeItem({
			name: 'Todo',
			keywords: ['TODO:'],
			color: '#000000',
			borderColor: '#000000',
			borderWidth: 4,
			style: 'square',
			enabled: false,
			preset: true,
		});
		const deletedPresets = defaultItems().filter(
			(item) => !item.keywords.includes('WIP:')
		);
		const reset = resetBuiltinPresets([
			editedPreset,
			firstCustom,
			...deletedPresets,
			secondCustom,
		]);
		const presets = reset.filter((item) => item.preset === true);
		const customs = reset.filter((item) => item.preset !== true);

		expect(presets).toEqual(defaultItems());
		expect(customs).toEqual([firstCustom, secondCustom]);
		expect(customs[1]).toBe(secondCustom);
		expect(reset).toHaveLength(13);
	});

	it('keeps custom-owned keywords out of reset presets', () => {
		const customTbd = customItem({ name: 'TBD', keywords: ['TBD:'] });
		const reset = resetBuiltinPresets([customTbd]);
		expect(reset).toHaveLength(12);
		expect(reset.find((item) => item.name === 'TASK')?.keywords).toEqual([
			'TODO:',
			'TASK:',
		]);
		expect(reset.filter((item) => item.preset !== true)).toEqual([customTbd]);

		const customHack = customItem({
			name: 'MyHack',
			keywords: ['HACK:', 'XXX:'],
		});
		const skipped = resetBuiltinPresets([customHack]);
		expect(skipped).toHaveLength(11);
		expect(skipped.some((item) => item.name === 'HACK')).toBe(false);
		expect(skipped.filter((item) => item.preset === true)).toHaveLength(10);
	});

	it('previews no preset changes while listing kept custom markers', () => {
		const custom = customItem({ name: 'Mine', keywords: ['MINE:'] });
		const preview = previewBuiltinPresetReset([...defaultItems(), custom]);
		expect(preview).toEqual({
			modifiedPresets: [],
			removedPresets: [],
			restoredPresets: [],
			droppedKeywords: [],
			skippedPresets: [],
			keptCustomMarkers: ['Mine'],
		});
	});

	it('previews modified, renamed, removed and restored presets', () => {
		const items = defaultItems();
		const task = items.find((item) => item.name === 'TASK');
		if (!task) throw new Error('missing TASK preset');
		task.color = '#000000';
		const wip = items.find((item) => item.name === 'WIP');
		if (!wip) throw new Error('missing WIP preset');
		wip.name = 'Doing';
		const withoutHack = items.filter((item) => item.name !== 'HACK');
		const preview = previewBuiltinPresetReset(withoutHack);

		expect(preview.modifiedPresets).toEqual(['TASK']);
		expect(preview.removedPresets).toEqual(['Doing']);
		expect(preview.restoredPresets).toEqual(['WIP', 'HACK']);
		expect(preview.droppedKeywords).toEqual([]);
		expect(preview.skippedPresets).toEqual([]);
		expect(preview.keptCustomMarkers).toEqual([]);
	});

	it('previews keyword conflicts and fully skipped presets', () => {
		const customTbd = customItem({ name: 'Tbd', keywords: ['tbd:'] });
		const customHack = customItem({
			name: 'MyHack',
			keywords: ['HACK:', 'XXX:'],
		});
		const preview = previewBuiltinPresetReset([
			...defaultItems(),
			customTbd,
			customHack,
		]);

		expect(preview.droppedKeywords).toEqual([
			{ preset: 'TASK', keyword: 'TBD:' },
			{ preset: 'HACK', keyword: 'HACK:' },
			{ preset: 'HACK', keyword: 'XXX:' },
		]);
		expect(preview.skippedPresets).toEqual(['HACK']);
		expect(preview.modifiedPresets).toEqual(['TASK']);
		expect(preview.removedPresets).toEqual(['HACK']);
		expect(preview.restoredPresets).toEqual([]);
		expect(preview.keptCustomMarkers).toEqual(['Tbd', 'MyHack']);
	});

	it('matches preview categories to the actual reset result', () => {
		const items = defaultItems();
		const task = items.find((item) => item.name === 'TASK');
		if (!task) throw new Error('missing TASK preset');
		task.enabled = false;
		const wip = items.find((item) => item.name === 'WIP');
		if (!wip) throw new Error('missing WIP preset');
		wip.name = 'Doing';
		const customHack = customItem({
			name: 'MyHack',
			keywords: ['HACK:', 'XXX:'],
		});
		const custom = customItem({ name: 'Mine', keywords: ['MINE:'] });
		items.push(customHack, custom);

		const preview = previewBuiltinPresetReset(items);
		const next = resetBuiltinPresets(items);

		expect(next.find((item) => item.name === 'TASK')?.enabled).toBe(true);
		expect(next.find((item) => item.name === 'WIP')).toBeDefined();
		expect(next.some((item) => item.name === 'HACK')).toBe(false);
		expect(next.some((item) => item.name === 'Doing')).toBe(false);
		expect(next.filter((item) => item.preset !== true)).toEqual([
			customHack,
			custom,
		]);
		expect(preview.modifiedPresets).toEqual(['TASK']);
		expect(preview.removedPresets).toEqual(
			expect.arrayContaining(['Doing', 'HACK'])
		);
		expect(preview.restoredPresets).toEqual(['WIP']);
		expect(preview.skippedPresets).toEqual(['HACK']);
		expect(preview.droppedKeywords).toEqual([
			{ preset: 'HACK', keyword: 'HACK:' },
			{ preset: 'HACK', keyword: 'XXX:' },
		]);
	});

	it('detects when saved presets drift from the bundled defaults', () => {
		const custom = customItem({ name: 'Mine', keywords: ['MINE:'] });
		expect(presetsDifferFromDefaults(defaultItems())).toBe(false);
		expect(presetsDifferFromDefaults([...defaultItems(), custom])).toBe(false);

		const modified = defaultItems();
		const task = modified.find((item) => item.name === 'TASK');
		if (!task) throw new Error('missing TASK preset');
		task.color = '#000000';
		expect(presetsDifferFromDefaults(modified)).toBe(true);

		const renamed = defaultItems();
		const wip = renamed.find((item) => item.name === 'WIP');
		if (!wip) throw new Error('missing WIP preset');
		wip.name = 'Doing';
		expect(presetsDifferFromDefaults(renamed)).toBe(true);

		const missing = defaultItems().filter((item) => item.name !== 'HACK');
		expect(presetsDifferFromDefaults(missing)).toBe(true);
	});

	it('shows the preset update notice until the current defaults are acknowledged', () => {
		const signature = defaultPresetSignature();
		expect(signature).toBeTruthy();
		expect(defaultPresetSignature()).toBe(signature);

		const modified = defaultItems();
		const task = modified.find((item) => item.name === 'TASK');
		if (!task) throw new Error('missing TASK preset');
		task.enabled = false;

		expect(shouldShowPresetUpdateNotice(modified, '')).toBe(true);
		expect(shouldShowPresetUpdateNotice(modified, undefined)).toBe(true);
		expect(shouldShowPresetUpdateNotice(modified, signature)).toBe(false);
		expect(shouldShowPresetUpdateNotice(defaultItems(), '')).toBe(false);
		expect(
			shouldShowPresetUpdateNotice(defaultItems(), 'older-defaults')
		).toBe(false);

		const reset = resetBuiltinPresets(modified);
		expect(shouldShowPresetUpdateNotice(reset, '')).toBe(false);
	});
});

describe('Marker Tree collection and grouping', () => {
	it('returns an empty scan without reading lines when no pattern is active', () => {
		const text = '# Heading\nTODO: first\nFIXME: second';
		expect(collectMarkersFromText(text, null)).toEqual({
			groups: [],
			total: 0,
		});
		expect(collectMarkersFromText(text, buildMatcher({ items: [] }))).toEqual({
			groups: [],
			total: 0,
		});
		const disabled = buildMatcher({
			items: [customItem({ keywords: ['TODO:'], enabled: false })],
		});
		expect(collectMarkersFromText(text, disabled)).toEqual({
			groups: [],
			total: 0,
		});
	});

	it('strips inline markdown for summaries', () => {
		expect(stripInlineMarkdown('**bold** [link](url) `code`')).toBe('bold link code');
		expect(summarizeMarkerRest('  fix [[Note|the   bug]] #tag  ')).toBe(
			'fix the bug #tag'
		);
	});

	it('collects markers under headings, skipping frontmatter and fences', () => {
		const compiled = buildMatcher({ items: defaultItems() });
		const text = [
			'---',
			'title: TODO: frontmatter ignored',
			'---',
			'# Heading one',
			'TODO: first task',
			'plain todo should not match',
			'FIXME: second task',
			'```',
			'todo: inside fence ignored',
			'```',
			'## Heading two',
			'TODO: and FIXME: same line',
			'',
		].join('\n');
		const tree = collectMarkersFromText(text, compiled);
		expect(tree.total).toBe(4);
		expect(tree.groups.map((group) => group.text)).toEqual([
			'Heading one',
			'Heading two',
		]);
		expect(tree.groups[0]?.items.map((item) => item.matched)).toEqual([
			'TODO:',
			'FIXME:',
		]);
		expect(tree.groups[1]?.items.map((item) => item.summary)).toEqual(['and', 'same line']);
	});

	it('skips markers in quoted fences, indented code and math', () => {
		const text = [
			'TODO: visible',
			'> ```',
			'> TODO: hidden quoted fence',
			'> ```',
			'$$',
			'TODO: hidden math',
			'$$',
			'',
			'    TODO: hidden indented code',
			'',
			'TODO: visible again',
		].join('\n');
		const compiled = buildMatcher({
			items: [customItem({ keywords: ['TODO:'] })],
		});
		const scan = collectMarkersFromText(text, compiled);
		expect(scan.total).toBe(2);
		expect(scan.groups.flatMap((group) => group.items).map((item) => item.line)).toEqual([
			0, 10,
		]);
	});

	it('skips inline code and comments when collecting markers by default', () => {
		const compiled = buildMatcher({ items: defaultItems() });
		const text = [
			'# Heading',
			'TODO: visible',
			'Inline `TODO: hidden` text',
			'Before %% TODO: hidden %% after FIXME: visible',
			'<!-- TODO: hidden -->',
			'NOTE: visible',
		].join('\n');
		const tree = collectMarkersFromText(text, compiled);
		expect(tree.total).toBe(3);
		expect(tree.groups[0]?.items.map((item) => item.matched)).toEqual([
			'TODO:',
			'FIXME:',
			'NOTE:',
		]);
	});

	it('collects opted-in regions and ignores headings inside code blocks', () => {
		const compiled = buildMatcher({
			items: [
				customItem({
					name: 'Task',
					keywords: ['TODO:'],
					matchRegions: ['codeBlock', 'inlineCode'],
				}),
			],
		});
		const text = [
			'---',
			'title: TODO: frontmatter never',
			'---',
			'# Real',
			'```',
			'# Fake',
			'TODO: code match',
			'```',
			'Inline `TODO: inline match`',
			'<!-- TODO: comment never -->',
			'',
		].join('\n');
		const tree = collectMarkersFromText(text, compiled);
		expect(tree.total).toBe(2);
		const groups = Object.fromEntries(
			tree.groups.map((group) => [
				group.text,
				group.items.map((item) => item.matched),
			])
		);
		expect(groups['No heading']).toBeUndefined();
		expect(groups['Real']).toEqual(['TODO:', 'TODO:']);
		expect(groups['Fake']).toBeUndefined();
	});

	it('groups by marker name with exact saved order keys', () => {
		const compiled = buildMatcher({ items: defaultItems() });
		const tree = collectMarkersFromText(
			'TODO: a\nFIXME: b\nWIP: c\nTEST: d\n',
			compiled
		);
		const grouped = groupMarkersByType(tree, compiled, ['WIP', 'TEST']);
		expect(grouped.map((group) => group.key)).toEqual([
			'WIP',
			'TEST',
			'FIXME',
			'TASK',
		]);
		const legacyKey = groupMarkersByType(tree, compiled, ['WIP', 'TEST:']);
		expect(legacyKey.map((group) => group.key)).toEqual([
			'WIP',
			'FIXME',
			'TASK',
			'TEST',
		]);
		expect(compareMarkerTypeEntries({ key: 'BUG' }, { key: 'fixme' })).toBeLessThan(
			0
		);
	});

	it('merges all keywords of a marker into one type group', () => {
		const task = customItem({
			name: 'Task',
			keywords: ['TODO:', 'TBD:', 'Task:'],
		});
		const compiled = buildMatcher({ items: [task] });
		const tree = collectMarkersFromText(
			'TODO: one\nTBD: two\nTask: three\n',
			compiled
		);
		const grouped = groupMarkersByType(tree, compiled, []);
		expect(grouped).toHaveLength(1);
		expect(grouped[0]?.key).toBe('Task');
		expect(grouped[0]?.items.map((item) => item.matched)).toEqual([
			'TODO:',
			'TBD:',
			'Task:',
		]);
	});

	it('renames saved type order keys when a marker is renamed', () => {
		expect(
			replaceTreeTypeKey(['WIP', 'Task', 'TODO'], 'Task', 'Work')
		).toEqual(['WIP', 'Work', 'TODO']);
		expect(
			replaceTreeTypeKey(['WIP', 'Task'], 'Task', 'wip')
		).toEqual(['WIP']);
	});

	it('moves type keys before or after the drop target', () => {
		expect(moveTypeKey(['TODO', 'FIXME', 'WIP'], 'WIP', 'TODO', true)).toEqual([
			'WIP',
			'TODO',
			'FIXME',
		]);
		expect(moveTypeKey(['TODO', 'FIXME', 'WIP'], 'TODO', 'WIP', false)).toEqual([
			'FIXME',
			'WIP',
			'TODO',
		]);
		expect(moveTypeKey(['TODO', 'FIXME'], 'TODO', 'TODO', true)).toEqual([
			'TODO',
			'FIXME',
		]);
	});

	it('keeps hidden type keys while merging visible types into the order', () => {
		const merged = mergeTypeOrder(
			['WIP', 'TASK', '', 'WIP', 'NOTE'],
			['BUG', 'WIP', 'TEST']
		);
		expect(merged).toEqual(['WIP', 'TASK', 'NOTE', 'BUG', 'TEST']);
		expect(mergeTypeOrder(null, ['BUG', 'TEST'])).toEqual(['BUG', 'TEST']);
		expect(mergeTypeOrder(['WIP'], ['WIP'])).toEqual(['WIP']);
	});

	it('reorders visible types inside their existing full-order slots', () => {
		const full = ['TASK', 'WIP', 'FIXME', 'TEST', 'NOTE'];
		expect(
			reorderVisibleTypeKeys(full, ['WIP', 'TEST'], ['TEST', 'WIP'])
		).toEqual(['TASK', 'TEST', 'FIXME', 'WIP', 'NOTE']);
		expect(
			reorderVisibleTypeKeys(full, ['WIP', 'TEST'], ['WIP', 'TEST'])
		).toEqual(full);
		expect(
			reorderVisibleTypeKeys(['TASK'], ['TASK', 'BUG'], ['BUG', 'TASK'])
		).toEqual(['BUG', 'TASK']);
	});

	it('moves type keys by one step or to an edge with boundary no-ops', () => {
		const order = ['TODO', 'FIXME', 'WIP'];
		expect(moveTypeKeyRelative(order, 'FIXME', -1)).toEqual([
			'FIXME',
			'TODO',
			'WIP',
		]);
		expect(moveTypeKeyRelative(order, 'FIXME', 1)).toEqual([
			'TODO',
			'WIP',
			'FIXME',
		]);
		expect(moveTypeKeyRelative(order, 'TODO', -1)).toEqual(order);
		expect(moveTypeKeyRelative(order, 'WIP', 1)).toEqual(order);
		expect(moveTypeKeyRelative(order, 'MISSING', 1)).toEqual(order);
		expect(moveTypeKeyRelative(order, 'FIXME', 0)).toEqual(order);
		expect(moveTypeKeyRelative(order, 'FIXME', 0)).not.toBe(order);

		expect(moveTypeKeyToEdge(order, 'WIP', 'top')).toEqual([
			'WIP',
			'TODO',
			'FIXME',
		]);
		expect(moveTypeKeyToEdge(order, 'TODO', 'bottom')).toEqual([
			'FIXME',
			'WIP',
			'TODO',
		]);
		expect(moveTypeKeyToEdge(order, 'TODO', 'top')).toEqual(order);
		expect(moveTypeKeyToEdge(order, 'WIP', 'bottom')).toEqual(order);
		expect(moveTypeKeyToEdge(order, 'MISSING', 'top')).toEqual(order);
	});

	it('filters markers by marker type or keyword and keeps original order', () => {
		const compiled = buildMatcher({ items: defaultItems() });
		const tree = collectMarkersFromText(
			'# Work\nTODO: one\nFIXME: two\nWIP: three\n# Notes\nNOTE: four\nTODO: five\n',
			compiled
		);
		expect(tree.total).toBe(5);

		const byKeyword = filterMarkerTree(tree, '  TODO ');
		expect(byKeyword.total).toBe(2);
		expect(byKeyword.groups.map((group) => group.text)).toEqual([
			'Work',
			'Notes',
		]);
		expect(
			byKeyword.groups[0]?.items.map((item) => item.matched)
		).toEqual(['TODO:']);
		expect(
			byKeyword.groups[1]?.items.map((item) => item.matched)
		).toEqual(['TODO:']);

		// The marker type name (TASK) matches all of its keyword occurrences.
		const taskLines = filterMarkerTree(tree, 'task').groups.flatMap(
			(group) => group.items.map((item) => item.line)
		);
		expect(taskLines).toEqual([1, 6]);
		expect(
			filterMarkerTree(tree, 'fix').groups.map((group) => group.text)
		).toEqual(['Work']);

		// The original scan stays intact; empty queries return it unchanged.
		expect(tree.total).toBe(5);
		expect(filterMarkerTree(tree, '   ')).toBe(tree);
		expect(filterMarkerTree(tree, '')).toBe(tree);
		expect(filterMarkerTree(tree, 'missing')).toEqual({
			groups: [],
			total: 0,
		});
	});

	it('filters non-ASCII keywords and preserves saved type order', () => {
		const chinese = customItem({ name: '待办', keywords: ['待办:'] });
		const compiled = buildMatcher({ items: [...defaultItems(), chinese] });
		const tree = collectMarkersFromText('待办: 中文\nWIP: a\nTODO: b\n', compiled);
		const byKeyword = filterMarkerTree(tree, '待办');
		expect(byKeyword.total).toBe(1);
		expect(byKeyword.groups[0]?.items[0]?.matched).toBe('待办:');

		const byColon = filterMarkerTree(tree, ':');
		expect(
			groupMarkersByType(byColon, compiled, ['待办', 'WIP', 'TASK']).map(
				(group) => group.key
			)
		).toEqual(['待办', 'WIP', 'TASK']);
		const grouped = groupMarkersByType(
			filterMarkerTree(tree, 'wip'),
			compiled,
			['待办', 'WIP', 'TASK']
		);
		expect(grouped.map((group) => group.key)).toEqual(['WIP']);
		expect(grouped[0]?.items.map((item) => item.matched)).toEqual(['WIP:']);
	});
});

describe('marker keyword and name validation', () => {
	const task = customItem({
		name: 'Task',
		keywords: ['TODO:', 'TBD:'],
	});
	const ship = customItem({ name: 'Ship', keywords: ['SHIP:'] });
	const items = [task, ship];

	it('requires a non-empty, non-whitespace keyword', () => {
		expect(validateMarkerKeyword('', items)).toBe('empty');
		expect(validateMarkerKeyword('   ', items)).toBe('empty');
		expect(validateMarkerKeyword(undefined, items)).toBe('empty');
	});

	it('rejects duplicate keywords case-insensitively across all keywords', () => {
		expect(validateMarkerKeyword('todo:', items)).toBe('duplicate');
		expect(validateMarkerKeyword(' SHIP: ', items)).toBe('duplicate');
		expect(validateMarkerKeyword('TBD:', items, ship)).toBe('duplicate');
	});

	it('catches duplicates inside the same marker through siblingKeywords', () => {
		expect(
			validateMarkerKeyword('tbd:', [], undefined, ['TODO:', 'TBD:'])
		).toBe('duplicate');
		expect(
			validateMarkerKeyword('NEW:', [], undefined, ['TODO:', 'TBD:'])
		).toBeNull();
	});

	it('allows a new unique keyword and ignores the marker being edited', () => {
		expect(validateMarkerKeyword('SHIP2:', items)).toBeNull();
		expect(validateMarkerKeyword('ship:', items, ship)).toBeNull();
		const work = customItem({ name: 'Work', keywords: ['TODO:'] });
		expect(validateMarkerKeyword('ship:', items, work)).toBe('duplicate');
		expect(validateMarkerKeyword('fresh:', items, work)).toBeNull();
	});

	it('reports per-keyword problems with owners', () => {
		const problems = validateMarkerKeywords(
			['TODO:', 'tbd:', 'SHIP:'],
			items
		);
		expect(problems.map((problem) => [problem.index, problem.reason])).toEqual([
			[0, 'duplicate-other'],
			[1, 'duplicate-other'],
			[2, 'duplicate-other'],
		]);
		expect(problems[0]?.ownerName).toBe('Task');
		expect(problems[2]?.ownerName).toBe('Ship');
		expect(validateMarkerKeywords(['x:', 'X:'], []).map((p) => p.reason)).toEqual([
			'duplicate-own',
			'duplicate-own',
		]);
		const newItemProblems = validateMarkerKeywords(['', 'NEW:'], []);
		expect(newItemProblems).toEqual([
			{ index: 0, keyword: '', reason: 'empty' },
		]);
	});

	it('requires unique non-empty marker names case-insensitively', () => {
		expect(validateMarkerName('', items)).toBe('empty');
		expect(validateMarkerName('   ', items)).toBe('empty');
		expect(validateMarkerName('task', items)).toBe('duplicate');
		expect(validateMarkerName(' Task ', items, ship)).toBe('duplicate');
		expect(validateMarkerName('Relation', items, task)).toBeNull();
		expect(validateMarkerName('Task', items, task)).toBeNull();
	});
});

describe('custom marker ordering', () => {
	it('moves custom markers before or after another while preserving preset slots', () => {
		const a = customItem({ keywords: ['A:'] });
		const b = customItem({ keywords: ['B:'] });
		const c = customItem({ keywords: ['C:'] });
		const preset = { ...customItem({ keywords: ['TODO:'] }), preset: true };
		const items = [a, preset, b, c];
		expect(moveCustomMarker(items, c, a, true)).toBe(true);
		expect(items).toEqual([c, preset, a, b]);
		expect(moveCustomMarker(items, c, b, false)).toBe(true);
		expect(items).toEqual([a, preset, b, c]);
		expect(moveCustomMarker(items, a, a, true)).toBe(false);
		expect(moveCustomMarker(items, preset, a, true)).toBe(false);
		expect(moveCustomMarker(items, b, b, false)).toBe(false);
		expect(items).toEqual([a, preset, b, c]);
	});

	it('applies a complete custom order while preserving preset slots', () => {
		const a = customItem({ keywords: ['A:'] });
		const b = customItem({ keywords: ['B:'] });
		const c = customItem({ keywords: ['C:'] });
		const preset = { ...customItem({ keywords: ['TODO:'] }), preset: true };
		const items = [a, preset, b, c];
		expect(applyCustomMarkerOrder(items, [c, a, b])).toBe(true);
		expect(items).toEqual([c, preset, a, b]);
		expect(applyCustomMarkerOrder(items, [c, a, b])).toBe(false);
		expect(applyCustomMarkerOrder(items, [c, preset, b])).toBe(false);
		expect(applyCustomMarkerOrder(items, [c, b])).toBe(false);
	});
});

describe('inline suppression with !', () => {
	const task = customItem({ name: 'Task', keywords: ['Task:'], matchMode: 'word' });
	const todo = customItem({ name: 'TODO', keywords: ['TODO:'], matchMode: 'word' });
	const lineStart = customItem({ name: 'Line', keywords: ['Line:'], matchMode: 'line-start' });
	const caseSensitive = customItem({
		name: 'Case',
		keywords: ['CASE:'],
		matchMode: 'word',
		caseSensitive: true,
	});

	it('suppresses a keyword immediately preceded by ! in every view scan', () => {
		const compiled = buildMatcher({ items: [task, todo] });
		// The raw scanner itself drops the suppressed occurrence.
		expect(scanMatcherMatches(compiled, '!Task:')).toEqual([]);
		expect(scanMatcherMatches(compiled, 'Task:').length).toBe(1);
		expect(scanMatcherMatches(compiled, '!TODO: TODO:').length).toBe(1);
		expect(scanMatcherMatches(compiled, '!TODO: TODO:')[0]?.index).toBe(7);
		expect(scanMatcherMatches(compiled, 'Done!').length).toBe(0);
		expect(scanMatcherMatches(compiled, 'TODO: done!').length).toBe(1);
		// Marker Tree statistics share the same scan.
		expect(collectMarkersFromText('!Task:\nTask: x', compiled).total).toBe(1);
		expect(collectMarkersFromText('!Task: only', compiled).total).toBe(0);
	});

	it('requires ! directly adjacent to the keyword', () => {
		const compiled = buildMatcher({ items: [task] });
		expect(scanMatcherMatches(compiled, '! Task:').length).toBe(1);
		expect(scanMatcherMatches(compiled, '!-Task:').length).toBe(1);
		expect(scanMatcherMatches(compiled, '![Task:]').length).toBe(1);
		// A bang directly before the keyword is suppressed even when the text
		// sits inside image alt text: `![Task: x](url)` has `[` right before
		// the keyword, so it is NOT suppressed; only a literal `!Task:` is.
		expect(scanMatcherMatches(compiled, '![Task: x](url)').length).toBe(1);
	});

	it('works with line-start keywords and case-sensitive markers', () => {
		const compiled = buildMatcher({ items: [lineStart, caseSensitive] });
		expect(scanMatcherMatches(compiled, 'Line: x').length).toBe(1);
		expect(scanMatcherMatches(compiled, '!Line: x').length).toBe(0);
		expect(scanMatcherMatches(compiled, '!CASE:').length).toBe(0);
		expect(scanMatcherMatches(compiled, '!case:').length).toBe(0);
		expect(scanMatcherMatches(compiled, 'CASE:').length).toBe(1);
	});

	it('can be disabled globally and defaults to enabled', () => {
		expect(buildMatcher({ items: [task] }).suppressWithBang).toBe(true);
		const disabled = buildMatcher({ items: [task], suppressWithBang: false });
		expect(disabled.suppressWithBang).toBe(false);
		expect(scanMatcherMatches(disabled, '!Task:').length).toBe(1);
		expect(collectMarkersFromText('!Task:', disabled).total).toBe(1);
	});
});
