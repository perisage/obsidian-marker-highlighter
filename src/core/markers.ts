import type { MarkerItem } from './types';

// A keyword is matched literally (trimmed, case-insensitive): presets store
// their trailing colon ("TODO:"), while a custom keyword "TODO" matches "TODO"
// as-is without implicitly requiring a colon. Trailing characters are never
// stripped or appended during matching.
export function normalizeKeyword(raw: string | null | undefined): string {
	return (raw || '').trim();
}

// Trim, drop blanks and remove case-insensitive duplicates while preserving
// the first casing the user entered.
export function normalizeKeywordList(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	const seen = new Set<string>();
	const result: string[] = [];
	for (const value of raw) {
		if (typeof value !== 'string') continue;
		const keyword = normalizeKeyword(value);
		if (!keyword) continue;
		const key = keyword.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		result.push(keyword);
	}
	return result;
}

// Letter-case is only meaningful when a keyword contains characters that
// actually have upper/lower forms (Latin, Greek, Cyrillic, ...). Chinese,
// Japanese, Korean, digits and symbols have no case.
export function keywordHasLetterCase(
	rawKeyword: string | null | undefined
): boolean {
	const keyword = normalizeKeyword(rawKeyword);
	for (const char of keyword) {
		if (char.toLowerCase() !== char.toUpperCase()) return true;
	}
	return false;
}

export function keywordsHaveLetterCase(
	keywords: readonly string[] | null | undefined
): boolean {
	return (keywords ?? []).some((keyword) => keywordHasLetterCase(keyword));
}

// Default marker name derived from a keyword: trailing colons (ASCII or
// full-width) are stripped, e.g. "FIXME:" -> "FIXME".
export function deriveMarkerName(keywords: readonly string[]): string {
	for (const raw of keywords) {
		const keyword = normalizeKeyword(raw);
		if (!keyword) continue;
		const name = keyword.replace(/[:：]+$/, '').trim();
		if (name) return name;
	}
	return 'Marker';
}

// Migrated names must stay unique across all markers; duplicate derived names
// get a numeric suffix (e.g. "TODO (2)").
export function ensureUniqueMarkerNames(items: MarkerItem[]): boolean {
	const taken = new Set<string>();
	let changed = false;
	for (const item of items) {
		const base = normalizeKeyword(item.name) || deriveMarkerName(item.keywords);
		let next = base;
		let suffix = 2;
		while (taken.has(next.toLowerCase())) {
			next = `${base} (${suffix})`;
			suffix++;
		}
		taken.add(next.toLowerCase());
		if (item.name !== next) {
			item.name = next;
			changed = true;
		}
	}
	return changed;
}
