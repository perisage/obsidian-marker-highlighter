import {
	normalizeKeyword,
} from './markers';
import { buildMarkerVisual, normalizeItem } from './style';
import type {
	CompiledMatcher,
	MarkerItem,
	MarkerVisual,
	MatcherEntry,
} from './types';

export {
	deriveMarkerName,
	ensureUniqueMarkerNames,
	normalizeKeyword,
	normalizeKeywordList,
} from './markers';

export function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export type MarkerKeywordIssue = 'empty' | 'duplicate' | null;

// A marker keyword must be present and unique across all markers (built-in
// presets included), compared case-insensitively and trimmed. When editing an
// existing marker, pass it as `currentItem` so it does not collide with itself;
// pass the marker's other keywords as `siblingKeywords` to catch duplicates
// inside the same marker.
export function validateMarkerKeyword(
	rawKeyword: string | null | undefined,
	items: ReadonlyArray<Pick<MarkerItem, 'keywords'>> | null | undefined,
	currentItem?: Pick<MarkerItem, 'keywords'> | null,
	siblingKeywords?: readonly string[]
): MarkerKeywordIssue {
	const keyword = normalizeKeyword(rawKeyword);
	if (!keyword) return 'empty';
	const key = keyword.toLowerCase();
	for (const sibling of siblingKeywords ?? []) {
		if (normalizeKeyword(sibling).toLowerCase() === key) return 'duplicate';
	}
	for (const item of items ?? []) {
		if (!item || item === currentItem) continue;
		for (const existing of item.keywords ?? []) {
			if (normalizeKeyword(existing).toLowerCase() === key) return 'duplicate';
		}
	}
	return null;
}

export interface MarkerKeywordProblem {
	index: number;
	keyword: string;
	reason: 'empty' | 'duplicate-own' | 'duplicate-other';
	ownerName?: string;
}

// Validate a marker's whole keyword list, reporting per-keyword problems so
// the settings chips can highlight exactly which keyword is invalid.
export function validateMarkerKeywords(
	keywords: readonly string[],
	items: ReadonlyArray<Pick<MarkerItem, 'name' | 'keywords'>> | null | undefined,
	currentItem?: Pick<MarkerItem, 'name' | 'keywords'> | null
): MarkerKeywordProblem[] {
	const issues: MarkerKeywordProblem[] = [];
	const ownKeys = keywords.map((keyword) => normalizeKeyword(keyword).toLowerCase());
	keywords.forEach((rawKeyword, index) => {
		const keyword = normalizeKeyword(rawKeyword);
		if (!keyword) {
			issues.push({ index, keyword: '', reason: 'empty' });
			return;
		}
		const key = keyword.toLowerCase();
		if (ownKeys.some((own, ownIndex) => ownIndex !== index && own === key)) {
			issues.push({ index, keyword, reason: 'duplicate-own' });
			return;
		}
		for (const item of items ?? []) {
			if (!item || item === currentItem) continue;
			if (
				(item.keywords ?? []).some(
					(existing) => normalizeKeyword(existing).toLowerCase() === key
				)
			) {
				issues.push({
					index,
					keyword,
					reason: 'duplicate-other',
					ownerName: normalizeKeyword(item.name),
				});
				return;
			}
		}
	});
	return issues;
}

export type MarkerNameIssue = 'empty' | 'duplicate' | null;

// Marker names are the display/grouping identity and must be non-empty and
// unique across all markers, compared case-insensitively and trimmed.
export function validateMarkerName(
	rawName: string | null | undefined,
	items: ReadonlyArray<Pick<MarkerItem, 'name'>> | null | undefined,
	currentItem?: Pick<MarkerItem, 'name'> | null
): MarkerNameIssue {
	const name = normalizeKeyword(rawName);
	if (!name) return 'empty';
	const key = name.toLowerCase();
	for (const item of items ?? []) {
		if (!item || item === currentItem) continue;
		if (normalizeKeyword(item.name).toLowerCase() === key) return 'duplicate';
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
 * Pattern for one keyword inside a combined alternation. Every keyword
 * becomes its own capturing group so a match tells us which marker and
 * keyword matched.
 *
 * Keywords are matched literally as configured: a preset "TODO:" matches the
 * exact text "TODO:" (no extra colon is appended or stripped), and a custom
 * keyword "TODO" matches the standalone word "TODO". ASCII word-boundary
 * guards are applied on each side only when that edge of the keyword is an
 * ASCII word character, so "MYTODO:", "TODO_LIST" and "mytodo:" do not
 * trigger while "TODO:" and custom "TODO" behave exactly as typed.
 *
 * Enhanced match modes build on top of that default:
 * - contains: literal substring matching with no boundary guards.
 * - line-start: keyword must start the line, after optional leading spaces
 *   or tabs (right-hand boundary guard still applies).
 */
const WORD_CHAR_RE = /[A-Za-z0-9_]/;

export function buildEntryPattern(
	core: string,
	item: Pick<MarkerItem, 'matchMode'>
): string {
	const escaped = escapeRegExp(core);
	const right = WORD_CHAR_RE.test(core[core.length - 1] ?? '') ? '\\b' : '';
	if (item.matchMode === 'contains') return `(${escaped})`;
	if (item.matchMode === 'line-start') {
		return `(?:^[ \\t]*)(${escaped})${right}`;
	}
	const left = WORD_CHAR_RE.test(core[0] ?? '') ? '\\b' : '';
	return `${left}(${escaped})${right}`;
}

function compileEntryPatterns(
	entries: readonly MatcherEntry[],
	caseSensitive: boolean
): { regexp: RegExp | null; test: RegExp | null } {
	if (entries.length === 0) return { regexp: null, test: null };
	const alternatives = entries
		.map(({ core, item }) => buildEntryPattern(core, item))
		.join('|');
	const insensitiveFlags = caseSensitive ? '' : 'i';
	return {
		regexp: new RegExp(alternatives, `gm${insensitiveFlags}`),
		test: new RegExp(alternatives, `m${insensitiveFlags}`),
	};
}

/*
 * Build the matcher from all enabled keywords. Case-insensitive keywords
 * (the default) and case-sensitive keywords share one priority order
 * (longer keywords first so "TODO:" wins over "TODO") but compile into their
 * own regex because JavaScript regex flags apply to the whole pattern.
 */
export function buildMatcher(
	settings?: { items?: unknown; suppressWithBang?: unknown } | null
): CompiledMatcher {
	const seen = new Set<string>();
	const entries: MatcherEntry[] = [];
	const visuals = new Map<MarkerItem, MarkerVisual>();

	for (const raw of settings && Array.isArray(settings.items) ? settings.items : []) {
		const item = normalizeItem(raw);
		if (!item.enabled) continue;
		let visual = visuals.get(item);
		if (!visual) {
			visual = buildMarkerVisual(item);
			visuals.set(item, visual);
		}
		for (const rawKeyword of item.keywords) {
			const core = normalizeKeyword(rawKeyword);
			const key = core.toLowerCase();
			if (!core || seen.has(key)) continue;
			seen.add(key);
			entries.push({ core, item, priority: 0, visual });
		}
	}

	// Longer keywords first so "TODO:" wins over "TODO" if both are configured.
	entries.sort((a, b) => b.core.length - a.core.length);
	entries.forEach((entry, index) => {
		entry.priority = index + 1;
	});

	const regexpEntries = entries.filter((entry) => entry.item.caseSensitive !== true);
	const caseEntries = entries.filter((entry) => entry.item.caseSensitive === true);
	const insensitive = compileEntryPatterns(regexpEntries, false);
	const sensitive = compileEntryPatterns(caseEntries, true);
	return {
		regexp: insensitive.regexp,
		test: insensitive.test,
		caseRegexp: sensitive.regexp,
		caseTest: sensitive.test,
		entries,
		regexpEntries,
		caseEntries,
		suppressWithBang: settings?.suppressWithBang !== false,
	};
}

export function matcherHasPattern(compiled: CompiledMatcher | null | undefined): boolean {
	return Boolean(compiled && (compiled.regexp || compiled.caseRegexp));
}

/** True when either the case-insensitive or case-sensitive stream matches. */
export function matcherMatchesText(
	compiled: CompiledMatcher | null | undefined,
	text: string
): boolean {
	if (!compiled || !text) return false;
	if (compiled.test && compiled.test.test(text)) return true;
	return Boolean(compiled.caseTest && compiled.caseTest.test(text));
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

/** A resolved match plus the start of its full pattern (incl. indentation). */
export interface ScannedMatch extends ResolvedMatch {
	rawIndex: number;
}

function resolveMatchWithEntries(
	entries: readonly MatcherEntry[] | null | undefined,
	match: RegExpExecArray
): ResolvedMatch | null {
	for (let i = 1; i < match.length; i++) {
		const matched = match[i];
		if (matched !== undefined) {
			const entry = entries?.[i - 1];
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

export function resolveMatch(
	compiled: CompiledMatcher,
	match: RegExpExecArray,
	caseSensitive = false
): ResolvedMatch | null {
	const entries = caseSensitive
		? compiled.caseEntries
		: compiled.regexpEntries ?? compiled.entries;
	return resolveMatchWithEntries(entries, match);
}

export function resolveEntry(
	compiled: CompiledMatcher,
	match: RegExpExecArray,
	caseSensitive = false
): MatcherEntry | null {
	return resolveMatch(compiled, match, caseSensitive)?.entry ?? null;
}

/**
 * Scan a piece of text with both matcher streams and return non-overlapping
 * matches in document order. Overlapping candidates are resolved by keyword
 * priority (and then by longest match), matching how a single combined
 * alternation would choose. The editor highlighter, Reading view, Marker Tree
 * and the settings match tester all use this so their results cannot drift.
 */
export function scanMatcherMatches(
	compiled: CompiledMatcher | null | undefined,
	text: string
): ScannedMatch[] {
	if (!compiled || !text) return [];
	const candidates: ScannedMatch[] = [];

	const scanStream = (
		regexp: RegExp | null,
		entries: readonly MatcherEntry[]
	): void => {
		if (!regexp) return;
		// Reuse the matcher's own global regex stream instead of cloning it per
		// call; reset lastIndex before and after so no state leaks between scans.
		const re = regexp.flags.includes('g')
			? regexp
			: new RegExp(regexp.source, `${regexp.flags}g`);
		re.lastIndex = 0;
		try {
			let match: RegExpExecArray | null;
			while ((match = re.exec(text)) !== null) {
				if (match[0] === '') {
					re.lastIndex++;
					continue;
				}
				const resolved = resolveMatchWithEntries(entries, match);
				if (!resolved) continue;
				if (
					compiled.suppressWithBang &&
					resolved.index > 0 &&
					text[resolved.index - 1] === '!'
				) {
					// `resolved.index` is the keyword's own start (the match may
					// include a left boundary guard or leading whitespace), so
					// only a `!` immediately touching the keyword suppresses it.
					continue;
				}
				candidates.push({ ...resolved, rawIndex: match.index });
			}
		} finally {
			re.lastIndex = 0;
		}
	};
	scanStream(compiled.regexp, compiled.regexpEntries ?? compiled.entries);
	scanStream(compiled.caseRegexp, compiled.caseEntries);

	if (candidates.length <= 1) return candidates;
	candidates.sort(
		(a, b) =>
			a.index - b.index ||
			a.entry.priority - b.entry.priority ||
			b.end - a.end
	);
	const result: ScannedMatch[] = [];
	let lastEnd = -1;
	for (const candidate of candidates) {
		if (candidate.index < lastEnd) continue;
		result.push(candidate);
		lastEnd = candidate.end;
	}
	return result;
}
