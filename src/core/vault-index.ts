import {
	compareMarkerTypeEntries,
	markerTypeKey,
} from './grouping';
import { markerItemMatchesQuery, normalizeTreeFilterQuery } from './tree-filter';
import type {
	CompiledMatcher,
	MarkerTreeItem,
	MarkerTreeScan,
} from './types';

/** One cached vault note: its scan result under a specific matcher. */
export interface VaultMarkerEntry {
	path: string;
	compiled: CompiledMatcher;
	scan: MarkerTreeScan;
	tags: string[];
}

/**
 * Vault-wide filter state. `null` (or an empty string for `folder`) means
 * "all"; a folder value selects that folder and all of its descendants.
 */
export interface VaultFilter {
	query?: string | null;
	typeKey?: string | null;
	folder?: string | null;
	tag?: string | null;
}

export interface VaultFilteredFile {
	path: string;
	basename: string;
	folder: string;
	tags: string[];
	items: MarkerTreeItem[];
}

export interface VaultFilterResult {
	files: VaultFilteredFile[];
	/** Total matching markers across files. */
	total: number;
	fileCount: number;
}

export interface VaultFacetType {
	key: string;
	name: string;
}

export interface VaultFacets {
	types: VaultFacetType[];
	folders: string[];
	tags: string[];
}

export function folderOfPath(path: string): string {
	const index = path.lastIndexOf('/');
	return index < 0 ? '' : path.slice(0, index);
}

/** First-level folder of a note's path; empty for notes at the vault root. */
export function topLevelFolderOfPath(path: string): string {
	const folder = folderOfPath(path);
	if (!folder) return '';
	const index = folder.indexOf('/');
	return index < 0 ? folder : folder.slice(0, index);
}

export function basenameOfPath(path: string): string {
	const index = path.lastIndexOf('/');
	return index < 0 ? path : path.slice(index + 1);
}

/** Normalize a tag to lower case without its leading `#`. */
export function normalizeVaultTag(tag: unknown): string {
	const text = typeof tag === 'string' ? tag : '';
	return text.trim().replace(/^#+/, '').toLowerCase();
}

/** Normalize, deduplicate and sort a note's tags. */
export function normalizeVaultTags(
	tags: readonly string[] | null | undefined
): string[] {
	const unique = new Set<string>();
	for (const tag of Array.isArray(tags) ? tags : []) {
		const normalized = normalizeVaultTag(tag);
		if (normalized) unique.add(normalized);
	}
	return Array.from(unique).sort((a, b) => a.localeCompare(b));
}

function vaultItemTextMatches(item: MarkerTreeItem, needle: string): boolean {
	if (!needle) return true;
	return [item.summary, item.rest, item.fullLine].some((field) =>
		(field || '').toLowerCase().includes(needle)
	);
}

function fileMatchesFolder(folder: string, filterFolder: string): boolean {
	return folder === filterFolder || folder.startsWith(`${filterFolder}/`);
}

/**
 * Narrow cached vault notes by marker type, folder, tag and text query.
 * All provided criteria must match (AND). Files without matching markers are
 * dropped; files keep the caller's path order (VaultScanCache snapshots are
 * sorted) and items keep document order. Entries must carry normalized tags.
 * Never mutates the cached entries.
 */
export function filterVaultEntries(
	entries: readonly VaultMarkerEntry[],
	filter: VaultFilter
): VaultFilterResult {
	const query = filter.query ?? '';
	const needle = normalizeTreeFilterQuery(query);
	const typeKey = (filter.typeKey || '').trim();
	const folderFilter =
		typeof filter.folder === 'string' && filter.folder.trim() !== ''
			? filter.folder
			: null;
	const tagFilter = normalizeVaultTag(filter.tag);
	const files: VaultFilteredFile[] = [];
	let total = 0;

	// Entries from VaultScanCache are already ordered by path and carry
	// normalized, sorted tags, so filtering never sorts or normalizes again.
	for (const entry of entries) {
		const folder = folderOfPath(entry.path);
		if (
			folderFilter !== null &&
			!fileMatchesFolder(folder, folderFilter)
		) {
			continue;
		}
		const tags = entry.tags;
		if (tagFilter && !tags.includes(tagFilter)) continue;
		const basename = basenameOfPath(entry.path);
		const pathMatches =
			!needle ||
			entry.path.toLowerCase().includes(needle) ||
			basename.toLowerCase().includes(needle);

		const items: MarkerTreeItem[] = [];
		for (const group of entry.scan.groups) {
			for (const item of group.items) {
				if (typeKey && markerTypeKey(item.entry.item) !== typeKey) {
					continue;
				}
				if (
					!pathMatches &&
					!markerItemMatchesQuery(item, query) &&
					!vaultItemTextMatches(item, needle)
				) {
					continue;
				}
				items.push(item);
			}
		}
		if (items.length === 0) continue;
		files.push({ path: entry.path, basename, folder, tags, items });
		total += items.length;
	}
	return { files, total, fileCount: files.length };
}

/** Dropdown options for the vault filters, derived from cached notes. */
export function collectVaultFacets(
	entries: readonly VaultMarkerEntry[],
	compiled: CompiledMatcher | null | undefined
): VaultFacets {
	const typeByKey = new Map<string, VaultFacetType>();
	const entriesByKey =
		compiled && Array.isArray(compiled.entries) ? compiled.entries : [];
	for (const entry of entriesByKey) {
		const key = markerTypeKey(entry.item);
		if (!typeByKey.has(key)) {
			typeByKey.set(key, { key, name: entry.item.name || key });
		}
	}
	const types = Array.from(typeByKey.values()).sort(compareMarkerTypeEntries);
	// Only notes that actually contain markers contribute filter options, and
	// folders collapse to their first path segment so deep vault trees do not
	// flood the dropdown with every nested directory.
	const folders = new Set<string>();
	const tags = new Set<string>();
	for (const entry of entries) {
		if (entry.scan.total === 0) continue;
		const topFolder = topLevelFolderOfPath(entry.path);
		if (topFolder) folders.add(topFolder);
		for (const tag of entry.tags) tags.add(tag);
	}
	return {
		types,
		folders: Array.from(folders).sort((a, b) => a.localeCompare(b)),
		tags: Array.from(tags).sort((a, b) => a.localeCompare(b)),
	};
}

/** Total unfiltered markers across cached vault notes. */
export function totalVaultMarkers(
	entries: readonly VaultMarkerEntry[]
): number {
	let total = 0;
	for (const entry of entries) total += entry.scan.total;
	return total;
}

function compareVaultPaths(left: string, right: string): number {
	const order = left.localeCompare(right);
	if (order !== 0) return order;
	return left < right ? -1 : left > right ? 1 : 0;
}

function tagsEqual(
	left: readonly string[],
	right: readonly string[]
): boolean {
	return (
		left.length === right.length &&
		left.every((tag, index) => tag === right[index])
	);
}

/** Canonical cache entry: normalized, sorted tags; path order comes from cache. */
function canonicalEntry(entry: VaultMarkerEntry): VaultMarkerEntry {
	const tags = normalizeVaultTags(entry.tags);
	if (tagsEqual(entry.tags, tags)) return entry;
	return { ...entry, tags };
}

/**
 * In-memory cache of per-note vault scan results.
 *
 * Entries are kept in path order incrementally (binary search on insert and
 * remove) and tags are normalized once on ingestion, so repeated snapshots
 * never re-sort or re-normalize cached notes. `sortedEntries()` returns a
 * cached read-only snapshot that stays stable (and is never mutated in place)
 * until the next structural or tag mutation.
 */
export class VaultScanCache {
	private entries = new Map<string, VaultMarkerEntry>();
	private ordered: VaultMarkerEntry[] = [];
	private snapshot: readonly VaultMarkerEntry[] | null = null;

	get(path: string): VaultMarkerEntry | undefined {
		return this.entries.get(path);
	}

	has(path: string): boolean {
		return this.entries.has(path);
	}

	set(entry: VaultMarkerEntry): void {
		const next = canonicalEntry(entry);
		const index = this.lowerBound(entry.path);
		if (
			index < this.ordered.length &&
			this.ordered[index]!.path === entry.path
		) {
			this.ordered[index] = next;
		} else {
			this.ordered.splice(index, 0, next);
		}
		this.entries.set(entry.path, next);
		this.snapshot = null;
	}

	remove(path: string): void {
		if (!this.entries.has(path)) return;
		const index = this.findIndex(path);
		if (index >= 0) this.ordered.splice(index, 1);
		this.entries.delete(path);
		this.snapshot = null;
	}

	clear(): void {
		this.entries.clear();
		this.ordered = [];
		this.snapshot = null;
	}

	get size(): number {
		return this.entries.size;
	}

	/**
	 * Replace a cached note's tags in place. Returns true when they changed;
	 * marker scan results, path order and other notes stay untouched.
	 */
	updateTags(path: string, tags: readonly string[] | null | undefined): boolean {
		const entry = this.entries.get(path);
		if (!entry) return false;
		const next = normalizeVaultTags(tags);
		if (tagsEqual(entry.tags, next)) return false;
		const updated = { ...entry, tags: next };
		const index = this.findIndex(path);
		if (index >= 0) this.ordered[index] = updated;
		this.entries.set(path, updated);
		this.snapshot = null;
		return true;
	}

	keys(): string[] {
		return this.ordered.map((entry) => entry.path);
	}

	values(): VaultMarkerEntry[] {
		return this.ordered.slice();
	}

	sortedEntries(): readonly VaultMarkerEntry[] {
		if (!this.snapshot) this.snapshot = this.ordered.slice();
		return this.snapshot;
	}

	private lowerBound(path: string): number {
		let low = 0;
		let high = this.ordered.length;
		while (low < high) {
			const mid = (low + high) >>> 1;
			if (compareVaultPaths(this.ordered[mid]!.path, path) < 0) {
				low = mid + 1;
			} else {
				high = mid;
			}
		}
		return low;
	}

	private findIndex(path: string): number {
		const index = this.lowerBound(path);
		return index < this.ordered.length &&
			this.ordered[index]!.path === path
			? index
			: -1;
	}
}

export interface VaultRescanPlan {
	/** Paths that must be read and scanned now, in the order given. */
	scanPaths: string[];
	/** Cached paths whose files no longer exist in the vault. */
	removePaths: string[];
}

/**
 * True when two scans describe the same markers at the same positions with
 * the same headings and summary text. Used to skip cache updates (and UI
 * refreshes) when an edit did not affect any marker in a note.
 */
export function vaultScansEqual(
	left: MarkerTreeScan,
	right: MarkerTreeScan
): boolean {
	if (left === right) return true;
	if (left.total !== right.total || left.groups.length !== right.groups.length) {
		return false;
	}
	for (let g = 0; g < left.groups.length; g++) {
		const leftGroup = left.groups[g]!;
		const rightGroup = right.groups[g]!;
		if (
			leftGroup.key !== rightGroup.key ||
			leftGroup.level !== rightGroup.level ||
			leftGroup.text !== rightGroup.text ||
			leftGroup.line !== rightGroup.line ||
			leftGroup.items.length !== rightGroup.items.length
		) {
			return false;
		}
		for (let i = 0; i < leftGroup.items.length; i++) {
			const leftItem = leftGroup.items[i]!;
			const rightItem = rightGroup.items[i]!;
			if (
				leftItem.line !== rightItem.line ||
				leftItem.ch !== rightItem.ch ||
				leftItem.matched !== rightItem.matched ||
				leftItem.rest !== rightItem.rest ||
				leftItem.summary !== rightItem.summary ||
				leftItem.fullLine !== rightItem.fullLine ||
				leftItem.entry !== rightItem.entry
			) {
				return false;
			}
		}
	}
	return true;
}

/**
 * Decide which vault notes need scanning: never-cached paths, entries cached
 * under a different matcher, and paths marked dirty. Cached paths missing
 * from the vault list are removed.
 */
export function planVaultRescan(
	cached: Pick<VaultScanCache, 'get' | 'keys'>,
	vaultPaths: readonly string[],
	dirtyPaths: Iterable<string>,
	compiled: CompiledMatcher
): VaultRescanPlan {
	const dirty = new Set(dirtyPaths);
	const seen = new Set<string>();
	const scanPaths: string[] = [];
	for (const path of vaultPaths) {
		if (seen.has(path)) continue;
		seen.add(path);
		const entry = cached.get(path);
		if (!entry || entry.compiled !== compiled || dirty.has(path)) {
			scanPaths.push(path);
		}
	}
	const removePaths = cached.keys().filter((path) => !seen.has(path));
	return { scanPaths, removePaths };
}
