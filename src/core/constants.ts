import type { HighlightStyle } from './types';

/** Right-sidebar view type for the Marker Tree pane. */
export const VIEW_TYPE_MARKER_TREE = 'marker-highlighter-tree';

// Tree/check icon from Gruntfuggly/todo-tree (MIT, Copyright (c) Nigel Scott),
// recolored with currentColor so it follows the Obsidian theme.
// Obsidian wraps custom icons in an outer <svg viewBox="0 0 100 100">, so the
// inner <svg> must fill 100x100 and map the original 24x24 artwork into it.
export const MARKER_TREE_ICON_ID = 'marker-highlighter-tree';
export const MARKER_TREE_ICON_SVG = `<svg x="0" y="0" width="100" height="100" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M10.5268 1.22702C9.9895 1.4678 9.2269 2.20732 8.91492 2.79206C8.75894 3.08443 8.58562 3.13603 7.61503 3.08443C6.28048 3.01564 5.50054 3.30801 4.72061 4.18512C4.02733 4.97624 3.76736 6.00813 3.99267 7.00563L4.18332 7.77955L3.35139 8.50188C1.27156 10.3077 1.65287 13.541 4.07933 14.6589C4.56462 14.8996 5.10191 15.0888 5.27523 15.0888C5.43122 15.0888 5.70853 15.364 5.89918 15.6907C6.48846 16.671 8.30831 17.1354 9.48688 16.6023C10.0068 16.3615 10.1455 16.4991 10.4401 17.4794C10.6654 18.3221 10.2321 20.3859 9.50421 21.8305L8.91492 23H12.0347C14.4611 23 15 23 15 23L14.41 21.8305C13.68 20.39 13.6292 19.6979 13.4732 18.4253C13.3865 17.5998 13.4212 17.2386 13.6292 16.8258C13.9065 16.2927 13.9238 16.2927 14.4265 16.5507C15.605 17.1526 17.4769 16.7054 18.1008 15.6907C18.2915 15.364 18.5688 15.0888 18.7248 15.0888C18.8981 15.0888 19.4354 14.8996 19.9207 14.6589C22.3471 13.541 22.7284 10.3077 20.6486 8.50188L19.8167 7.77955L20.0073 7.00563C20.2326 6.00813 19.9727 4.97624 19.2794 4.18512C18.4995 3.30801 17.7195 3.01564 16.4023 3.08443C15.3277 3.13603 15.2757 3.11883 14.9638 2.62008C14.5478 1.93215 13.9238 1.39901 13.3346 1.17543C12.6586 0.917456 11.1507 0.951852 10.5268 1.22702Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="bevel"/>
<path d="M7 9.5L10.5 13L16.5 7" fill="none" stroke="currentColor" stroke-width="1.6"/>
</svg>`;

export const STYLE_PRESETS: readonly HighlightStyle[] = [
	'realistic',
	'rounded',
	'square',
	'pill',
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
export const PRESET_SEED_VERSION = 3;
