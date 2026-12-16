import { normalizeKeyword } from './keyword';
import { clampBorderWidth, normalizeItem, normalizeStyle } from './style';
import type { HighlightStyle, MarkerItem } from './types';

interface PresetSeed {
	keyword: string;
	color: string;
	borderColor: string;
	borderWidth: number;
	style: HighlightStyle;
	radius?: number;
	enabled: boolean;
}

// Built-in presets. Colors and shapes are chosen to match each keyword's
// meaning while keeping readable contrast:
//   TODO      cyan · realistic    — default task (kept identical to the
//                                   requested `<mark style="background:#b1ffff">` look)
//   FIXME     pink · realistic    — known defect to fix (outlined to stand out)
//   WIP       deep red · pill     — work-in-progress status capsule (light text)
//   BUG       rose · square       — hard alert, must-fix defect
//   Q&A       violet · pill       — question / answer exchange
//   NOTE      blue · rounded      — neutral informational remark
//   REVIEW    amber · rounded     — needs further review
//   DEPRECATED grey · square      — archived / superseded (light text)
//   PROGRESS  teal · pill         — ongoing progress
//   WARN      orange · realistic  — warning / caution
//   TEST      lime · pill         — test-related content / cases
const DEFAULT_PRESET_SEEDS: PresetSeed[] = [
	{
		keyword: 'TODO:',
		color: '#b1ffff',
		borderColor: '#51b6b6',
		borderWidth: 0,
		style: 'realistic',
		enabled: true,
	},
	{
		keyword: 'FIXME:',
		color: '#fdbfff',
		borderColor: '#b357b0',
		borderWidth: 1,
		style: 'realistic',
		enabled: true,
	},
	{
		keyword: 'WIP:',
		color: '#c93b3b',
		borderColor: '#8f2424',
		borderWidth: 1,
		style: 'pill',
		radius: 999,
		enabled: true,
	},
	{
		keyword: 'BUG:',
		color: '#ffb3b3',
		borderColor: '#c53030',
		borderWidth: 1.5,
		style: 'square',
		enabled: true,
	},
	{
		keyword: 'Q&A:',
		color: '#d9c8ff',
		borderColor: '#7658c9',
		borderWidth: 1,
		style: 'pill',
		radius: 999,
		enabled: true,
	},
	{
		keyword: 'NOTE:',
		color: '#bcd9ff',
		borderColor: '#4f86c6',
		borderWidth: 1,
		style: 'rounded',
		radius: 6,
		enabled: true,
	},
	{
		keyword: 'REVIEW:',
		color: '#ffe58a',
		borderColor: '#c79a1f',
		borderWidth: 1.5,
		style: 'rounded',
		radius: 8,
		enabled: true,
	},
	{
		keyword: 'DEPRECATED:',
		color: '#6b6b6b',
		borderColor: '#4a4a4a',
		borderWidth: 1,
		style: 'square',
		enabled: true,
	},
	{
		keyword: 'PROGRESS:',
		color: '#9be7d8',
		borderColor: '#1f9d87',
		borderWidth: 1,
		style: 'pill',
		radius: 999,
		enabled: true,
	},
	{
		keyword: 'WARN:',
		color: '#ffd0a6',
		borderColor: '#d97706',
		borderWidth: 1.5,
		style: 'realistic',
		enabled: true,
	},
	{
		keyword: 'TEST:',
		color: '#e0f78f',
		borderColor: '#8ba31e',
		borderWidth: 1,
		style: 'pill',
		radius: 999,
		enabled: true,
	},
];

export function defaultItems(): MarkerItem[] {
	return DEFAULT_PRESET_SEEDS.map((seed) => normalizeItem({ ...seed, preset: true }));
}

// Restore every built-in preset to its default look while keeping all custom
// markers (in their existing order) untouched.
export function resetBuiltinPresets(items: MarkerItem[]): MarkerItem[] {
	const customItems = items.filter((item) => item.preset !== true);
	return [...defaultItems(), ...customItems];
}

interface LegacyPresetStyle {
	color: string;
	borderColor: string;
	borderWidth: number;
	style: HighlightStyle;
}

// Previous built-in look for presets whose style was later refined. Existing
// items that still exactly match these values (i.e. were never customised by
// the user) are upgraded to the new preset styling during seeding.
const LEGACY_PRESET_STYLES: Record<string, LegacyPresetStyle> = {
	'FIXME:': {
		color: '#fdbfff',
		borderColor: '#b070b4',
		borderWidth: 0,
		style: 'realistic',
	},
	'WIP:': {
		color: '#f24b4b',
		borderColor: '#9e2d2d',
		borderWidth: 0,
		style: 'realistic',
	},
};

// Used to classify legacy data.json entries (saved before the `preset` flag
// existed) as built-in presets or custom markers, and to keep the two
// groups separate in the settings panel.
export const BUILTIN_PRESET_KEY_SET = new Set(
	defaultItems().map((item) => normalizeKeyword(item.keyword).toLowerCase())
);

// Retired built-in presets that are removed from existing installations during
// preset migration so they do not linger after the seed list is updated.
export const REMOVED_PRESET_KEYWORDS = new Set(['perisage:']);

// One-time migration for existing installs: remove retired presets, then append
// any built-in preset whose keyword is not already configured (matched
// case-insensitively), keeping all user customisations and custom items
// untouched. Built-in items that still have their untouched legacy styling are
// upgraded to the refined preset look.
export function mergeBuiltinPresets(items: MarkerItem[]): {
	items: MarkerItem[];
	changed: boolean;
} {
	const presets = defaultItems();
	const presetByKey = new Map(
		presets.map((preset) => [normalizeKeyword(preset.keyword).toLowerCase(), preset])
	);
	const matchesLegacyStyle = (item: MarkerItem, legacy: LegacyPresetStyle): boolean =>
		item.color.toLowerCase() === legacy.color.toLowerCase() &&
		item.borderColor.toLowerCase() === legacy.borderColor.toLowerCase() &&
		clampBorderWidth(item.borderWidth) === clampBorderWidth(legacy.borderWidth) &&
		normalizeStyle(item.style) === legacy.style;

	let changed = false;
	const kept: MarkerItem[] = [];
	for (const item of items) {
		const key = normalizeKeyword(item.keyword).toLowerCase();
		if (item.preset === true && REMOVED_PRESET_KEYWORDS.has(key)) {
			changed = true;
			continue;
		}
		kept.push(item);
	}
	const merged = kept.map((item) => {
		const key = normalizeKeyword(item.keyword).toLowerCase();
		const preset = presetByKey.get(key);
		const legacyEntry = Object.entries(LEGACY_PRESET_STYLES).find(
			([legacyKey]) => normalizeKeyword(legacyKey).toLowerCase() === key
		);
		if (preset && legacyEntry && matchesLegacyStyle(item, legacyEntry[1])) {
			changed = true;
			return normalizeItem({ ...preset, enabled: item.enabled });
		}
		return item;
	});

	const seen = new Set(
		merged
			.map((item) => normalizeKeyword(item.keyword).toLowerCase())
			.filter(Boolean)
	);
	for (const preset of presets) {
		const key = normalizeKeyword(preset.keyword).toLowerCase();
		if (!key || seen.has(key)) continue;
		seen.add(key);
		merged.push(normalizeItem(preset));
		changed = true;
	}
	return { items: merged, changed };
}
