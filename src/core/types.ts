export type HighlightStyle = 'realistic' | 'rounded' | 'square' | 'pill';

export type TodoTreeMode = 'heading' | 'type';

/** A single highlighter entry as persisted in data.json. */
export interface TodoItem {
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
	item: TodoItem;
}

export interface CompiledMatcher {
	regexp: RegExp | null;
	test: RegExp | null;
	entries: MatcherEntry[];
}

export interface MarkerHighlighterSettings {
	items: TodoItem[];
	treeDismissed: boolean;
	treeMode: TodoTreeMode;
	treeTypeOrder: string[];
	presetSeedVersion: number;
}

/** A todo occurrence found by the line scanner. */
export interface TodoTreeItem {
	line: number;
	ch: number;
	matched: string;
	rest: string;
	summary: string;
	entry: MatcherEntry;
	fullLine: string;
}

export interface TodoTreeHeadingGroup {
	key: string;
	level: number;
	text: string;
	line: number;
	items: TodoTreeItem[];
}

export interface TodoTreeScan {
	groups: TodoTreeHeadingGroup[];
	total: number;
}

export interface TodoTreeTypeGroup {
	key: string;
	entry: MatcherEntry;
	items: TodoTreeItem[];
}

export interface HighlightRuntime {
	compiled: CompiledMatcher;
}
