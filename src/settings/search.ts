import { en } from '../i18n/en';
import { zh } from '../i18n/zh';
import type { MarkerItem } from '../core/types';

// Bilingual search vocabulary so settings search matches both the current UI
// language and common English/Chinese synonyms.
const STATIC_TERMS: readonly string[] = [
	en['search.markerAlias'],
	zh['search.markerAlias'],
	en['search.customAlias'],
	zh['search.customAlias'],
	en['search.presetAlias'],
	zh['search.presetAlias'],
	en['search.keywordAlias'],
	zh['search.keywordAlias'],
	...en['search.styleAlias'].split(' '),
	...zh['search.styleAlias'].split(' '),
];

function addUnique(target: string[], seen: Set<string>, value: string): void {
	const trimmed = value.trim();
	if (!trimmed) return;
	const key = trimmed.toLowerCase();
	if (seen.has(key)) return;
	seen.add(key);
	target.push(trimmed);
}

export function buildMarkerAliases(
	item: Pick<MarkerItem, 'name' | 'keywords' | 'preset'>,
	extra: readonly string[] = []
): string[] {
	const aliases: string[] = [];
	const seen = new Set<string>();
	addUnique(aliases, seen, item.name);
	for (const keyword of item.keywords) addUnique(aliases, seen, keyword);
	for (const term of extra) addUnique(aliases, seen, term);
	for (const term of STATIC_TERMS) addUnique(aliases, seen, term);
	if (item.preset) {
		addUnique(aliases, seen, en['search.presetAlias']);
		addUnique(aliases, seen, zh['search.presetAlias']);
	} else {
		addUnique(aliases, seen, en['search.customAlias']);
		addUnique(aliases, seen, zh['search.customAlias']);
	}
	return aliases;
}

export function buildMarkerDescription(
	item: Pick<MarkerItem, 'keywords'>
): string {
	return item.keywords.join(' · ');
}

export function buildSectionAliases(
	items: readonly Pick<MarkerItem, 'name' | 'keywords'>[],
	extra: readonly string[] = []
): string[] {
	const aliases: string[] = [];
	const seen = new Set<string>();
	for (const term of extra) addUnique(aliases, seen, term);
	for (const item of items) {
		addUnique(aliases, seen, item.name);
		for (const keyword of item.keywords) addUnique(aliases, seen, keyword);
	}
	for (const term of STATIC_TERMS) addUnique(aliases, seen, term);
	return aliases;
}
