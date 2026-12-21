import { describe, expect, it } from 'vitest';
import {
	parseConfigExport,
	planConfigImport,
	serializeConfig,
} from '../src/core/config-transfer';
import {
	buildMatcher,
	matcherMatchesText,
	scanMatcherMatches,
} from '../src/core/keyword';
import {
	collectKeywordConflicts,
	testMatcher,
} from '../src/core/match-tester';
import { keywordsHaveLetterCase } from '../src/core/markers';
import {
	defaultItems,
	previewBuiltinPresetReset,
} from '../src/core/presets';
import { normalizeItem } from '../src/core/style';
import type { MarkerItem } from '../src/core/types';

function marker(
	overrides: Partial<MarkerItem> & { name?: string }
): MarkerItem {
	const item: MarkerItem = {
		...normalizeItem({}),
		preset: false,
		...overrides,
	};
	if (overrides.name === undefined) item.name = 'Marker';
	return item;
}

describe('case-sensitive keyword matching', () => {
	it('keeps case-insensitive matching as the default', () => {
		const item = normalizeItem({ name: 'Task', keywords: ['TODO:'] });
		expect(item.caseSensitive).toBe(false);
		const compiled = buildMatcher({ items: [item] });
		expect(
			scanMatcherMatches(compiled, 'todo: one and TODO: two').map(
				(hit) => hit.matched
			)
		).toEqual(['todo:', 'TODO:']);
		expect(defaultItems().every((preset) => preset.caseSensitive === false)).toBe(
			true
		);
	});

	it('only enables case sensitivity for keywords with cased letters', () => {
		expect(keywordsHaveLetterCase(['待办:', '紧急'])).toBe(false);
		expect(keywordsHaveLetterCase(['123', '[!]'])).toBe(false);
		expect(keywordsHaveLetterCase(['todo:'])).toBe(true);
		expect(keywordsHaveLetterCase(['待办:', 'TODO:'])).toBe(true);
		expect(keywordsHaveLetterCase(['Ärger:'])).toBe(true);
		expect(
			normalizeItem({ name: '待办', keywords: ['待办:'], caseSensitive: true })
				.caseSensitive
		).toBe(false);
		expect(
			normalizeItem({ name: 'Task', keywords: ['TODO:'], caseSensitive: true })
				.caseSensitive
		).toBe(true);
	});

	it('matches only the configured letter case when enabled', () => {
		const exact = marker({
			name: 'Exact',
			keywords: ['TODO:'],
			caseSensitive: true,
		});
		const compiled = buildMatcher({ items: [exact] });
		expect(compiled.regexp).toBeNull();
		expect(compiled.caseRegexp).not.toBeNull();
		expect(matcherMatchesText(compiled, 'todo:')).toBe(false);
		expect(matcherMatchesText(compiled, 'TODO:')).toBe(true);
		expect(
			scanMatcherMatches(compiled, 'todo: TODO: Todo:').map(
				(hit) => hit.matched
			)
		).toEqual(['TODO:']);
	});

	it('merges case-sensitive and insensitive streams by keyword priority', () => {
		const exactLong = marker({
			name: 'Exact long',
			keywords: ['TODO:'],
			caseSensitive: true,
		});
		const looseShort = marker({ name: 'Loose short', keywords: ['TODO'] });
		const compiled = buildMatcher({ items: [exactLong, looseShort] });
		const hits = scanMatcherMatches(compiled, 'TODO: one\ntodo two\nTODO three');
		expect(hits.map((hit) => hit.matched)).toEqual([
			'TODO:',
			'todo',
			'TODO',
		]);
		expect(hits.map((hit) => hit.entry.item.name)).toEqual([
			'Exact long',
			'Loose short',
			'Loose short',
		]);
	});

	it('reuses compiled regex streams and resets lastIndex after every scan', () => {
		const exact = marker({
			name: 'Exact',
			keywords: ['TODO:'],
			caseSensitive: true,
		});
		const loose = marker({ name: 'Loose', keywords: ['TODO'] });
		const compiled = buildMatcher({ items: [exact, loose] });
		const sample = 'TODO: one\ntodo: two\nTODO three';
		const snapshot = () =>
			scanMatcherMatches(compiled, sample).map(
				(hit) => `${hit.entry.item.name}:${hit.index}:${hit.matched}`
			);

		const first = snapshot();
		expect(compiled.regexp?.lastIndex).toBe(0);
		expect(compiled.caseRegexp?.lastIndex).toBe(0);
		expect(snapshot()).toEqual(first);
		expect(scanMatcherMatches(compiled, 'plain text without markers')).toEqual(
			[]
		);
		expect(compiled.regexp?.lastIndex).toBe(0);
		expect(compiled.caseRegexp?.lastIndex).toBe(0);
		compiled.regexp!.lastIndex = 4;
		compiled.caseRegexp!.lastIndex = 4;
		expect(snapshot()).toEqual(first);
		expect(compiled.regexp?.lastIndex).toBe(0);
		expect(compiled.caseRegexp?.lastIndex).toBe(0);

		// Non-global streams still work through the cloned fallback.
		const fallback = {
			...compiled,
			regexp: new RegExp(compiled.regexp!.source, 'im'),
		};
		expect(
			scanMatcherMatches(fallback, 'TODO: one').map((hit) => hit.matched)
		).toEqual(['TODO:']);
		expect(fallback.regexp.lastIndex).toBe(0);
	});
});

describe('match tester', () => {
	const task = marker({ name: 'Task', keywords: ['TODO:'] });
	const loose = marker({ name: 'Loose', keywords: ['TODO'] });

	it('reports hits with position, marker, keyword and priority', () => {
		const result = testMatcher(
			[task, loose],
			'TODO: first\nInline `TODO: code` text\nTODO second'
		);
		expect(
			result.hits.map((hit) => ({
				line: hit.line,
				column: hit.column,
				matched: hit.matched,
				keyword: hit.keyword,
				marker: hit.marker,
				priority: hit.priority,
			}))
		).toEqual([
			{
				line: 1,
				column: 1,
				matched: 'TODO:',
				keyword: 'TODO:',
				marker: 'Task',
				priority: 1,
			},
			{
				line: 3,
				column: 1,
				matched: 'TODO',
				keyword: 'TODO',
				marker: 'Loose',
				priority: 2,
			},
		]);
		expect(result.shadowed).toHaveLength(1);
		expect(result.shadowed[0]).toMatchObject({
			line: 1,
			column: 1,
			keyword: 'TODO',
			marker: 'Loose',
			priority: 2,
			winner: {
				keyword: 'TODO:',
				marker: 'Task',
				priority: 1,
			},
		});
	});

	it('respects per-marker case sensitivity and region opt-ins', () => {
		const exact = marker({
			name: 'Exact',
			keywords: ['FIXME:'],
			caseSensitive: true,
		});
		const codeAware = marker({
			name: 'Code',
			keywords: ['NOTE:'],
			matchRegions: ['inlineCode'],
		});
		const result = testMatcher(
			[exact, codeAware],
			'fixme: lower\nFIXME: upper\nInline `NOTE:` here'
		);
		expect(
			result.hits.map((hit) => `${hit.line}:${hit.matched}`)
		).toEqual(['2:FIXME:', '3:NOTE:']);
		expect(result.hits[0]?.item.caseSensitive).toBe(true);
	});

	it('resets precompiled shadow regexes between repeated lines', () => {
		const exact = marker({
			name: 'Exact',
			keywords: ['FIXME:'],
			caseSensitive: true,
		});
		const loose = marker({ name: 'Loose', keywords: ['FIXME'] });
		const result = testMatcher(
			[exact, loose],
			'FIXME: one\nFIXME: two\nfixme three'
		);
		expect(
			result.hits.map((hit) => `${hit.line}:${hit.matched}`)
		).toEqual(['1:FIXME:', '2:FIXME:', '3:fixme']);
		expect(
			result.shadowed.map((shadow) => `${shadow.line}:${shadow.keyword}`)
		).toEqual(['1:FIXME', '2:FIXME']);
	});

	it('reports duplicate keywords that the matcher ignores', () => {
		const first = marker({ name: 'First', keywords: ['TODO:'] });
		const second = marker({ name: 'Second', keywords: ['todo:'] });
		const disabled = marker({
			name: 'Disabled',
			keywords: ['TODO:'],
			enabled: false,
		});
		expect(collectKeywordConflicts([first, second, disabled])).toEqual([
			{ keyword: 'todo:', marker: 'Second', owner: 'First' },
		]);
		const result = testMatcher([first, second, disabled], 'TODO: x');
		expect(result.hits).toHaveLength(1);
		expect(result.hits[0]?.marker).toBe('First');
		expect(result.conflicts).toEqual([
			{ keyword: 'todo:', marker: 'Second', owner: 'First' },
		]);
	});

	it('handles empty, whitespace and regex-like input safely', () => {
		const weird = marker({ name: 'Weird', keywords: ['[('] });
		const snapshot = JSON.stringify([task, weird]);
		expect(testMatcher([task], '').hits).toEqual([]);
		expect(testMatcher([task], '   \n\t').hits).toEqual([]);
		const spaced = testMatcher([task], 'TODO:');
		expect(spaced.hits).toHaveLength(1);
		const literal = testMatcher([weird], 'before [( after');
		expect(literal.hits.map((hit) => hit.matched)).toEqual(['[(']);
		expect(JSON.stringify([task, weird])).toBe(snapshot);
	});

	it('flags preset changes to case sensitivity in the reset preview', () => {
		const presets = defaultItems();
		const taskPreset = presets.find((item) => item.name === 'TASK');
		if (!taskPreset) throw new Error('missing TASK preset');
		taskPreset.caseSensitive = true;
		expect(previewBuiltinPresetReset(presets).modifiedPresets).toEqual([
			'TASK',
		]);
	});
});

describe('config transfer with case sensitivity', () => {
	it('round-trips caseSensitive and flags changed markers on import', () => {
		const exact = marker({
			name: 'Exact',
			keywords: ['Exact:'],
			caseSensitive: true,
		});
		const parsed = parseConfigExport(
			serializeConfig([...defaultItems(), exact])
		);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.data.customMarkers[0]?.caseSensitive).toBe(true);
		expect(
			parsed.data.presets.every((preset) => preset.caseSensitive === false)
		).toBe(true);

		const current = [
			...defaultItems(),
			marker({ name: 'Exact', keywords: ['Exact:'], caseSensitive: false }),
		];
		const plan = planConfigImport(current, parsed.data);
		expect(plan.preview.overwritten).toEqual(['Exact']);
	});
});

describe('match tester inline suppression', () => {
	it('omits occurrences suppressed by a leading ! just like the views', () => {
		const task = marker({ name: 'Task', keywords: ['Task:'] });
		const result = testMatcher([task], '- !Task:\n- Task: real\n- ! Task:\n- !-Task:');
		expect(result.hits.map((hit) => hit.line)).toEqual([2, 3, 4]);
		expect(result.hits[0]?.matched).toBe('Task:');
		expect(result.hits[1]?.matched).toBe('Task:');
	});
});
