import {
	buildEntryPattern,
	buildMatcher,
	matcherHasPattern,
	scanMatcherMatches,
} from './keyword';
import { deriveMarkerName, normalizeKeyword } from './markers';
import {
	analyzeMarkdownLines,
	isMatchHighlightable,
	lineRegionInfoAt,
} from './regions';
import { normalizeItem } from './style';
import type { MarkerItem } from './types';

export interface MatchTesterHit {
	/** 1-based line number in the sample text. */
	line: number;
	/** 1-based character column where the keyword starts. */
	column: number;
	index: number;
	end: number;
	matched: string;
	keyword: string;
	marker: string;
	/** 1-based keyword priority (longer keywords rank first). */
	priority: number;
	item: MarkerItem;
}

export interface MatchTesterWinner {
	matched: string;
	keyword: string;
	marker: string;
	priority: number;
}

export interface MatchTesterShadow {
	line: number;
	column: number;
	matched: string;
	keyword: string;
	marker: string;
	priority: number;
	item: MarkerItem;
	winner: MatchTesterWinner;
}

export interface MatchTesterConflict {
	keyword: string;
	marker: string;
	owner: string;
}

export interface MatchTesterResult {
	hits: MatchTesterHit[];
	shadowed: MatchTesterShadow[];
	conflicts: MatchTesterConflict[];
}

function displayMarkerName(item: Pick<MarkerItem, 'name' | 'keywords'>): string {
	return normalizeKeyword(item.name) || deriveMarkerName(item.keywords);
}

/**
 * Enabled keywords that the matcher ignores because an earlier marker
 * already owns the same keyword (compared case-insensitively).
 */
export function collectKeywordConflicts(
	items: readonly MarkerItem[]
): MatchTesterConflict[] {
	const seen = new Map<string, string>();
	const conflicts: MatchTesterConflict[] = [];
	for (const raw of items) {
		const item = normalizeItem(raw);
		if (!item.enabled) continue;
		const marker = displayMarkerName(item);
		for (const keyword of item.keywords) {
			const core = normalizeKeyword(keyword);
			if (!core) continue;
			const key = core.toLowerCase();
			const owner = seen.get(key);
			if (owner !== undefined) {
				conflicts.push({ keyword: core, marker, owner });
			} else {
				seen.set(key, marker);
			}
		}
	}
	return conflicts;
}

/**
 * Preview marker matching for sample text using the same `buildMatcher`
 * and shared scanner as the editor highlighter, Reading view and Marker Tree.
 * Region rules are applied too, so only text the editor would highlight is
 * reported as a hit. Lower-priority keywords that overlap a winning match are
 * reported as shadowed instead of being hit twice.
 */
export function testMatcher(
	items: readonly MarkerItem[],
	text: string | null | undefined,
	suppressWithBang = true
): MatchTesterResult {
	const compiled = buildMatcher({ items, suppressWithBang });
	const conflicts = collectKeywordConflicts(items);
	const hits: MatchTesterHit[] = [];
	const shadowed: MatchTesterShadow[] = [];
	const source = text || '';
	if (!source || !matcherHasPattern(compiled)) {
		return { hits, shadowed, conflicts };
	}

	const entryMatchers = compiled.entries.map((entry) => ({
		entry,
		regexp: new RegExp(
			buildEntryPattern(entry.core, entry.item),
			entry.item.caseSensitive === true ? 'gm' : 'gim'
		),
	}));
	const lines = source.split(/\r?\n/);
	const regions = analyzeMarkdownLines(lines);
	for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
		const line = lines[lineIndex] ?? '';
		if (!line) continue;
		const lineInfo = lineRegionInfoAt(regions, lineIndex);
		const lineHits: MatchTesterHit[] = scanMatcherMatches(compiled, line)
			.filter((resolved) =>
				isMatchHighlightable(resolved.entry.item, lineInfo, resolved.index)
			)
			.map((resolved) => ({
				line: lineIndex + 1,
				column: resolved.index + 1,
				index: resolved.index,
				end: resolved.end,
				matched: resolved.matched,
				keyword: resolved.entry.core,
				marker: displayMarkerName(resolved.entry.item),
				priority: resolved.entry.priority,
				item: resolved.entry.item,
			}));
		if (lineHits.length === 0) continue;
		hits.push(...lineHits);

		const seenShadow = new Set<string>();
		for (const { entry, regexp: re } of entryMatchers) {
			re.lastIndex = 0;
			try {
				let match: RegExpExecArray | null;
				while ((match = re.exec(line)) !== null) {
					if (match[0] === '') {
						re.lastIndex++;
						continue;
					}
					const matched = match[1];
					if (!matched) continue;
					const end = match.index + match[0].length;
					const index = end - matched.length;
					if (!isMatchHighlightable(entry.item, lineInfo, index)) continue;
					const isWinning = lineHits.some(
						(hit) =>
							hit.priority === entry.priority &&
							hit.index === index &&
							hit.end === end
					);
					if (isWinning) continue;
					const winner = lineHits.find(
						(hit) => index < hit.end && end > hit.index
					);
					if (!winner) continue;
					const key = `${entry.priority}:${index}:${end}`;
					if (seenShadow.has(key)) continue;
					seenShadow.add(key);
					shadowed.push({
						line: lineIndex + 1,
						column: index + 1,
						matched,
						keyword: entry.core,
						marker: displayMarkerName(entry.item),
						priority: entry.priority,
						item: entry.item,
						winner: {
							matched: winner.matched,
							keyword: winner.keyword,
							marker: winner.marker,
							priority: winner.priority,
						},
					});
				}
			} finally {
				re.lastIndex = 0;
			}
		}
	}

	shadowed.sort(
		(a, b) =>
			a.line - b.line || a.column - b.column || a.priority - b.priority
	);
	return { hits, shadowed, conflicts };
}
