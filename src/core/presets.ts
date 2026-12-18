import { normalizeKeyword } from './markers';
import { normalizeItem } from './style';
import type { HighlightStyle, MarkerItem } from './types';

interface PresetSeed {
	name: string;
	keywords: string[];
	color: string;
	borderColor: string;
	borderWidth: number;
	style: HighlightStyle;
	radius?: number;
	enabled: boolean;
}

// Built-in presets, in canonical order. Colors and shapes match each marker's
// meaning while keeping readable contrast; red is reserved for defects and
// warnings, and teal marks in-progress work:
//   TASK       cyan · realistic    — default task (TODO: / TBD: / TASK:)
//   WIP        teal · pill         — work in progress (WIP: / PROGRESS: / DEBUG:)
//   FIXME      pink · realistic    — known defect to fix (outlined to stand out)
//   HACK       sand · square       — workaround / technical debt (HACK: / XXX:)
//   BUG        rose · square       — hard alert, must-fix defect (BUG:)
//   REVIEW     amber · rounded     — needs further review (REVIEW:)
//   TEST       lime · pill         — test-related content / cases (TEST:)
//   NOTE       blue · rounded      — neutral informational remark
//                                   (NOTE: / INFO: / TIP:)
//   QUESTION   violet · pill       — question / answer exchange
//                                   (Q&A: / QUESTION:)
//   WARN       orange · realistic  — warning / caution
//                                   (WARN: / WARNING: / CAUTION:)
//   DEPRECATED grey · square       — archived / superseded (light text)
const DEFAULT_PRESET_SEEDS: PresetSeed[] = [
	{
		name: 'TASK',
		keywords: ['TODO:', 'TBD:', 'TASK:'],
		color: '#b1ffff',
		borderColor: '#51b6b6',
		borderWidth: 0,
		style: 'realistic',
		enabled: true,
	},
	{
		name: 'WIP',
		keywords: ['WIP:', 'PROGRESS:', 'DEBUG:'],
		color: '#9be7d8',
		borderColor: '#2a9d8f',
		borderWidth: 1,
		style: 'pill',
		radius: 999,
		enabled: true,
	},
	{
		name: 'FIXME',
		keywords: ['FIXME:'],
		color: '#fdbfff',
		borderColor: '#b357b0',
		borderWidth: 1,
		style: 'realistic',
		enabled: true,
	},
	{
		name: 'HACK',
		keywords: ['HACK:', 'XXX:'],
		color: '#e8dccb',
		borderColor: '#9a7b52',
		borderWidth: 1,
		style: 'square',
		enabled: true,
	},
	{
		name: 'BUG',
		keywords: ['BUG:'],
		color: '#ffb3b3',
		borderColor: '#c53030',
		borderWidth: 1.5,
		style: 'square',
		enabled: true,
	},
	{
		name: 'REVIEW',
		keywords: ['REVIEW:'],
		color: '#ffe58a',
		borderColor: '#c79a1f',
		borderWidth: 1.5,
		style: 'rounded',
		radius: 8,
		enabled: true,
	},
	{
		name: 'TEST',
		keywords: ['TEST:'],
		color: '#e0f78f',
		borderColor: '#8ba31e',
		borderWidth: 1,
		style: 'pill',
		radius: 999,
		enabled: true,
	},
	{
		name: 'NOTE',
		keywords: ['NOTE:', 'INFO:', 'TIP:'],
		color: '#bcd9ff',
		borderColor: '#4f86c6',
		borderWidth: 1,
		style: 'rounded',
		radius: 6,
		enabled: true,
	},
	{
		name: 'QUESTION',
		keywords: ['Q&A:', 'QUESTION:'],
		color: '#d9c8ff',
		borderColor: '#7658c9',
		borderWidth: 1,
		style: 'pill',
		radius: 999,
		enabled: true,
	},
	{
		name: 'WARN',
		keywords: ['WARN:', 'WARNING:', 'CAUTION:'],
		color: '#ffd0a6',
		borderColor: '#d97706',
		borderWidth: 1.5,
		style: 'realistic',
		enabled: true,
	},
	{
		name: 'DEPRECATED',
		keywords: ['DEPRECATED:'],
		color: '#6b6b6b',
		borderColor: '#4a4a4a',
		borderWidth: 1,
		style: 'square',
		enabled: true,
	},
];

export function defaultItems(): MarkerItem[] {
	return DEFAULT_PRESET_SEEDS.map((seed) =>
		normalizeItem({
			...seed,
			preset: true,
		})
	);
}

export interface PresetResetKeywordDrop {
	preset: string;
	keyword: string;
}

/** What `Reset to Defaults` will change, shown before the user confirms. */
export interface PresetResetPreview {
	/** Existing presets whose configuration differs from the restored state. */
	modifiedPresets: string[];
	/** Existing presets that will disappear (renamed entries, skipped presets). */
	removedPresets: string[];
	/** Default presets missing from the current list that will be restored. */
	restoredPresets: string[];
	/** Default preset keywords omitted because a custom marker owns them. */
	droppedKeywords: PresetResetKeywordDrop[];
	/** Default presets skipped because all their keywords are custom-owned. */
	skippedPresets: string[];
	/** Custom markers kept unchanged, in their current order. */
	keptCustomMarkers: string[];
}

export interface PresetResetPlan {
	items: MarkerItem[];
	preview: PresetResetPreview;
}

function markerKey(name: string): string {
	return normalizeKeyword(name).toLowerCase();
}

function markerName(item: MarkerItem): string {
	return (
		normalizeKeyword(item.name) ||
		normalizeKeyword(item.keywords[0] ?? '')
	);
}

function presetConfigSignature(raw: MarkerItem): string {
	const item = normalizeItem(raw);
	return JSON.stringify([
		item.name,
		item.keywords,
		item.color.toLowerCase(),
		item.borderColor.toLowerCase(),
		item.borderWidth,
		item.style,
		item.radius,
		item.scope,
		item.matchMode,
		item.caseSensitive,
		item.indicator,
		item.matchRegions,
		item.enabled,
		[...item.ignoredKeywordWarnings].sort(),
	]);
}

// Compute both the reset result and its user-facing impact from one pass so
// the confirmation preview can never drift from what applying the reset does.
// Built-in presets are restored to their default name, keywords, look and
// enabled state; custom markers keep their order untouched. Keywords already
// owned by a custom marker are omitted from restored presets, and a preset
// whose keywords are all custom-owned is skipped.
export function planBuiltinPresetReset(items: MarkerItem[]): PresetResetPlan {
	const customItems = items.filter((item) => item.preset !== true);
	const customKeywords = new Set<string>();
	for (const item of customItems) {
		for (const keyword of item.keywords) {
			const key = normalizeKeyword(keyword).toLowerCase();
			if (key) customKeywords.add(key);
		}
	}

	const currentPresets = new Map<string, MarkerItem>();
	for (const item of items) {
		if (item.preset !== true) continue;
		const key = markerKey(item.name);
		if (!currentPresets.has(key)) currentPresets.set(key, item);
	}

	const preview: PresetResetPreview = {
		modifiedPresets: [],
		removedPresets: [],
		restoredPresets: [],
		droppedKeywords: [],
		skippedPresets: [],
		keptCustomMarkers: customItems.map(markerName),
	};
	const restoredPresets: MarkerItem[] = [];
	const restoredByKey = new Map<string, MarkerItem>();

	for (const preset of defaultItems()) {
		const keywords: string[] = [];
		for (const keyword of preset.keywords) {
			if (customKeywords.has(normalizeKeyword(keyword).toLowerCase())) {
				preview.droppedKeywords.push({
					preset: preset.name,
					keyword,
				});
			} else {
				keywords.push(keyword);
			}
		}
		if (keywords.length === 0) {
			preview.skippedPresets.push(preset.name);
			continue;
		}
		const nextPreset =
			keywords.length === preset.keywords.length
				? preset
				: normalizeItem({ ...preset, keywords });
		restoredPresets.push(nextPreset);
		restoredByKey.set(markerKey(nextPreset.name), nextPreset);
	}

	for (const [key, current] of currentPresets) {
		const restored = restoredByKey.get(key);
		if (!restored) {
			preview.removedPresets.push(current.name);
		} else if (
			presetConfigSignature(current) !== presetConfigSignature(restored)
		) {
			preview.modifiedPresets.push(current.name);
		}
	}
	for (const [key, restored] of restoredByKey) {
		if (!currentPresets.has(key)) {
			preview.restoredPresets.push(restored.name);
		}
	}

	return {
		items: [...restoredPresets, ...customItems],
		preview,
	};
}

export function previewBuiltinPresetReset(
	items: MarkerItem[]
): PresetResetPreview {
	return planBuiltinPresetReset(items).preview;
}

export function resetBuiltinPresets(items: MarkerItem[]): MarkerItem[] {
	return planBuiltinPresetReset(items).items;
}

// Stable fingerprint of the bundled default preset set. It is stored after the
// user dismisses the preset-update notice so the same defaults never prompt
// again, while a future change to the defaults produces a new signature.
export function defaultPresetSignature(): string {
	const source = defaultItems()
		.map((item) => presetConfigSignature(item))
		.join('|');
	let hash = 5381;
	for (let i = 0; i < source.length; i++) {
		hash = ((hash << 5) + hash + source.charCodeAt(i)) >>> 0;
	}
	return hash.toString(36);
}

/** True when the saved preset entries differ from the bundled defaults. */
export function presetsDifferFromDefaults(items: MarkerItem[]): boolean {
	const saved = new Map<string, MarkerItem>();
	for (const item of items) {
		if (item.preset !== true) continue;
		const key = markerKey(item.name);
		if (!saved.has(key)) saved.set(key, item);
	}
	const defaults = defaultItems();
	if (saved.size !== defaults.length) return true;
	for (const preset of defaults) {
		const current = saved.get(markerKey(preset.name));
		if (!current) return true;
		if (presetConfigSignature(current) !== presetConfigSignature(preset)) {
			return true;
		}
	}
	return false;
}

/** Show the one-time preset update notice until the current defaults are acknowledged. */
export function shouldShowPresetUpdateNotice(
	items: MarkerItem[],
	acknowledgedSignature: string | null | undefined
): boolean {
	if (acknowledgedSignature === defaultPresetSignature()) return false;
	return presetsDifferFromDefaults(items);
}
