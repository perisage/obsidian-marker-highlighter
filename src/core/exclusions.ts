/**
 * Note and folder exclusion rules. A rule names a folder (relative to the
 * vault, without leading/trailing slash) or a note pattern (regular
 * expression tested against the note's path, file name with extension and
 * base name without extension) and a mode saying what the match skips:
 * highlighting, Marker Tree statistics, or both.
 */

export type ExclusionMode = 'highlight' | 'stats' | 'both';

export type ExclusionTarget = 'folder' | 'file';

export interface ExclusionRule {
	target: ExclusionTarget;
	pattern: string;
	mode: ExclusionMode;
}

export interface MarkerExclusions {
	rules: ExclusionRule[];
}

export interface ExclusionResolution {
	/** Skip highlighting in the editor, Reading view and marker navigation. */
	skipHighlight: boolean;
	/** Exclude the note from Marker Tree statistics (note and vault scopes). */
	skipStats: boolean;
}

export const NO_EXCLUSION: ExclusionResolution = {
	skipHighlight: false,
	skipStats: false,
};

export function emptyExclusions(): MarkerExclusions {
	return { rules: [] };
}

const EXCLUSION_MODES: readonly ExclusionMode[] = ['highlight', 'stats', 'both'];

export function normalizeExclusionMode(value: unknown): ExclusionMode {
	return EXCLUSION_MODES.includes(value as ExclusionMode)
		? (value as ExclusionMode)
		: 'both';
}

/** Strip surrounding whitespace and slashes; `./` prefixes are dropped too. */
export function normalizeFolderPattern(value: string): string {
	return value
		.trim()
		.replace(/\\/g, '/')
		.replace(/^\.\//, '')
		.replace(/^\/+/, '')
		.replace(/\/+$/, '')
		.replace(/\/{2,}/g, '/');
}

export function normalizeExclusionTarget(value: unknown): ExclusionTarget {
	return value === 'folder' || value === 'file' ? value : 'file';
}

function migrationRules(raw: unknown, target: ExclusionTarget): ExclusionRule[] {
	if (!Array.isArray(raw)) return [];
	const rules: ExclusionRule[] = [];
	for (const entry of raw) {
		if (!entry || typeof entry !== 'object') continue;
		const record = entry as Record<string, unknown>;
		if (typeof record.pattern !== 'string') continue;
		const pattern = record.pattern.trim();
		if (!pattern) continue;
		rules.push({
			target,
			pattern,
			mode: normalizeExclusionMode(record.mode),
		});
	}
	return rules;
}

export function normalizeExclusions(raw: unknown): MarkerExclusions {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return emptyExclusions();
	}
	const record = raw as Record<string, unknown>;
	const rules: ExclusionRule[] = [];
	if (Array.isArray(record.rules)) {
		for (const entry of record.rules) {
			if (!entry || typeof entry !== 'object') continue;
			const rule = entry as Record<string, unknown>;
			if (typeof rule.pattern !== 'string') continue;
			const pattern = rule.pattern.trim();
			if (!pattern) continue;
			rules.push({
				target: normalizeExclusionTarget(rule.target),
				pattern,
				mode: normalizeExclusionMode(rule.mode),
			});
		}
		return { rules };
	}
	// Migrate the earlier grouped shape saved by pre-release builds.
	return {
		rules: [
			...migrationRules(record.folders, 'folder'),
			...migrationRules(record.files, 'file'),
		],
	};
}

/** Clones a rule list (settings UI edits should not mutate saved state). */
export function cloneExclusionRules(
	rules: readonly ExclusionRule[]
): ExclusionRule[] {
	return rules.map((rule) => ({
		target: rule.target,
		pattern: rule.pattern,
		mode: rule.mode,
	}));
}

/** Compile a folder/file pattern; returns null when the regular expression is invalid. */
export function compileExclusionPattern(
	pattern: string,
	kind: 'folder' | 'file'
): RegExp | null {
	const source = kind === 'folder' ? normalizeFolderPattern(pattern) : pattern.trim();
	if (!source) return null;
	try {
		return new RegExp(source);
	} catch {
		return null;
	}
}

/** Validation message key data for the settings UI: null when the pattern is usable. */
export function validateExclusionPattern(
	pattern: string,
	kind: 'folder' | 'file'
): string | null {
	if (!(kind === 'folder' ? normalizeFolderPattern(pattern) : pattern.trim())) {
		return 'empty';
	}
	return compileExclusionPattern(pattern, kind) === null ? 'invalid' : null;
}

export function exclusionsSignature(exclusions: MarkerExclusions): string {
	return JSON.stringify(
		exclusions.rules.map((rule) => [rule.target, rule.pattern, rule.mode])
	);
}

interface CompiledRule {
	test: (path: string, name: string, basename: string, folder: string) => boolean;
	mode: ExclusionMode;
}

function fileParts(path: string): { name: string; basename: string; folder: string } {
	const slash = path.lastIndexOf('/');
	const name = slash < 0 ? path : path.slice(slash + 1);
	const folder = slash < 0 ? '' : path.slice(0, slash);
	const basename = name.toLowerCase().endsWith('.md') ? name.slice(0, -3) : name;
	return { name, basename, folder };
}

/**
 * Compile rules once for repeated path checks. Invalid regular expressions
 * are skipped here (the settings UI flags them before they are saved).
 */
function hasRegexSyntax(source: string): boolean {
	return /[.*+?^${}()|[\]\\]/.test(source);
}

function globFallbackRegexp(source: string): RegExp | null {
	if (!source.includes('*') || source.includes('.*')) return null;
	try {
		return new RegExp(source.replace(/\*/g, '.*'));
	} catch {
		return null;
	}
}

export interface CompiledExclusions {
	test(path: string | null | undefined): ExclusionResolution;
	constant: ExclusionResolution | null;
}

export function compileExclusions(
	exclusions: MarkerExclusions | null | undefined
): CompiledExclusions {
	const rules: CompiledRule[] = [];
	for (const rule of exclusions?.rules ?? []) {
		if (rule.target === 'folder') {
			const regexp = compileExclusionPattern(rule.pattern, 'folder');
			const folder = normalizeFolderPattern(rule.pattern);
			if (!regexp || !folder) continue;
			const fallback = globFallbackRegexp(regexp.source);
			const hasSlash = folder.includes('/');
			const isPlainName = !hasSlash && !hasRegexSyntax(folder);
			rules.push({
				mode: rule.mode,
				test: (_path, _name, _basename, noteFolder) => {
					const parts = noteFolder.split('/');
					// A plain name without slashes or regex syntax (e.g. raw_paper)
					// targets every folder with that name at any depth.
					if (isPlainName) {
						return parts.includes(folder);
					}
					// A regex without slashes/tested against the folder name as
					// well: `raw_paper$` matches any segment ending in raw_paper.
					if (!hasSlash) {
						const nameRegexp = regexp;
						for (const part of parts) {
							nameRegexp.lastIndex = 0;
							if (nameRegexp.test(part)) return true;
							if (fallback) {
								fallback.lastIndex = 0;
								if (fallback.test(part)) return true;
							}
						}
					}
					// A full vault-relative path (e.g. 40_paper_daily/raw_paper)
					// only matches that exact folder and its descendants. Plain
					// paths containing slashes are anchor-matched so a nested
					// same-named folder (other/40_paper_daily/raw_paper) does not match.
					const normalizedFolder = normalizeFolderPattern(folder);
					if (hasSlash && !hasRegexSyntax(folder)) {
						return (
							noteFolder === normalizedFolder ||
							noteFolder.startsWith(`${normalizedFolder}/`)
						);
					}
					if (
						normalizedFolder &&
						(noteFolder === normalizedFolder ||
							noteFolder.startsWith(`${normalizedFolder}/`))
					) {
						return true;
					}
					// Regular expressions are tested against every ancestor folder
					// path of the note: a trailing-anchor pattern like raw_paper$
					// covers 40_paper_daily/raw_paper and its descendants.
					for (let i = 1; i <= parts.length; i++) {
						const prefix = parts.slice(0, i).join('/');
						regexp.lastIndex = 0;
						if (regexp.test(prefix) || regexp.test(`/${prefix}`)) return true;
						if (fallback) {
							fallback.lastIndex = 0;
							if (fallback.test(prefix) || fallback.test(`/${prefix}`)) return true;
						}
					}
					return false;
				},
			});
			continue;
		}
		const regexp = compileExclusionPattern(rule.pattern, 'file');
		if (!regexp) continue;
		const fallback = globFallbackRegexp(regexp.source);
		const hasSlash = rule.pattern.includes('/');
		const isPlainName = !hasSlash && !hasRegexSyntax(rule.pattern);
		rules.push({
			mode: rule.mode,
			test: (path, name, basename) => {
				// A plain file name (no slash or regex syntax, e.g. raw_paper)
				// compares the whole file name/base name instead of matching a
				// folder segment in the full path.
				if (isPlainName) {
					return (
						basename.toLowerCase() === rule.pattern.toLowerCase() ||
						name.toLowerCase() === rule.pattern.toLowerCase()
					);
				}
				regexp.lastIndex = 0;
				if (regexp.test(path) || regexp.test(name) || regexp.test(basename)) {
					return true;
				}
				if (fallback) {
					fallback.lastIndex = 0;
					if (
						fallback.test(path) ||
						fallback.test(name) ||
						fallback.test(basename)
					) {
						return true;
					}
				}
				return false;
			},
		});
	}
	if (rules.length === 0) {
		return { test: () => NO_EXCLUSION, constant: NO_EXCLUSION };
	}
	let cachePath: string | null = null;
	let cached: ExclusionResolution = NO_EXCLUSION;
	return {
		constant: null,
		test(path) {
			if (!path) return NO_EXCLUSION;
			if (cachePath === path) return cached;
			const { name, basename, folder } = fileParts(path);
			let skipHighlight = false;
			let skipStats = false;
			for (const rule of rules) {
				if (skipHighlight && skipStats) break;
				if (!rule.test(path, name, basename, folder)) continue;
				if (rule.mode === 'highlight' || rule.mode === 'both') skipHighlight = true;
				if (rule.mode === 'stats' || rule.mode === 'both') skipStats = true;
			}
			cachePath = path;
			cached =
				skipHighlight || skipStats
					? { skipHighlight, skipStats }
					: NO_EXCLUSION;
			return cached;
		},
	};
}

/** Convenience check for one path against the compiled rules. */
export function resolveExclusion(
	compiled: CompiledExclusions,
	path: string | null | undefined
): ExclusionResolution {
	return compiled.test(path);
}

/** Whether the compiled rules skip highlighting for `path`. */
export function isHighlightExcluded(
	compiled: CompiledExclusions,
	path: string | null | undefined
): boolean {
	return compiled.test(path).skipHighlight;
}

/** Whether the compiled rules exclude `path` from Marker Tree statistics. */
export function isStatsExcluded(
	compiled: CompiledExclusions,
	path: string | null | undefined
): boolean {
	return compiled.test(path).skipStats;
}
