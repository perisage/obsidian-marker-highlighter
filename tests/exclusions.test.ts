import { describe, expect, it } from 'vitest';
import {
	compileExclusions,
	exclusionsSignature,
	normalizeExclusions,
	normalizeFolderPattern,
	validateExclusionPattern,
	type ExclusionRule,
} from '../src/core/exclusions';
import { collectMarkersFromText } from '../src/core/collect';
import { buildMatcher } from '../src/core/keyword';
import { buildNoteTreeModel } from '../src/core/tree-model';
import type { MarkerItem } from '../src/core/types';

function item(name: string): MarkerItem {
	return {
		name,
		keywords: [`${name}:`],
		color: '#fff3a3',
		borderColor: '#9a8a3c',
		borderWidth: 0,
		style: 'rounded',
		radius: 4,
		scope: 'keyword',
		matchMode: 'word',
		caseSensitive: false,
		indicator: 'none',
		matchRegions: [],
		enabled: true,
		preset: false,
		ignoredKeywordWarnings: [],
	};
}

function folder(pattern: string, mode: ExclusionRule['mode'] = 'both'): ExclusionRule {
	return { target: 'folder', pattern, mode };
}

function file(pattern: string, mode: ExclusionRule['mode'] = 'both'): ExclusionRule {
	return { target: 'file', pattern, mode };
}

describe('exclusion rules', () => {
	it('normalizes the unified rule list', () => {
		const normalized = normalizeExclusions({
			rules: [
				{ target: 'folder', pattern: ' 40_paper_daily/raw_paper/ ', mode: 'stats' },
				{ pattern: '' },
				'bogus',
				{ target: 'file', pattern: 'arxiv_papers_.*_(html|rss)', mode: 'unknown' },
			],
		});
		expect(normalized).toEqual({
			rules: [
				{ target: 'folder', pattern: '40_paper_daily/raw_paper/', mode: 'stats' },
				{ target: 'file', pattern: 'arxiv_papers_.*_(html|rss)', mode: 'both' },
			],
		});
		expect(normalizeExclusions(null)).toEqual({ rules: [] });
		expect(normalizeFolderPattern('./a//b/')).toBe('a/b');
	});

	it('migrates the earlier grouped folders/files shape', () => {
		const normalized = normalizeExclusions({
			folders: [{ pattern: 'raw', mode: 'stats' }],
			files: [{ pattern: 'paper.*', mode: 'highlight' }],
		});
		expect(normalized.rules).toEqual([
			{ target: 'folder', pattern: 'raw', mode: 'stats' },
			{ target: 'file', pattern: 'paper.*', mode: 'highlight' },
		]);
	});

	it('validates folder and file patterns', () => {
		expect(validateExclusionPattern('', 'folder')).toBe('empty');
		expect(validateExclusionPattern('  ', 'file')).toBe('empty');
		expect(validateExclusionPattern('[unclosed', 'file')).toBe('invalid');
		expect(validateExclusionPattern('40_paper_daily/raw_paper', 'folder')).toBeNull();
		expect(validateExclusionPattern('arxiv_papers_.*_(html|rss)', 'file')).toBeNull();
	});

	it('matches excluded folders and their descendants', () => {
		const compiled = compileExclusions({
			rules: [folder('40_paper_daily/raw_paper')],
		});
		expect(compiled.test('40_paper_daily/raw_paper/a.md')).toEqual({
			skipHighlight: true,
			skipStats: true,
		});
		expect(compiled.test('40_paper_daily/raw_paper/2026/x.md').skipStats).toBe(true);
		expect(compiled.test('notes/a.md').skipStats).toBe(false);
		expect(compiled.test(null).skipHighlight).toBe(false);
	});

	it('matches folder regex against ancestor folder paths', () => {
		const compiled = compileExclusions({
			rules: [folder('raw_paper$', 'stats')],
		});
		expect(compiled.test('40_paper_daily/raw_paper/a.md').skipStats).toBe(true);
		expect(compiled.test('40_paper_daily/raw_paper/sub/a.md').skipStats).toBe(true);
		const older = compileExclusions({
			rules: [folder('raw_paper_old', 'stats')],
		});
		expect(older.test('40_paper_daily/raw_paper_old/a.md').skipStats).toBe(true);
		expect(older.test('40_paper_daily/raw_paper_old/sub/a.md').skipStats).toBe(true);
	});

	it('matches file regex references against path, name and basename', () => {
		const compiled = compileExclusions({
			rules: [file('arxiv_papers_.*_(html|rss)')],
		});
		expect(
			compiled.test('40_paper_daily/raw_paper/2026/arxiv_papers_20260930_rss.md')
		).toEqual({ skipHighlight: true, skipStats: true });
		expect(
			compiled.test('40_paper_daily/raw_paper/2026/arxiv_papers_20261203_html.md').skipStats
		).toBe(true);
		expect(compiled.test('40_paper_daily/raw_paper/2025/arxiv_papers_20251208.md').skipStats).toBe(false);
		const byPath = compileExclusions({ rules: [file('^archive/')] });
		expect(byPath.test('archive/note.md').skipStats).toBe(true);
		expect(byPath.test('notes/archive/note.md').skipStats).toBe(false);
	});

	it('accepts glob-style * in file rules', () => {
		const compiled = compileExclusions({
			rules: [file('arxiv_papers_*_(html|rss)')],
		});
		expect(
			compiled.test('40_paper_daily/raw_paper/2026/arxiv_papers_20260930_rss.md')
		).toEqual({ skipHighlight: true, skipStats: true });
		expect(
			compiled.test('40_paper_daily/raw_paper/2026/arxiv_papers_20260930_html.md').skipHighlight
		).toBe(true);
		expect(compiled.test('arxiv_papers_20260930.md').skipStats).toBe(false);
	});

	it('combines highlight and statistics modes across rules', () => {
		const compiled = compileExclusions({
			rules: [folder('a', 'highlight'), file('b', 'stats')],
		});
		expect(compiled.test('a/x.md')).toEqual({ skipHighlight: true, skipStats: false });
		expect(compiled.test('x/b.md')).toEqual({ skipHighlight: false, skipStats: true });
		const both = compileExclusions({
			rules: [folder('a', 'highlight'), file('a/x', 'stats')],
		});
		expect(both.test('a/x.md')).toEqual({ skipHighlight: true, skipStats: true });
	});

	it('ignores invalid regular expressions at runtime', () => {
		const compiled = compileExclusions({ rules: [file('[bad')] });
		expect(compiled.test('a/x.md')).toEqual({ skipHighlight: false, skipStats: false });
	});

	it('produces a stable signature for the rule list', () => {
		const a = exclusionsSignature({ rules: [folder('raw', 'stats')] });
		const b = exclusionsSignature({ rules: [folder('raw', 'stats')] });
		const c = exclusionsSignature({ rules: [folder('raw', 'both')] });
		expect(a).toBe(b);
		expect(a).not.toBe(c);
	});

	it('marks excluded notes as empty in the note tree model', () => {
		const compiled = buildMatcher({ items: [item('TODO')] });
		const model = buildNoteTreeModel({
			path: '40_paper_daily/raw_paper/a.md',
			basename: 'a',
			source: collectMarkersFromText('TODO: x', compiled),
			filterQuery: '',
			mode: 'heading',
			compiled,
			savedTypeOrder: [],
			expansion: {
				rootExpanded: true,
				toggleRoot: () => {},
				isHeadingExpanded: () => false,
				toggleHeading: () => {},
				isTypeExpanded: () => true,
				toggleType: () => {},
			} as never,
			filterExpansion: {
				toggleRoot: () => {},
				isHeadingExpanded: () => false,
				toggleHeading: () => {},
				isTypeExpanded: () => true,
				toggleType: () => {},
			} as never,
			excluded: true,
		});
		expect(model.emptyReason).toBe('excludedNote');
		expect(model.countText).toBe('0');
	});
});

describe('folder rule name vs full path semantics', () => {
	it('plain folder names exclude every matching folder at any depth', () => {
		const compiled = compileExclusions({ rules: [folder('raw_paper')] });
		expect(compiled.test('40_paper_daily/raw_paper/a.md')).toEqual({
			skipHighlight: true,
			skipStats: true,
		});
		expect(compiled.test('other/raw_paper/sub/a.md').skipStats).toBe(true);
		expect(compiled.test('raw_paper/a.md').skipStats).toBe(true);
		expect(compiled.test('40_paper_daily/raw_paper2/a.md').skipStats).toBe(false);
	});

	it('full vault-relative folder paths only match that exact folder and its descendants', () => {
		const compiled = compileExclusions({
			rules: [folder('40_paper_daily/raw_paper')],
		});
		expect(compiled.test('40_paper_daily/raw_paper/a.md').skipStats).toBe(true);
		expect(compiled.test('40_paper_daily/raw_paper/sub/a.md').skipStats).toBe(true);
		expect(compiled.test('other/40_paper_daily/raw_paper/a.md').skipStats).toBe(false);
		expect(compiled.test('other/raw_paper/a.md').skipStats).toBe(false);
	});
});

describe('file rule must not match folder paths', () => {
	it('a plain file name only matches file names, not directories in the path', () => {
		const compiled = compileExclusions({ rules: [file('raw_paper')] });
		expect(compiled.test('40_paper_daily/raw_paper/a.md').skipStats).toBe(false);
		expect(compiled.test('40_paper_daily/raw_paper/a.md').skipHighlight).toBe(false);
		expect(compiled.test('notes/raw_paper.md').skipStats).toBe(true);
		expect(compiled.test('notes/raw_paper/readme.md').skipStats).toBe(false);
	});
});

describe('exclusion runtime survives in-place updates', () => {
	it('compiled rules reflect mode and target changes in the same object', () => {
		const runtime = {
			compiled: compileExclusions({ rules: [folder('raw', 'highlight')] }),
			signature: exclusionsSignature({ rules: [folder('raw', 'highlight')] }),
		};
		expect(runtime.compiled.test('raw/a.md').skipHighlight).toBe(true);
		Object.assign(runtime, {
			compiled: compileExclusions({ rules: [folder('raw', 'stats')] }),
			signature: exclusionsSignature({ rules: [folder('raw', 'stats')] }),
		});
		expect(runtime.compiled.test('raw/a.md').skipHighlight).toBe(false);
		expect(runtime.compiled.test('raw/a.md').skipStats).toBe(true);
	});
});
