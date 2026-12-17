import { describe, expect, it } from 'vitest';
import {
	collectMarkersFromText,
	stripInlineMarkdown,
	summarizeMarkerRest,
} from '../src/core/collect';
import {
	compareMarkerTypeEntries,
	groupMarkersByType,
	moveTypeKey,
} from '../src/core/grouping';
import {
	applyCustomMarkerOrder,
	moveCustomMarker,
} from '../src/core/order';
import {
	buildMatcher,
	keywordNeedsSymbolWarning,
	normalizeKeyword,
	resolveMatch,
	validateMarkerKeyword,
} from '../src/core/keyword';
import {
	BUILTIN_PRESET_KEY_SET,
	defaultItems,
	mergeBuiltinPresets,
	resetBuiltinPresets,
} from '../src/core/presets';
import {
	buildInlineStyle,
	clampBorderWidth,
	clampRadius,
	contrastText,
	normalizeIndicator,
	normalizeItem,
	normalizeMatchMode,
	normalizeScope,
	normalizeStyle,
} from '../src/core/style';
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
	return {
		...normalizeItem({}),
		preset: false,
		...overrides,
	};
}

describe('built-in preset matcher', () => {
	const matcher = buildMatcher({ items: defaultItems() });

	it('matches presets literally as configured (colon included)', () => {
		expect(matches(matcher, 'TODO: fix')).toEqual(['TODO:']);
		expect(matches(matcher, 'todo: fix')).toEqual(['todo:']);
		expect(matches(matcher, 'Todo: fix')).toEqual(['Todo:']);
		expect(matches(matcher, '这里TODO: 修复')).toEqual(['TODO:']);
		expect(matches(matcher, 'Q&A: question')).toEqual(['Q&A:']);
		for (const keyword of [
			'FIXME:',
			'WIP:',
			'BUG:',
			'NOTE:',
			'REVIEW:',
			'DEPRECATED:',
			'PROGRESS:',
			'WARN:',
			'TEST:',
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

	it('has 11 presets with preset flag and unique case-insensitive keywords', () => {
		const items = defaultItems();
		expect(items).toHaveLength(11);
		expect(items.every((item) => item.preset && item.enabled)).toBe(true);
		expect(new Set(items.map((item) => item.keyword.toLowerCase())).size).toBe(11);
		expect(BUILTIN_PRESET_KEY_SET.has('todo:')).toBe(true);
	});
});

describe('custom keyword matcher', () => {
	it('matches bare custom keyword without requiring a colon', () => {
		const matcher = buildMatcher({
			items: [customItem({ keyword: 'TODO' })],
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
			items: [...defaultItems(), customItem({ keyword: 'TODO' })],
		});
		expect(matches(matcher, 'TODO: fix')).toEqual(['TODO:']);
		expect(matches(matcher, 'TODO fix')).toEqual(['TODO']);
	});

	it('applies word-boundary guards only when the keyword edge is a word char', () => {
		const matcher = buildMatcher({
			items: [
				customItem({ keyword: 'NOTE!' }),
				customItem({ keyword: '@PERI' }),
			],
		});
		expect(matches(matcher, 'xx NOTE!yy')).toEqual(['NOTE!']);
		expect(matches(matcher, 'NOTE!x')).toEqual(['NOTE!']);
		expect(matches(matcher, 'xxNOTE!')).toEqual([]);
		expect(matches(matcher, 'foo @PERI bar')).toEqual(['@PERI']);
		expect(matches(matcher, 'foo@PERIbar')).toEqual([]);
	});
});

describe('enhanced matching modes and scopes', () => {
	it('matches substrings in contains mode', () => {
		const matcher = buildMatcher({
			items: [customItem({ keyword: 'TODO', matchMode: 'contains' })],
		});
		expect(matches(matcher, 'MYTODO_LIST and todo')).toEqual(['TODO', 'todo']);
		expect(matches(matcher, 'no match here')).toEqual([]);
	});

	it('matches only at the start of a line (allowing indentation)', () => {
		const matcher = buildMatcher({
			items: [customItem({ keyword: 'TODO:', matchMode: 'line-start' })],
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
					keyword: 'TODO:',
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
			rest: 'indented task',
		});
	});
});

describe('keyword validation and styles', () => {
	it('normalizes keyword by trimming only', () => {
		expect(normalizeKeyword('  TODO:  ')).toBe('TODO:');
		expect(normalizeKeyword(undefined)).toBe('');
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

	it('normalizes items with defaults and preserves flags', () => {
		const parsed = normalizeItem({
			keyword: 'todo',
			color: '#ffffff',
			borderColor: '#000000',
			borderWidth: 99,
			style: 'weird',
			enabled: false,
			preset: false,
			ignoreKeywordWarning: true,
		});
		expect(parsed.style).toBe('realistic');
		expect(parsed.borderWidth).toBe(8);
		expect(parsed.enabled).toBe(false);
		expect(parsed.preset).toBe(false);
		expect(parsed.ignoreKeywordWarning).toBe(true);
		expect(normalizeItem({ keyword: 'todo' }).ignoreKeywordWarning).toBe(false);
		expect(normalizeItem(undefined).color).toBe('#b1ffff');
		expect(normalizeStyle('pill')).toBe('pill');
		expect(clampBorderWidth(-1)).toBe(0);
		expect(clampBorderWidth('abc')).toBe(0);
		expect(clampRadius(5000, 8)).toBe(999);
		expect(clampRadius('abc', 8)).toBe(8);
	});

	it('computes contrast text and inline style', () => {
		expect(contrastText('#b1ffff')).toBe('#141414');
		expect(contrastText('#6b6b6b')).toBe('#f7f7f7');
		expect(contrastText('not-a-color')).toBe('#141414');
		const style = buildInlineStyle(
			normalizeItem({
				keyword: 'TEST:',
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

describe('preset migration', () => {
	it('seeds missing presets without touching custom items or deletions', () => {
		const existing: MarkerItem[] = [
			customItem({ keyword: 'CUSTOM:', color: '#ffffff' }),
			normalizeItem({ keyword: 'BUG:', color: '#ffb3b3', borderColor: '#c53030', borderWidth: 1.5, style: 'square', enabled: false, preset: true }),
		];
		const { items, changed } = mergeBuiltinPresets(existing);
		expect(changed).toBe(true);
		expect(items.find((item) => item.keyword === 'CUSTOM:')).toBe(existing[0]);
		expect(items.find((item) => item.keyword === 'BUG:')?.enabled).toBe(false);
		expect(items).toHaveLength(12);
	});

	it('upgrades untouched legacy FIXME/WIP styling but keeps user edits', () => {
		const legacyFixme = normalizeItem({
			keyword: 'FIXME:',
			color: '#fdbfff',
			borderColor: '#b070b4',
			borderWidth: 0,
			style: 'realistic',
			enabled: false,
			preset: true,
		});
		const legacyWip = normalizeItem({
			keyword: 'WIP:',
			color: '#f24b4b',
			borderColor: '#9e2d2d',
			borderWidth: 0,
			style: 'realistic',
			enabled: true,
			preset: true,
		});
		const customWip = normalizeItem({
			keyword: 'WIP:',
			color: '#123456',
			borderColor: '#abcdef',
			borderWidth: 0,
			style: 'realistic',
			enabled: true,
			preset: true,
		});
		const { items } = mergeBuiltinPresets([legacyFixme, legacyWip]);
		const fixme = items.find((item) => item.keyword === 'FIXME:');
		expect(fixme?.borderWidth).toBe(1);
		expect(fixme?.enabled).toBe(false);
		expect(items.find((item) => item.keyword === 'WIP:')?.style).toBe('pill');
		const edited = mergeBuiltinPresets([customWip]).items.find(
			(item) => item.keyword === 'WIP:'
		);
		expect(edited?.color).toBe('#123456');
	});

	it('does not duplicate case variants', () => {
		const { items, changed } = mergeBuiltinPresets(
			defaultItems().map((item) => ({ ...item, keyword: item.keyword.toLowerCase() }))
		);
		expect(changed).toBe(false);
		expect(items).toHaveLength(11);
	});

	it('resets presets to defaults while preserving custom markers', () => {
		const firstCustom = customItem({ keyword: 'FIRST:', color: '#111111' });
		const secondCustom = customItem({
			keyword: 'SECOND:',
			color: '#222222',
			enabled: false,
			ignoreKeywordWarning: true,
		});
		const editedPreset = normalizeItem({
			keyword: 'TODO:',
			color: '#000000',
			borderColor: '#000000',
			borderWidth: 4,
			style: 'square',
			enabled: false,
			preset: true,
		});
		const deletedPresets = defaultItems().filter((item) => item.keyword !== 'WIP:');
		const reset = resetBuiltinPresets([editedPreset, firstCustom, ...deletedPresets, secondCustom]);
		const presets = reset.filter((item) => item.preset === true);
		const customs = reset.filter((item) => item.preset !== true);

		expect(presets).toEqual(defaultItems());
		expect(customs).toEqual([firstCustom, secondCustom]);
		expect(customs[1]).toBe(secondCustom);
		expect(reset).toHaveLength(13);
	});
});

describe('Marker Tree collection and grouping', () => {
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
		expect(tree.groups[0]?.items.map((item) => item.matched)).toEqual(['TODO:', 'FIXME:']);
		expect(tree.groups[1]?.items.map((item) => item.rest)).toEqual(['and', 'same line']);
		expect(tree.groups[1]?.items[0]?.summary).toBe('and');
	});

	it('groups by type with saved order and legacy colon-less keys', () => {
		const compiled = buildMatcher({ items: defaultItems() });
		const tree = collectMarkersFromText(
			'TODO: a\nFIXME: b\nWIP: c\nTEST: d\n',
			compiled
		);
		const grouped = groupMarkersByType(tree, compiled, ['WIP', 'TEST:']);
		expect(grouped.map((group) => group.key)).toEqual([
			'WIP:',
			'TEST:',
			'FIXME:',
			'TODO:',
		]);
		expect(compareMarkerTypeEntries({ key: 'BUG:' }, { key: 'fixme:' })).toBeLessThan(0);
	});

	it('moves type keys before or after the drop target', () => {
		expect(moveTypeKey(['TODO:', 'FIXME:', 'WIP:'], 'WIP:', 'TODO:', true)).toEqual([
			'WIP:',
			'TODO:',
			'FIXME:',
		]);
		expect(moveTypeKey(['TODO:', 'FIXME:', 'WIP:'], 'TODO:', 'WIP:', false)).toEqual([
			'FIXME:',
			'WIP:',
			'TODO:',
		]);
		expect(moveTypeKey(['TODO:', 'FIXME:'], 'TODO:', 'TODO:', true)).toEqual([
			'TODO:',
			'FIXME:',
		]);
	});
});


describe('marker keyword validation', () => {
	const items = [
		customItem({ keyword: 'TODO:' }),
		customItem({ keyword: 'SHIP:' }),
	];

	it('requires a non-empty, non-whitespace keyword', () => {
		expect(validateMarkerKeyword('', items)).toBe('empty');
		expect(validateMarkerKeyword('   ', items)).toBe('empty');
		expect(validateMarkerKeyword(undefined, items)).toBe('empty');
	});

	it('rejects duplicate keywords case-insensitively', () => {
		expect(validateMarkerKeyword('todo:', items)).toBe('duplicate');
		expect(validateMarkerKeyword(' SHIP: ', items)).toBe('duplicate');
	});

	it('allows a new unique keyword and ignores the marker being edited', () => {
		expect(validateMarkerKeyword('SHIP2:', items)).toBeNull();
		expect(validateMarkerKeyword('ship:', items, items[1])).toBeNull();
		expect(validateMarkerKeyword('todo:', items, items[1])).toBe('duplicate');
	});
});

describe('custom marker ordering', () => {
	it('moves custom markers before or after another while preserving preset slots', () => {
		const a = customItem({ keyword: 'A:' });
		const b = customItem({ keyword: 'B:' });
		const c = customItem({ keyword: 'C:' });
		const preset = { ...customItem({ keyword: 'TODO:' }), preset: true };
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
		const a = customItem({ keyword: 'A:' });
		const b = customItem({ keyword: 'B:' });
		const c = customItem({ keyword: 'C:' });
		const preset = { ...customItem({ keyword: 'TODO:' }), preset: true };
		const items = [a, preset, b, c];
		expect(applyCustomMarkerOrder(items, [c, a, b])).toBe(true);
		expect(items).toEqual([c, preset, a, b]);
		expect(applyCustomMarkerOrder(items, [c, a, b])).toBe(false);
		expect(applyCustomMarkerOrder(items, [c, preset, b])).toBe(false);
		expect(applyCustomMarkerOrder(items, [c, b])).toBe(false);
	});
});
