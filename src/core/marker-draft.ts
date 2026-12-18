import {
	deriveMarkerName,
	normalizeKeyword,
	normalizeKeywordList,
} from './markers';

/** Editable subset of a marker draft card. */
export interface MarkerDraftFields {
	name: string;
	keywords: string[];
	ignoredKeywordWarnings: string[];
}

/**
 * Parse the add-keyword input: ASCII/full-width commas and newlines separate
 * entries; blanks are dropped and entries trimmed.
 */
export function parseKeywordInput(raw: string): string[] {
	return raw
		.split(/[,，\n]+/)
		.map((part) => normalizeKeyword(part))
		.filter(Boolean);
}

export interface AddKeywordsResult {
	added: boolean;
	/** First keyword that was already in the marker (case-insensitive). */
	duplicate: string | null;
}

/**
 * Append parsed keywords to a draft, skipping case-insensitive duplicates of
 * the marker's own keywords. When the marker has no name yet, derive it from
 * the first added keyword.
 */
export function addKeywordsToDraft(
	draft: MarkerDraftFields,
	parts: readonly string[]
): AddKeywordsResult {
	let added = false;
	let duplicate: string | null = null;
	const hasName = Boolean(normalizeKeyword(draft.name));
	for (const raw of parts) {
		const part = normalizeKeyword(raw);
		if (!part) continue;
		const key = part.toLowerCase();
		if (
			draft.keywords.some(
				(existing) => normalizeKeyword(existing).toLowerCase() === key
			)
		) {
			if (duplicate === null) duplicate = part;
			continue;
		}
		draft.keywords.push(part);
		added = true;
		if (!hasName && !normalizeKeyword(draft.name)) {
			draft.name = deriveMarkerName([part]);
		}
	}
	return { added, duplicate };
}

/** Remove a keyword chip by index and drop its ignored warning marker. */
export function removeKeywordAt(
	draft: MarkerDraftFields,
	index: number
): string | null {
	const removed = draft.keywords[index];
	if (removed === undefined) return null;
	draft.keywords.splice(index, 1);
	const key = normalizeKeyword(removed).toLowerCase();
	draft.ignoredKeywordWarnings = draft.ignoredKeywordWarnings.filter(
		(entry) => entry !== key
	);
	return removed;
}

/**
 * Append ":" to the matching keyword (case-insensitive) unless it already
 * ends with a colon, and clear its ignored warning so the chip re-validates.
 */
export function appendColonToKeyword(
	draft: MarkerDraftFields,
	targetKeyword: string
): boolean {
	const targetKey = normalizeKeyword(targetKeyword).toLowerCase();
	if (!targetKey) return false;
	const index = draft.keywords.findIndex(
		(keyword) => normalizeKeyword(keyword).toLowerCase() === targetKey
	);
	if (index < 0) return false;
	const value = normalizeKeyword(draft.keywords[index]).replace(/\s+$/, '');
	if (!value || /[:：]$/.test(value)) return false;
	draft.keywords[index] = `${value}:`;
	draft.ignoredKeywordWarnings = draft.ignoredKeywordWarnings.filter(
		(entry) => entry !== targetKey
	);
	return true;
}

/** Mark a keyword's missing-symbol warning as ignored (stored lowercase). */
export function ignoreKeywordWarning(
	draft: MarkerDraftFields,
	keyword: string
): boolean {
	const key = normalizeKeyword(keyword).toLowerCase();
	if (!key) return false;
	if (draft.ignoredKeywordWarnings.includes(key)) return false;
	draft.ignoredKeywordWarnings.push(key);
	return true;
}

/**
 * Values committed on Save: trim the name, normalize/dedupe keywords and
 * drop ignored-warning entries for keywords that no longer exist.
 */
export function finalizeDraftForSave(draft: MarkerDraftFields): void {
	draft.name = normalizeKeyword(draft.name);
	draft.keywords = normalizeKeywordList(draft.keywords);
	const active = new Set(
		draft.keywords.map((keyword) => keyword.toLowerCase())
	);
	draft.ignoredKeywordWarnings = draft.ignoredKeywordWarnings.filter(
		(entry) => active.has(entry)
	);
}
