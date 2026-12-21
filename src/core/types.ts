import type { CompiledExclusions, MarkerExclusions } from './exclusions';

export type HighlightStyle = 'realistic' | 'rounded' | 'square' | 'pill';

/** How much of a line/paragraph a marker tints in addition to its keyword. */
export type MarkerScope = 'keyword' | 'line' | 'paragraph';

/** How a marker keyword is matched against note text. */
export type MarkerMatchMode = 'word' | 'contains' | 'line-start';

/**
 * Optional left indicator for lines containing the marker.
 * - `marker`: a short accent bar at the start of the matched line
 * - `line`: a continuous thin left border along the highlighted area
 */
export type MarkerIndicator = 'none' | 'marker' | 'line';

export type MarkerTreeMode = 'heading' | 'type';

/**
 * Non-body Markdown regions a marker skips by default and can opt into.
 * Frontmatter (Obsidian Properties), comments and math are managed/rendered
 * by Obsidian itself, are never highlighted, and are therefore not selectable.
 */
export type MarkerRegion = 'codeBlock' | 'inlineCode';

/** Every region the shared region engine can classify. */
export type TextRegion = 'text' | MarkerRegion | 'frontmatter' | 'comment' | 'math';

/** A single marker entry as persisted in data.json. */
export interface MarkerItem {
	/** Display/identity name, unique across markers (e.g. "Task"). */
	name: string;
	/** One or more literal keywords; matching any of them applies this marker. */
	keywords: string[];
	color: string;
	borderColor: string;
	borderWidth: number;
	style: HighlightStyle;
	radius: number;
	scope: MarkerScope;
	matchMode: MarkerMatchMode;
	/** When true, keywords only match the exact letter case configured. */
	caseSensitive: boolean;
	indicator: MarkerIndicator;
	/** Non-body regions this marker also matches; empty skips them all. */
	matchRegions: MarkerRegion[];
	enabled: boolean;
	preset: boolean;
	/** Normalized lowercase keywords whose missing-symbol warning was dismissed. */
	ignoredKeywordWarnings: string[];
}

/** Precomputed visual hints shared by every view that renders a marker. */
export interface MarkerVisual {
	scope: MarkerScope;
	indicator: MarkerIndicator;
	className: string;
	inlineStyle: string;
}

/** One enabled keyword inside a compiled matcher. */
export interface MatcherEntry {
	/** Normalized keyword that this regex capture group represents. */
	core: string;
	item: MarkerItem;
	/** 1-based match priority: longer keywords come first, then config order. */
	priority: number;
	/** Normalized scope/indicator and prebuilt class/style strings. */
	visual: MarkerVisual;
}

export interface CompiledMatcher {
	/** Case-insensitive keywords (flags `gim`/`im`). */
	regexp: RegExp | null;
	test: RegExp | null;
	/** Case-sensitive keywords (flags `gm`/`m`). */
	caseRegexp: RegExp | null;
	caseTest: RegExp | null;
	/** All enabled unique keyword entries, in priority order. */
	entries: MatcherEntry[];
	/** Entries compiled into `regexp`, matching its capture groups. */
	regexpEntries: MatcherEntry[];
	/** Entries compiled into `caseRegexp`, matching its capture groups. */
	caseEntries: MatcherEntry[];
	/** Whether a `!` immediately before a keyword suppresses that occurrence. */
	suppressWithBang: boolean;
}

export interface MarkerHighlighterSettings {
	items: MarkerItem[];
	treeDismissed: boolean;
	treeMode: MarkerTreeMode;
	treeTypeOrder: string[];
	/** Default preset signature acknowledged in the one-time update notice. */
	presetNoticeSignature: string;
	/** Folder/note exclusion rules for highlighting and Marker Tree statistics. */
	exclusions: MarkerExclusions;
	/** Treat keywords immediately prefixed with `!` (e.g. `!TODO:`) as plain text. */
	suppressWithBang: boolean;
}

/** A marker occurrence found by the line scanner. */
export interface MarkerTreeItem {
	line: number;
	ch: number;
	matched: string;
	summary: string;
	entry: MatcherEntry;
}

export interface MarkerTreeHeadingGroup {
	key: string;
	level: number;
	text: string;
	line: number;
	items: MarkerTreeItem[];
}

export interface MarkerTreeScan {
	groups: MarkerTreeHeadingGroup[];
	total: number;
}

export interface MarkerTreeTypeGroup {
	key: string;
	entry: MatcherEntry;
	items: MarkerTreeItem[];
}

export interface HighlightRuntime {
	compiled: CompiledMatcher;
}

/** Compiled exclusion rules shared by the editor, Reading view, commands and views. */
export interface ExclusionRuntime {
	compiled: CompiledExclusions;
	signature: string;
}
