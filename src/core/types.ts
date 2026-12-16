export type HighlightStyle = 'realistic' | 'rounded' | 'square' | 'pill';

export type MarkerTreeMode = 'heading' | 'type';

/** A single highlighter entry as persisted in data.json. */
export interface MarkerItem {
	keyword: string;
	color: string;
	borderColor: string;
	borderWidth: number;
	style: HighlightStyle;
	radius: number;
	enabled: boolean;
	preset: boolean;
	ignoreKeywordWarning: boolean;
}

/** One enabled keyword inside a compiled matcher. */
export interface MatcherEntry {
	core: string;
	item: MarkerItem;
}

export interface CompiledMatcher {
	regexp: RegExp | null;
	test: RegExp | null;
	entries: MatcherEntry[];
}

export interface MarkerHighlighterSettings {
	items: MarkerItem[];
	treeDismissed: boolean;
	treeMode: MarkerTreeMode;
	treeTypeOrder: string[];
	presetSeedVersion: number;
}

/** A marker occurrence found by the line scanner. */
export interface MarkerTreeItem {
	line: number;
	ch: number;
	matched: string;
	rest: string;
	summary: string;
	entry: MatcherEntry;
	fullLine: string;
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
