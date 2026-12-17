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

// Restore every built-in preset to its default name, keywords, look and
// enabled state while keeping all custom markers (in their existing order)
// untouched. Keywords already owned by a custom marker are omitted from the
// restored presets so resetting never creates duplicate keywords across
// markers; a preset whose keywords are all owned by custom markers is skipped.
export function resetBuiltinPresets(items: MarkerItem[]): MarkerItem[] {
	const customItems = items.filter((item) => item.preset !== true);
	const customKeywords = new Set<string>();
	for (const item of customItems) {
		for (const keyword of item.keywords) {
			const key = normalizeKeyword(keyword).toLowerCase();
			if (key) customKeywords.add(key);
		}
	}
	const presets: MarkerItem[] = [];
	for (const preset of defaultItems()) {
		const keywords = preset.keywords.filter(
			(keyword) => !customKeywords.has(normalizeKeyword(keyword).toLowerCase())
		);
		if (keywords.length === 0) continue;
		presets.push(
			keywords.length === preset.keywords.length
				? preset
				: normalizeItem({ ...preset, keywords })
		);
	}
	return [...presets, ...customItems];
}
