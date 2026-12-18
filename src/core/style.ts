import {
	DEFAULT_RADIUS,
	MARKER_INDICATORS,
	MARKER_MATCH_MODES,
	MARKER_REGIONS,
	MARKER_SCOPES,
	MAX_RADIUS,
	MIN_RADIUS,
	STYLES_WITH_RADIUS,
	STYLE_PRESETS,
} from './constants';
import {
	deriveMarkerName,
	keywordsHaveLetterCase,
	normalizeKeywordList,
} from './markers';
import type {
	HighlightStyle,
	MarkerIndicator,
	MarkerItem,
	MarkerMatchMode,
	MarkerRegion,
	MarkerScope,
	MarkerVisual,
} from './types';

export function normalizeStyle(style: unknown): HighlightStyle {
	return typeof style === 'string' && (STYLE_PRESETS as readonly string[]).includes(style)
		? (style as HighlightStyle)
		: 'realistic';
}

export function normalizeScope(value: unknown): MarkerScope {
	return typeof value === 'string' &&
		(MARKER_SCOPES as readonly string[]).includes(value)
		? (value as MarkerScope)
		: 'keyword';
}

export function normalizeMatchMode(value: unknown): MarkerMatchMode {
	return typeof value === 'string' &&
		(MARKER_MATCH_MODES as readonly string[]).includes(value)
		? (value as MarkerMatchMode)
		: 'word';
}

export function normalizeIndicator(value: unknown): MarkerIndicator {
	return typeof value === 'string' &&
		(MARKER_INDICATORS as readonly string[]).includes(value)
		? (value as MarkerIndicator)
		: 'none';
}

export function normalizeMatchRegions(value: unknown): MarkerRegion[] {
	if (!Array.isArray(value)) return [];
	const selected = new Set<string>();
	for (const entry of value) {
		if (
			typeof entry === 'string' &&
			(MARKER_REGIONS as readonly string[]).includes(entry)
		) {
			selected.add(entry);
		}
	}
	return MARKER_REGIONS.filter((region) => selected.has(region));
}

export function clampBorderWidth(value: unknown): number {
	const n = Number(value);
	if (!Number.isFinite(n)) return 0;
	return Math.max(0, Math.min(8, n));
}

export function supportsCustomRadius(style: unknown): boolean {
	return STYLES_WITH_RADIUS.includes(normalizeStyle(style));
}

export function defaultRadiusFor(style: unknown): number {
	return DEFAULT_RADIUS[normalizeStyle(style)] ?? 8;
}

export function clampRadius(value: unknown, fallback: number): number {
	const n = Number(value);
	if (!Number.isFinite(n)) return fallback;
	return Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, n));
}

export function isValidHex(value: unknown): value is string {
	return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function normalizeItem(raw: unknown): MarkerItem {
	const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const style = normalizeStyle(item.style);
	// Minimal legacy schema conversion for released 1.14.x data.json entries:
	// single `keyword` becomes `keywords: [keyword]`, boolean
	// `ignoreKeywordWarning` becomes the `ignoredKeywordWarnings` list, and a
	// missing `name` is derived by stripping trailing colons.
	const rawKeywords = Array.isArray(item.keywords)
		? item.keywords
		: typeof item.keyword === 'string'
			? [item.keyword]
			: [];
	const keywords = normalizeKeywordList(rawKeywords);
	const explicitName = typeof item.name === 'string' ? item.name.trim() : '';
	const name = explicitName || deriveMarkerName(keywords);
	const rawIgnored = Array.isArray(item.ignoredKeywordWarnings)
		? item.ignoredKeywordWarnings
		: item.ignoreKeywordWarning === true && keywords[0]
			? [keywords[0]]
			: [];
	const ignoredKeywordWarnings = normalizeKeywordList(rawIgnored).map((keyword) =>
		keyword.toLowerCase()
	);
	return {
		name,
		keywords,
		color: isValidHex(item.color) ? item.color : '#b1ffff',
		borderColor: isValidHex(item.borderColor) ? item.borderColor : '#000000',
		borderWidth: clampBorderWidth(item.borderWidth),
		style,
		radius: clampRadius(item.radius, defaultRadiusFor(style)),
		scope: normalizeScope(item.scope),
		matchMode: normalizeMatchMode(item.matchMode),
		// Case sensitivity is meaningless without cased letters in the
		// keywords (e.g. Chinese-only keywords), so normalize it away.
		caseSensitive:
			item.caseSensitive === true && keywordsHaveLetterCase(keywords),
		indicator: normalizeIndicator(item.indicator),
		matchRegions: normalizeMatchRegions(item.matchRegions),
		enabled: item.enabled !== false,
		preset: item.preset === true,
		ignoredKeywordWarnings,
	};
}

// Pick a readable dark/light text color for the chosen background.
export function contrastText(hex: string): string {
	const m = /^#?([0-9a-fA-F]{6})$/.exec(hex || '');
	if (!m || !m[1]) return '#141414';
	const n = parseInt(m[1], 16);
	const r = (n >> 16) & 255;
	const g = (n >> 8) & 255;
	const b = n & 255;
	const yiq = (r * 299 + g * 587 + b * 114) / 1000;
	return yiq > 110 ? '#141414' : '#f7f7f7';
}

export function buildInlineStyle(
	item: Pick<MarkerItem, 'color' | 'borderColor' | 'borderWidth' | 'radius' | 'style'>
): string {
	return [
		`--cc-bg:${item.color}`,
		`--cc-fg:${contrastText(item.color)}`,
		`--cc-border-color:${item.borderColor}`,
		`--cc-border-width:${clampBorderWidth(item.borderWidth)}px`,
		`--cc-radius:${clampRadius(item.radius, defaultRadiusFor(item.style))}px`,
	].join(';');
}

export function tagClasses(item: Pick<MarkerItem, 'style'>): string {
	return `cc-tag cc-style-${normalizeStyle(item.style)}`;
}

/** Compute normalized scope/indicator plus class/style strings once per marker. */
export function buildMarkerVisual(item: MarkerItem): MarkerVisual {
	return {
		scope: normalizeScope(item.scope),
		indicator: normalizeIndicator(item.indicator),
		className: tagClasses(item),
		inlineStyle: buildInlineStyle(item),
	};
}
