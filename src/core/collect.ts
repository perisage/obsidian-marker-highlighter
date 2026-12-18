import {
	matcherHasPattern,
	matcherMatchesText,
	scanMatcherMatches,
} from './keyword';
import {
	analyzeMarkdownLines,
	isMatchHighlightable,
	lineRegionInfoAt,
} from './regions';
import type {
	CompiledMatcher,
	MarkerTreeHeadingGroup,
	MarkerTreeScan,
} from './types';

const ATX_HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;

export function stripInlineMarkdown(text: string | null | undefined): string {
	return (text || '')
		.replace(/!\[\[([^\]]+)\]\]/g, '$1')
		.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
		.replace(/\[\[([^\]]+)\]\]/g, '$1')
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/`([^`]*)`/g, '$1')
		.replace(/\*\*(.*?)\*\*/g, '$1')
		.replace(/__(.*?)__/g, '$1')
		.replace(/~~(.*?)~~/g, '$1')
		.replace(/\s+#+\s*$/, '')
		.trim();
}

// Readable one-line summary of the text following a marker keyword: inline
// Markdown syntax is removed and whitespace collapsed so the sidebar can
// truncate it with an ellipsis.
export function summarizeMarkerRest(raw: string | null | undefined): string {
	return stripInlineMarkdown(raw).replace(/\s+/g, ' ').trim();
}

interface ParsedHeading {
	level: number;
	text: string;
}

export function parseHeadingLine(line: string): ParsedHeading | null {
	const m = ATX_HEADING_RE.exec(line);
	if (!m || !m[1]) return null;
	let raw = m[2] || '';
	raw = raw.replace(/[ \t]+#+[ \t]*$/, '');
	if (/^#+$/.test(raw)) raw = '';
	return {
		level: m[1].length,
		text: stripInlineMarkdown(raw),
	};
}

// Collects markers from a note, grouped by the nearest preceding Markdown
// heading. Uses the shared Markdown region rules: frontmatter and comments are
// always skipped; fenced code blocks and inline code are skipped unless the
// marker opts into the matching region in `matchRegions`. Uses the same
// compiled matcher as the editor/reading-view highlighting, so custom and
// built-in keywords behave identically across all three views.
export function collectMarkersFromText(
	text: string | null | undefined,
	compiled: CompiledMatcher | null | undefined
): MarkerTreeScan {
	const lines = (text || '').split(/\r?\n/);
	const regions = analyzeMarkdownLines(lines);
	const groups: MarkerTreeHeadingGroup[] = [];
	const groupByKey = new Map<string, MarkerTreeHeadingGroup>();
	const headingOccurrences = new Map<string, number>();
	let total = 0;

	let currentHeading = {
		key: '__no_heading__',
		level: 0,
		text: '',
		line: -1,
	};

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] ?? '';
		const lineInfo = lineRegionInfoAt(regions, i);

		// Headings are only recognized in body text, never inside code blocks,
		// frontmatter or comments.
		if (lineInfo.base === 'text') {
			const heading = parseHeadingLine(line);
			if (heading) {
				const occKey = `${heading.level}:${heading.text}`;
				const ordinal = headingOccurrences.get(occKey) || 0;
				headingOccurrences.set(occKey, ordinal + 1);
				currentHeading = {
					key: `h:${occKey}:${ordinal}`,
					level: heading.level,
					text: heading.text,
					line: i,
				};
			}
		}

		if (!compiled || !matcherHasPattern(compiled)) continue;
		if (!matcherMatchesText(compiled, line)) continue;

		const matches = scanMatcherMatches(compiled, line).filter((resolved) =>
			isMatchHighlightable(resolved.entry.item, lineInfo, resolved.index)
		);
		if (matches.length === 0) continue;

		let group = groupByKey.get(currentHeading.key);
		if (!group) {
			group = {
				key: currentHeading.key,
				level: currentHeading.level,
				text: currentHeading.text,
				line: currentHeading.line,
				items: [],
			};
			groupByKey.set(currentHeading.key, group);
			groups.push(group);
		}

		for (let k = 0; k < matches.length; k++) {
			const cur = matches[k];
			if (!cur) continue;
			const next = matches[k + 1];
			const rest = line.slice(cur.end, next ? next.index : line.length).trim();
			group.items.push({
				line: i,
				ch: cur.index,
				matched: cur.matched,
				rest,
				summary: summarizeMarkerRest(rest),
				entry: cur.entry,
				fullLine: line.trim(),
			});
			total++;
		}
	}

	return { groups, total };
}
