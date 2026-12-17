import { normalizeItem } from './style';
import type { CompiledMatcher, MatcherEntry } from './types';

export function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// A keyword is matched literally (trimmed, case-insensitive): presets store
// their trailing colon ("TODO:"), while a custom keyword "TODO" matches "TODO"
// as-is without implicitly requiring a colon. Trailing characters are never
// stripped or appended during matching.
export function normalizeKeyword(raw: string | null | undefined): string {
	return (raw || '').trim();
}

export type MarkerKeywordIssue = 'empty' | 'duplicate' | null;

// A marker keyword must be present and unique across all markers (built-in
// presets included), compared case-insensitively and trimmed. When editing an
// existing marker, pass it as `currentItem` so it does not collide with itself.
export function validateMarkerKeyword(
	rawKeyword: string | null | undefined,
	items: ReadonlyArray<{ keyword: string }> | null | undefined,
	currentItem?: { keyword: string } | null
): MarkerKeywordIssue {
	const keyword = normalizeKeyword(rawKeyword);
	if (!keyword) return 'empty';
	const key = keyword.toLowerCase();
	for (const item of items ?? []) {
		if (!item || item === currentItem) continue;
		const existing = normalizeKeyword(item.keyword);
		if (existing && existing.toLowerCase() === key) return 'duplicate';
	}
	return null;
}

// Keyword endings that look like ordinary words/letters/numbers without a
// closing symbol (e.g. "TODO", "bug", "待办"). The settings panel warns about
// these because they can also appear in normal prose; adding ":" or any other
// symbol clears the warning, and the user can explicitly ignore it.
export function keywordNeedsSymbolWarning(keyword: string | null | undefined): boolean {
	const value = normalizeKeyword(keyword);
	if (!value) return false;
	return /[\p{L}\p{N}_]$/u.test(value);
}

/*
 * Build a single combined regex from all enabled keywords.
 * Each keyword becomes one capturing group, so a match tells us exactly which
 * item (and therefore which color / style) to apply.
 */
export function buildMatcher(settings?: { items?: unknown } | null): CompiledMatcher {
	const seen = new Set<string>();
	const entries: MatcherEntry[] = [];

	for (const raw of settings && Array.isArray(settings.items) ? settings.items : []) {
		const item = normalizeItem(raw);
		if (!item.enabled) continue;
		const core = normalizeKeyword(item.keyword);
		const key = core.toLowerCase();
		if (!core || seen.has(key)) continue;
		seen.add(key);
		entries.push({ core, item });
	}

	// Longer keywords first so "TODO:" wins over "TODO" if both are configured.
	entries.sort((a, b) => b.core.length - a.core.length);

	if (entries.length === 0) {
		return { regexp: null, test: null, entries };
	}

	// Keywords are matched case-insensitively and literally as configured:
	// a preset "TODO:" matches the exact text "TODO:" (no extra colon is
	// appended or stripped), and a custom keyword "TODO" matches the standalone
	// word "TODO". ASCII word-boundary guards are applied on each side only
	// when that edge of the keyword is an ASCII word character, so "MYTODO:",
	// "TODO_LIST" and "mytodo:" do not trigger while "TODO:" and custom
	// "TODO" behave exactly as typed.
	//
	// Enhanced match modes build on top of that default:
	// - contains: literal substring matching with no boundary guards.
	// - line-start: keyword must start the line, after optional leading spaces
	//   or tabs (right-hand boundary guard still applies).
	const WORD_CHAR_RE = /[A-Za-z0-9_]/;
	const alternatives = entries
		.map(({ core, item }) => {
			const escaped = escapeRegExp(core);
			const right = WORD_CHAR_RE.test(core[core.length - 1] ?? '') ? '\\b' : '';
			if (item.matchMode === 'contains') return `(${escaped})`;
			if (item.matchMode === 'line-start') {
				return `(?:^[ \\t]*)(${escaped})${right}`;
			}
			const left = WORD_CHAR_RE.test(core[0] ?? '') ? '\\b' : '';
			return `${left}(${escaped})${right}`;
		})
		.join('|');
	return {
		regexp: new RegExp(alternatives, 'gim'),
		test: new RegExp(alternatives, 'im'),
		entries,
	};
}

export interface ResolvedMatch {
	entry: MatcherEntry;
	/** Character index where the keyword itself starts (without indent). */
	index: number;
	/** Character index right after the keyword itself. */
	end: number;
	/** The matched keyword text exactly as it appears in the note. */
	matched: string;
}

export function resolveMatch(
	compiled: CompiledMatcher,
	match: RegExpExecArray
): ResolvedMatch | null {
	for (let i = 1; i < match.length; i++) {
		const matched = match[i];
		if (matched !== undefined) {
			const entry = compiled.entries[i - 1];
			if (!entry) return null;
			const end = match.index + match[0].length;
			return {
				entry,
				index: end - matched.length,
				end,
				matched,
			};
		}
	}
	return null;
}

export function resolveEntry(
	compiled: CompiledMatcher,
	match: RegExpExecArray
): MatcherEntry | null {
	return resolveMatch(compiled, match)?.entry ?? null;
}
