import { resolveMatch } from './keyword';
import type {
	CompiledMatcher,
	MatcherEntry,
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
		text: stripInlineMarkdown(raw) || '(Untitled heading)',
	};
}

function findFrontmatterEnd(lines: string[]): number {
	if (!lines.length || !/^---\s*$/.test(lines[0] ?? '')) return -1;
	for (let i = 1; i < lines.length; i++) {
		if (/^(---|\.\.\.)\s*$/.test(lines[i] ?? '')) return i;
	}
	return -1;
}

interface ScanMatch {
	index: number;
	end: number;
	matched: string;
	entry: MatcherEntry;
}

// Collects markers from a note, grouped by the nearest preceding Markdown
// heading. Fenced code blocks and YAML frontmatter are skipped so example
// snippets do not pollute the tree. Uses the same compiled matcher as the
// editor/reading-view highlighting, so custom and built-in keywords behave
// identically.
export function collectMarkersFromText(
	text: string | null | undefined,
	compiled: CompiledMatcher | null | undefined
): MarkerTreeScan {
	const lines = (text || '').split(/\r?\n/);
	const groups: MarkerTreeHeadingGroup[] = [];
	const groupByKey = new Map<string, MarkerTreeHeadingGroup>();
	const headingOccurrences = new Map<string, number>();
	let total = 0;

	const frontmatterEnd = findFrontmatterEnd(lines);
	let inFence = false;
	let fenceChar = '';
	let fenceLen = 0;
	const matchRe =
		compiled && compiled.regexp
			? new RegExp(
					compiled.regexp.source,
					compiled.regexp.flags.includes('g')
						? compiled.regexp.flags
						: `${compiled.regexp.flags}g`
				)
			: null;

	let currentHeading = {
		key: '__no_heading__',
		level: 0,
		text: 'No heading',
		line: -1,
	};

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] ?? '';

		if (i <= frontmatterEnd) continue;

		if (inFence) {
			const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
			const marker = close?.[1];
			if (marker && marker[0] === fenceChar && marker.length >= fenceLen) {
				inFence = false;
				fenceChar = '';
				fenceLen = 0;
			}
			continue;
		}

		const fenceOpen = /^ {0,3}(`{3,}|~{3,})/.exec(line);
		const fenceMarker = fenceOpen?.[1];
		if (fenceMarker) {
			inFence = true;
			fenceChar = fenceMarker[0] ?? '';
			fenceLen = fenceMarker.length;
			continue;
		}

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

		if (!compiled || !compiled.regexp || !matchRe) continue;
		if (compiled.test && !compiled.test.test(line)) continue;

		const re = matchRe;
		re.lastIndex = 0;
		const matches: ScanMatch[] = [];
		let m: RegExpExecArray | null;
		while ((m = re.exec(line)) !== null) {
			const resolved = resolveMatch(compiled, m);
			if (resolved) {
				matches.push({
					index: resolved.index,
					end: resolved.end,
					matched: resolved.matched,
					entry: resolved.entry,
				});
			}
			if (m[0] === '') re.lastIndex++;
		}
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
