import type {
	HighlightStyle,
	MarkerIndicator,
	MarkerMatchMode,
	MarkerScope,
} from './types';

/** Right-sidebar view type for the Marker Tree pane. */
export const VIEW_TYPE_MARKER_TREE = 'marker-highlighter-tree';

// Built-in Lucide highlighter pen icon used for the Marker Tree view, ribbon
// button and the "Group by marker type" mode toggle.
export const MARKER_TREE_ICON = 'highlighter';

export const STYLE_PRESETS: readonly HighlightStyle[] = [
	'realistic',
	'rounded',
	'square',
	'pill',
];

export const MARKER_SCOPES: readonly MarkerScope[] = [
	'keyword',
	'line',
	'paragraph',
];

export const MARKER_MATCH_MODES: readonly MarkerMatchMode[] = [
	'word',
	'contains',
	'line-start',
];

export const MARKER_INDICATORS: readonly MarkerIndicator[] = [
	'none',
	'marker',
	'line',
];

// Styles whose corner radius is user-configurable. Realistic and square keep
// their fixed, signature corner shapes so no radius field is shown for them.
export const STYLES_WITH_RADIUS: readonly HighlightStyle[] = ['rounded', 'pill'];

// Default radius (px) for the styles that expose the radius option.
export const DEFAULT_RADIUS: Partial<Record<HighlightStyle, number>> = {
	rounded: 8,
	pill: 999,
};
export const MIN_RADIUS = 0;
export const MAX_RADIUS = 999;

// Built-in preset swatches offered by the color picker popover. Displayed as
// compact squares (8 per row) so many commonly useful pastel, vivid and deep
// highlight colors are available at a glance.
export const COLOR_PALETTE: readonly string[] = [
	// Cool pastels & blues
	'#b1ffff',
	'#a9d6ff',
	'#bcd9ff',
	'#7fe3ff',
	'#6cc7ff',
	'#8fa8ff',
	'#d9c8ff',
	'#d7c4ff',
	// Purples, pinks & soft reds
	'#e6d4ff',
	'#b18cff',
	'#d48cff',
	'#fdbfff',
	'#ffd6e7',
	'#ff8fb8',
	'#ffb3b3',
	'#ffd0d0',
	// Reds, oranges & amber
	'#ff7a7a',
	'#c93b3b',
	'#ff9f80',
	'#ffc2a1',
	'#ffd0a6',
	'#ffb347',
	'#ffc94d',
	'#ffe58a',
	// Yellows, limes & greens
	'#fff3a3',
	'#f7d9b0',
	'#e0f78f',
	'#b8d94a',
	'#c9f2a1',
	'#5bc98b',
	'#b7f0c2',
	'#b1f2d0',
	// Teals, blue-greys & neutrals
	'#9be7d8',
	'#a8e6e0',
	'#4dd0c1',
	'#5f7fa8',
	'#8a8aa3',
	'#d5d5d5',
	'#e8dccb',
	'#6b6b6b',
];

// Bumping this seeds newly introduced built-in presets into an existing
// data.json once, without touching the user's customised items or deletions.
export const PRESET_SEED_VERSION = 4;
