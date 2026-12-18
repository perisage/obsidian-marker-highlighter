import { normalizeKeyword, normalizeKeywordList } from './markers';
import { normalizeItem } from './style';
import type { MarkerItem } from './types';

export const CONFIG_FORMAT = 'marker-highlighter-config';
export const CONFIG_VERSION = 1;

/** Versioned configuration file written by Export Config. */
export interface ConfigExportFile {
	format: typeof CONFIG_FORMAT;
	version: number;
	exportedAt: string;
	customMarkers: MarkerItem[];
	presets: MarkerItem[];
}

/** Normalized marker lists read from an exported configuration file. */
export interface ImportedConfig {
	customMarkers: MarkerItem[];
	presets: MarkerItem[];
}

export type ConfigImportErrorReason =
	| 'json'
	| 'format'
	| 'version'
	| 'entries';

export type ConfigParseResult =
	| { ok: true; data: ImportedConfig }
	| {
			ok: false;
			reason: ConfigImportErrorReason;
			/** Shown when `reason` is `version`, e.g. a future format version. */
			version?: string;
	  };

export interface ConfigImportRename {
	from: string;
	to: string;
}

export interface ConfigImportDroppedKeyword {
	marker: string;
	keyword: string;
}

/** What an import will change, shown before the user confirms. */
export interface ConfigImportPreview {
	/** Imported markers absent from the current list. */
	added: string[];
	/** Existing markers whose configuration differs from the imported one. */
	overwritten: string[];
	/** Current markers absent from the imported file. */
	removed: string[];
	/** Imported markers whose duplicate names were suffixed to stay unique. */
	renamedMarkers: ConfigImportRename[];
	/** Keywords removed because an earlier marker already owns them. */
	droppedKeywords: ConfigImportDroppedKeyword[];
	/** Imported markers skipped because no keywords were left. */
	skippedMarkers: string[];
	/** Custom or preset order changed while the marker set stayed the same. */
	orderChanged: boolean;
}

export interface ConfigImportPlan {
	items: MarkerItem[];
	preview: ConfigImportPreview;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneForExport(item: MarkerItem, preset: boolean): MarkerItem {
	const clone = normalizeItem(item);
	clone.preset = preset;
	return clone;
}

export function buildConfigExport(
	items: readonly MarkerItem[],
	now: Date = new Date()
): ConfigExportFile {
	return {
		format: CONFIG_FORMAT,
		version: CONFIG_VERSION,
		exportedAt: now.toISOString(),
		customMarkers: items
			.filter((item) => item.preset !== true)
			.map((item) => cloneForExport(item, false)),
		presets: items
			.filter((item) => item.preset === true)
			.map((item) => cloneForExport(item, true)),
	};
}

export function serializeConfig(
	items: readonly MarkerItem[],
	now: Date = new Date()
): string {
	return JSON.stringify(buildConfigExport(items, now), null, 2);
}

function parseEntry(raw: unknown, preset: boolean): MarkerItem | null {
	if (!isRecord(raw)) return null;
	if (!Array.isArray(raw.keywords)) return null;
	for (const keyword of raw.keywords) {
		if (typeof keyword !== 'string') return null;
	}
	if (raw.name !== undefined && typeof raw.name !== 'string') return null;
	const keywords = normalizeKeywordList(raw.keywords);
	if (keywords.length === 0) return null;
	const item = normalizeItem({ ...raw, keywords, preset });
	item.preset = preset;
	return item;
}

function parseEntryList(
	rawList: unknown[],
	preset: boolean
): MarkerItem[] | null {
	const result: MarkerItem[] = [];
	for (const raw of rawList) {
		const item = parseEntry(raw, preset);
		if (!item) return null;
		result.push(item);
	}
	return result;
}

/**
 * Parse and validate an exported configuration file. Returns an error reason
 * instead of throwing so the UI can explain what is wrong without touching
 * the current settings. Optional style fields fall back to template defaults;
 * unknown extra fields are ignored for forward compatibility.
 */
export function parseConfigExport(text: string): ConfigParseResult {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { ok: false, reason: 'json' };
	}
	if (!isRecord(parsed) || parsed.format !== CONFIG_FORMAT) {
		return { ok: false, reason: 'format' };
	}
	if (
		typeof parsed.version !== 'number' ||
		!Number.isInteger(parsed.version)
	) {
		return { ok: false, reason: 'format' };
	}
	if (parsed.version !== CONFIG_VERSION) {
		return {
			ok: false,
			reason: 'version',
			version: String(parsed.version),
		};
	}
	if (!Array.isArray(parsed.customMarkers) || !Array.isArray(parsed.presets)) {
		return { ok: false, reason: 'format' };
	}
	const customMarkers = parseEntryList(parsed.customMarkers, false);
	const presets = parseEntryList(parsed.presets, true);
	if (!customMarkers || !presets) {
		return { ok: false, reason: 'entries' };
	}
	return { ok: true, data: { customMarkers, presets } };
}

function configSignature(item: MarkerItem): string {
	const normalized = normalizeItem(item);
	return JSON.stringify([
		normalized.name,
		normalized.preset === true,
		normalized.keywords,
		normalized.color.toLowerCase(),
		normalized.borderColor.toLowerCase(),
		normalized.borderWidth,
		normalized.style,
		normalized.radius,
		normalized.scope,
		normalized.matchMode,
		normalized.caseSensitive,
		normalized.indicator,
		normalized.matchRegions,
		normalized.enabled,
		[...normalized.ignoredKeywordWarnings].sort(),
	]);
}

interface WorkingEntry {
	item: MarkerItem;
	finalName: string;
}

function sectionOrder(items: readonly MarkerItem[], preset: boolean): string[] {
	return items
		.filter((item) => (item.preset === true) === preset)
		.map((item) => item.name.trim().toLowerCase());
}

function orderChanged(
	current: readonly MarkerItem[],
	next: readonly MarkerItem[],
	preset: boolean
): boolean {
	const left = sectionOrder(current, preset);
	const right = sectionOrder(next, preset);
	if (left.length !== right.length) return true;
	return left.some((name, index) => name !== right[index]);
}

/**
 * Resolve name and keyword conflicts in imported entries and compute the diff
 * against the current markers from one pass, so the confirmation preview can
 * never drift from what applying the import does.
 *
 * - Custom markers claim keywords before built-in presets.
 * - Keywords already claimed by an earlier marker are dropped from later ones;
 *   a marker left without keywords is skipped.
 * - Duplicate marker names (case-insensitive) get ` (2)`, ` (3)` suffixes in
 *   resulting order (built-in presets first, then custom markers).
 * - The resulting marker list replaces the current one: presets first, then
 *   custom markers, preserving their relative order within each section.
 */
export function planConfigImport(
	current: readonly MarkerItem[],
	data: ImportedConfig
): ConfigImportPlan {
	const claimedKeywords = new Set<string>();
	const dropped: Array<{ entry: WorkingEntry; keyword: string }> = [];
	const skipped: WorkingEntry[] = [];

	const prepare = (source: MarkerItem, preset: boolean): WorkingEntry => {
		const item = normalizeItem({ ...source, preset });
		item.preset = preset;
		return { item, finalName: item.name };
	};
	const customs = data.customMarkers.map((item) => prepare(item, false));
	const presets = data.presets.map((item) => prepare(item, true));

	const resolveKeywords = (
		entries: readonly WorkingEntry[],
		target: WorkingEntry[]
	): void => {
		for (const entry of entries) {
			const kept: string[] = [];
			for (const keyword of entry.item.keywords) {
				const key = normalizeKeyword(keyword).toLowerCase();
				if (!key) continue;
				if (claimedKeywords.has(key)) {
					dropped.push({ entry, keyword });
				} else {
					claimedKeywords.add(key);
					kept.push(keyword);
				}
			}
			if (kept.length === 0) {
				skipped.push(entry);
				continue;
			}
			entry.item.keywords = kept;
			const active = new Set(
				kept.map((keyword) => normalizeKeyword(keyword).toLowerCase())
			);
			entry.item.ignoredKeywordWarnings =
				entry.item.ignoredKeywordWarnings.filter((key) =>
					active.has(key)
				);
			target.push(entry);
		}
	};

	const keptCustoms: WorkingEntry[] = [];
	const keptPresets: WorkingEntry[] = [];
	resolveKeywords(customs, keptCustoms);
	resolveKeywords(presets, keptPresets);

	const ordered = [...keptPresets, ...keptCustoms];
	const takenNames = new Set<string>();
	const renamedMarkers: ConfigImportRename[] = [];
	for (const entry of ordered) {
		const base = entry.item.name || 'Marker';
		let next = base;
		let suffix = 2;
		while (takenNames.has(next.toLowerCase())) {
			next = `${base} (${suffix})`;
			suffix++;
		}
		takenNames.add(next.toLowerCase());
		entry.finalName = next;
		if (next !== base) {
			renamedMarkers.push({ from: base, to: next });
			entry.item.name = next;
		}
	}

	const items = ordered.map((entry) => entry.item);
	const preview: ConfigImportPreview = {
		added: [],
		overwritten: [],
		removed: [],
		renamedMarkers,
		droppedKeywords: dropped.map(({ entry, keyword }) => ({
			marker: entry.finalName,
			keyword,
		})),
		skippedMarkers: skipped.map((entry) => entry.finalName),
		orderChanged: false,
	};

	const currentByName = new Map<string, MarkerItem>();
	for (const item of current) {
		const key = item.name.trim().toLowerCase();
		if (key && !currentByName.has(key)) currentByName.set(key, item);
	}
	const importedNames = new Set(
		items.map((item) => item.name.trim().toLowerCase())
	);
	for (const item of items) {
		const existing = currentByName.get(item.name.trim().toLowerCase());
		if (!existing) {
			preview.added.push(item.name);
		} else if (
			configSignature(existing) !== configSignature(item)
		) {
			preview.overwritten.push(item.name);
		}
	}
	for (const item of current) {
		if (!importedNames.has(item.name.trim().toLowerCase())) {
			preview.removed.push(item.name);
		}
	}
	if (preview.added.length === 0 && preview.removed.length === 0) {
		preview.orderChanged =
			orderChanged(current, items, false) ||
			orderChanged(current, items, true);
	}

	return { items, preview };
}

/** True when applying the import (or resolving its conflicts) has any effect. */
export function previewHasChanges(preview: ConfigImportPreview): boolean {
	return (
		preview.added.length > 0 ||
		preview.overwritten.length > 0 ||
		preview.removed.length > 0 ||
		preview.renamedMarkers.length > 0 ||
		preview.droppedKeywords.length > 0 ||
		preview.skippedMarkers.length > 0 ||
		preview.orderChanged
	);
}
