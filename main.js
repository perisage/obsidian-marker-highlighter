const { Plugin, PluginSettingTab, Setting, MarkdownView, ItemView, setIcon, addIcon } = require('obsidian');
const { ViewPlugin, MatchDecorator, Decoration } = require('@codemirror/view');
const { StateEffect } = require('@codemirror/state');

/* =========================================================================
   Defaults & constants
   ========================================================================= */

// Right-sidebar view type for the Todo Tree pane.
const VIEW_TYPE_TODO_TREE = 'todo-highlighter-tree';

// Tree/check icon from Gruntfuggly/todo-tree (MIT, Copyright (c) Nigel Scott),
// recolored with currentColor so it follows the Obsidian theme.
// Obsidian wraps custom icons in an outer <svg viewBox="0 0 100 100">, so the
// inner <svg> must fill 100x100 and map the original 24x24 artwork into it.
const TODO_TREE_ICON_ID = 'todo-highlighter-tree';
const TODO_TREE_ICON_SVG = `<svg x="0" y="0" width="100" height="100" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M10.5268 1.22702C9.9895 1.4678 9.2269 2.20732 8.91492 2.79206C8.75894 3.08443 8.58562 3.13603 7.61503 3.08443C6.28048 3.01564 5.50054 3.30801 4.72061 4.18512C4.02733 4.97624 3.76736 6.00813 3.99267 7.00563L4.18332 7.77955L3.35139 8.50188C1.27156 10.3077 1.65287 13.541 4.07933 14.6589C4.56462 14.8996 5.10191 15.0888 5.27523 15.0888C5.43122 15.0888 5.70853 15.364 5.89918 15.6907C6.48846 16.671 8.30831 17.1354 9.48688 16.6023C10.0068 16.3615 10.1455 16.4991 10.4401 17.4794C10.6654 18.3221 10.2321 20.3859 9.50421 21.8305L8.91492 23H12.0347C14.4611 23 15 23 15 23L14.41 21.8305C13.68 20.39 13.6292 19.6979 13.4732 18.4253C13.3865 17.5998 13.4212 17.2386 13.6292 16.8258C13.9065 16.2927 13.9238 16.2927 14.4265 16.5507C15.605 17.1526 17.4769 16.7054 18.1008 15.6907C18.2915 15.364 18.5688 15.0888 18.7248 15.0888C18.8981 15.0888 19.4354 14.8996 19.9207 14.6589C22.3471 13.541 22.7284 10.3077 20.6486 8.50188L19.8167 7.77955L20.0073 7.00563C20.2326 6.00813 19.9727 4.97624 19.2794 4.18512C18.4995 3.30801 17.7195 3.01564 16.4023 3.08443C15.3277 3.13603 15.2757 3.11883 14.9638 2.62008C14.5478 1.93215 13.9238 1.39901 13.3346 1.17543C12.6586 0.917456 11.1507 0.951852 10.5268 1.22702Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="bevel"/>
<path d="M7 9.5L10.5 13L16.5 7" fill="none" stroke="currentColor" stroke-width="1.6"/>
</svg>`;

const STYLE_PRESETS = ['realistic', 'rounded', 'square', 'pill'];

// Styles whose corner radius is user-configurable. Realistic and square keep
// their fixed, signature corner shapes so no radius field is shown for them.
const STYLES_WITH_RADIUS = ['rounded', 'pill'];

// Default radius (px) for the styles that expose the radius option.
const DEFAULT_RADIUS = { rounded: 8, pill: 999 };
const MIN_RADIUS = 0;
const MAX_RADIUS = 999;

// Built-in preset swatches offered by the color picker popover. Displayed as
// compact squares (8 per row) so many commonly useful pastel, vivid and deep
// highlight colors are available at a glance.
const COLOR_PALETTE = [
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

// Used to force existing editor views to rebuild their decorations after a
// settings change (MatchDecorator is bound to a specific query when created).
const refreshEffect = StateEffect.define();

// Bumping this seeds newly introduced built-in presets into an existing
// data.json once, without touching the user's customised items or deletions.
const PRESET_SEED_VERSION = 3;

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
//   PERISAGE  green · rounded     — owned by PERISAGE
//   WARN      orange · realistic  — warning / caution
//   TEST      lime · pill         — test-related content / cases
function defaultItems() {
    return [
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
            keyword: 'PERISAGE:',
            color: '#b7f0c2',
            borderColor: '#2e9e5b',
            borderWidth: 1.5,
            style: 'rounded',
            radius: 6,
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
    ].map((item) => ({ ...item, preset: true }));
}

// Previous built-in look for presets whose style was later refined. Existing
// items that still exactly match these values (i.e. were never customised by
// the user) are upgraded to the new preset styling during seeding.
const LEGACY_PRESET_STYLES = {
    'FIXME:': { color: '#fdbfff', borderColor: '#b070b4', borderWidth: 0, style: 'realistic' },
    'WIP:': { color: '#f24b4b', borderColor: '#9e2d2d', borderWidth: 0, style: 'realistic' },
};

// Used to classify legacy data.json entries (saved before the `preset` flag
// existed) as built-in presets or custom highlighters, and to keep the two
// groups separate in the settings panel.
const BUILTIN_PRESET_KEY_SET = new Set(
    defaultItems().map((item) => normalizeKeyword(item.keyword).toLowerCase())
);

/* =========================================================================
   Helpers
   ========================================================================= */

// One-time migration for existing installs: append any built-in preset whose
// keyword is not already configured (matched case-insensitively), keeping all
// user customisations and custom items untouched. Built-in items that still
// have their untouched legacy styling are upgraded to the refined preset look.
function mergeBuiltinPresets(items) {
    const presets = defaultItems();
    const presetByKey = new Map(
        presets.map((preset) => [normalizeKeyword(preset.keyword).toLowerCase(), preset])
    );
    const matchesLegacyStyle = (item, legacy) =>
        item.color.toLowerCase() === legacy.color.toLowerCase() &&
        item.borderColor.toLowerCase() === legacy.borderColor.toLowerCase() &&
        clampBorderWidth(item.borderWidth) === clampBorderWidth(legacy.borderWidth) &&
        normalizeStyle(item.style) === legacy.style;

    let changed = false;
    const merged = items.map((item) => {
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
        merged.map((item) => normalizeKeyword(item.keyword).toLowerCase()).filter(Boolean)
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

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// A keyword is matched literally (trimmed, case-insensitive): presets store
// their trailing colon ("TODO:"), while a custom keyword "TODO" matches "TODO"
// as-is without implicitly requiring a colon. Trailing characters are never
// stripped or appended during matching.
function normalizeKeyword(raw) {
    return String(raw || '').trim();
}

// Keyword endings that look like ordinary words/letters/numbers without a
// closing symbol (e.g. "TODO", "bug", "待办"). The settings panel warns about
// these because they can also appear in normal prose; adding ":" or any other
// symbol clears the warning, and the user can explicitly ignore it.
function keywordNeedsSymbolWarning(keyword) {
    const value = normalizeKeyword(keyword);
    if (!value) return false;
    return /[\p{L}\p{N}_]$/u.test(value);
}

function normalizeStyle(style) {
    return STYLE_PRESETS.includes(style) ? style : 'realistic';
}

function clampBorderWidth(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(8, n));
}

function supportsCustomRadius(style) {
    return STYLES_WITH_RADIUS.includes(normalizeStyle(style));
}

function defaultRadiusFor(style) {
    return DEFAULT_RADIUS[normalizeStyle(style)] ?? 8;
}

function clampRadius(value, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, n));
}

function isValidHex(value) {
    return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

function normalizeItem(raw) {
    const item = raw && typeof raw === 'object' ? raw : {};
    const style = normalizeStyle(item.style);
    return {
        keyword: typeof item.keyword === 'string' ? item.keyword : '',
        color: isValidHex(item.color) ? item.color : '#b1ffff',
        borderColor: isValidHex(item.borderColor) ? item.borderColor : '#000000',
        borderWidth: clampBorderWidth(item.borderWidth),
        style,
        radius: clampRadius(item.radius, defaultRadiusFor(style)),
        enabled: item.enabled !== false,
        preset: item.preset === true,
        ignoreKeywordWarning: item.ignoreKeywordWarning === true,
    };
}

// Pick a readable dark/light text color for the chosen background.
function contrastText(hex) {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(hex || '');
    if (!m) return '#141414';
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq > 110 ? '#141414' : '#f7f7f7';
}

function buildInlineStyle(item) {
    return [
        `--cc-bg:${item.color}`,
        `--cc-fg:${contrastText(item.color)}`,
        `--cc-border-color:${item.borderColor}`,
        `--cc-border-width:${clampBorderWidth(item.borderWidth)}px`,
        `--cc-radius:${clampRadius(item.radius, defaultRadiusFor(item.style))}px`,
    ].join(';');
}

function tagClasses(item) {
    return `cc-tag cc-style-${normalizeStyle(item.style)}`;
}

/*
 * Build a single combined regex from all enabled keywords.
 * Each keyword becomes one capturing group, so a match tells us exactly which
 * item (and therefore which color / style) to apply.
 */
function buildMatcher(settings) {
    const seen = new Set();
    const entries = [];

    for (const raw of (settings && Array.isArray(settings.items) ? settings.items : [])) {
        const item = normalizeItem(raw);
        if (!item.enabled) continue;
        const core = normalizeKeyword(item.keyword);
        const key = core.toLowerCase();
        if (!core || seen.has(key)) continue;
        seen.add(key);
        entries.push({ core, item });
    }

    // Longer keywords first so "TODO:" wins over "TODO" if both are configured.
    entries.sort((a, b) => b.core.length - a.core.length);

    if (entries.length === 0) {
        return { regexp: null, test: null, entries };
    }

    // Keywords are matched case-insensitively and literally as configured:
    // a preset "TODO:" matches the exact text "TODO:" (no extra colon is
    // appended or stripped), and a custom keyword "TODO" matches the standalone
    // word "TODO". ASCII word-boundary guards are applied on each side only
    // when that edge of the keyword is an ASCII word character, so "MYTODO:",
    // "TODO_LIST" and "mytodo:" do not trigger while "TODO:" and custom
    // "TODO" behave exactly as typed.
    const WORD_CHAR_RE = /[A-Za-z0-9_]/;
    const alternatives = entries
        .map(({ core }) => {
            const left = WORD_CHAR_RE.test(core[0]) ? '(?<![A-Za-z0-9_])' : '';
            const right = WORD_CHAR_RE.test(core[core.length - 1]) ? '(?![A-Za-z0-9_])' : '';
            return `${left}(${escapeRegExp(core)})${right}`;
        })
        .join('|');
    return {
        regexp: new RegExp(alternatives, 'gi'),
        test: new RegExp(alternatives, 'i'),
        entries,
    };
}

function resolveEntry(compiled, match) {
    for (let i = 1; i < match.length; i++) {
        if (match[i] !== undefined) {
            return compiled.entries[i - 1];
        }
    }
    return null;
}

/* =========================================================================
   Todo Tree data collection
   ========================================================================= */

const ATX_HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;

function stripInlineMarkdown(text) {
    return String(text || '')
        .replace(/!\[\[([^\]]+)\]\]/g, '$1')
        .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
        .replace(/\[\[([^\]]+)\]\]/g, '$1')
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/__(.*?)__/g, '$1')
        .replace(/~~(.*?)~~/g, '$1')
        .replace(/\s+#+\s*$/, '')
        .trim();
}

// Readable one-line summary of the text following a todo keyword: inline
// Markdown syntax is removed and whitespace collapsed so the sidebar can
// truncate it with an ellipsis.
function summarizeTodoRest(raw) {
    return stripInlineMarkdown(raw).replace(/\s+/g, ' ').trim();
}

function parseHeadingLine(line) {
    const m = ATX_HEADING_RE.exec(line);
    if (!m) return null;
    let raw = m[2] || '';
    raw = raw.replace(/[ \t]+#+[ \t]*$/, '');
    if (/^#+$/.test(raw)) raw = '';
    return {
        level: m[1].length,
        text: stripInlineMarkdown(raw) || '(Untitled heading)',
    };
}

function findFrontmatterEnd(lines) {
    if (!lines.length || !/^---\s*$/.test(lines[0])) return -1;
    for (let i = 1; i < lines.length; i++) {
        if (/^(---|\.\.\.)\s*$/.test(lines[i])) return i;
    }
    return -1;
}

// Collects todos from a note, grouped by the nearest preceding Markdown
// heading. Fenced code blocks and YAML frontmatter are skipped so example
// snippets do not pollute the tree. Uses the same compiled matcher as the
// editor/reading-view highlighting, so custom and built-in keywords behave
// identically.
function collectTodosFromText(text, compiled) {
    const lines = String(text || '').split(/\r?\n/);
    const groups = [];
    const groupByKey = new Map();
    const headingOccurrences = new Map();
    let total = 0;

    const frontmatterEnd = findFrontmatterEnd(lines);
    let inFence = false;
    let fenceChar = '';
    let fenceLen = 0;
    const matchRe = compiled && compiled.regexp
        ? new RegExp(compiled.regexp.source, compiled.regexp.flags.includes('g') ? compiled.regexp.flags : `${compiled.regexp.flags}g`)
        : null;

    let currentHeading = {
        key: '__no_heading__',
        level: 0,
        text: 'No heading',
        line: -1,
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (i <= frontmatterEnd) continue;

        if (inFence) {
            const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
            if (close && close[1][0] === fenceChar && close[1].length >= fenceLen) {
                inFence = false;
                fenceChar = '';
                fenceLen = 0;
            }
            continue;
        }

        const fenceOpen = /^ {0,3}(`{3,}|~{3,})/.exec(line);
        if (fenceOpen) {
            inFence = true;
            fenceChar = fenceOpen[1][0];
            fenceLen = fenceOpen[1].length;
            continue;
        }

        const heading = parseHeadingLine(line);
        if (heading) {
            const occKey = `${heading.level}:${heading.text}`;
            const ordinal = headingOccurrences.get(occKey) || 0;
            headingOccurrences.set(occKey, ordinal + 1);
            currentHeading = {
                key: `h:${occKey}:${ordinal}`,
                level: heading.level,
                text: heading.text,
                line: i,
            };
        }

        if (!compiled || !compiled.regexp || !matchRe) continue;
        if (compiled.test && !compiled.test.test(line)) continue;

        const re = matchRe;
        re.lastIndex = 0;
        const matches = [];
        let m;
        while ((m = re.exec(line)) !== null) {
            const entry = resolveEntry(compiled, m);
            if (entry) {
                matches.push({
                    index: m.index,
                    end: re.lastIndex,
                    matched: m[0],
                    entry,
                });
            }
            if (m[0] === '') re.lastIndex++;
        }
        if (matches.length === 0) continue;

        let group = groupByKey.get(currentHeading.key);
        if (!group) {
            group = {
                key: currentHeading.key,
                level: currentHeading.level,
                text: currentHeading.text,
                line: currentHeading.line,
                items: [],
            };
            groupByKey.set(currentHeading.key, group);
            groups.push(group);
        }

        for (let k = 0; k < matches.length; k++) {
            const cur = matches[k];
            const next = matches[k + 1];
            const rest = line
                .slice(cur.end, next ? next.index : line.length)
                .trim();
            group.items.push({
                line: i,
                ch: cur.index,
                matched: cur.matched,
                rest,
                summary: summarizeTodoRest(rest),
                entry: cur.entry,
                fullLine: line.trim(),
            });
            total++;
        }
    }

    return { groups, total };
}

/* =========================================================================
   Todo Tree: grouping by todo type
   ========================================================================= */

function compareTodoTypeEntries(a, b) {
    const ak = String(a.key || '').toLowerCase();
    const bk = String(b.key || '').toLowerCase();
    const primary = ak.localeCompare(bk, 'en', { sensitivity: 'base' });
    if (primary !== 0) return primary;
    return String(a.key || '').localeCompare(String(b.key || ''));
}

// Regroups the heading-based scan result by enabled todo type. Types present in
// the note follow the user's saved order first; any new/unlisted type is
// appended in alphabetical order (e.g. fixme, test, todo, wip).
function groupTodosByType(tree, compiled, savedOrder) {
    const buckets = new Map();
    const entries = compiled && Array.isArray(compiled.entries) ? compiled.entries : [];
    for (const entry of entries) {
        buckets.set(entry.core, { key: entry.core, entry, items: [] });
    }
    const sourceGroups = tree && Array.isArray(tree.groups) ? tree.groups : [];
    for (const group of sourceGroups) {
        for (const item of group.items) {
            const core = item.entry && item.entry.core;
            const bucket = core ? buckets.get(core) : null;
            if (bucket) bucket.items.push(item);
        }
    }
    const present = Array.from(buckets.values()).filter((bucket) => bucket.items.length > 0);
    const byKey = new Map(present.map((bucket) => [bucket.key, bucket]));
    const ordered = [];
    const used = new Set();
    const legacyOrderKey = (key) =>
        String(key || '').replace(/[:：]+$/, '').toLowerCase();
    for (const key of Array.isArray(savedOrder) ? savedOrder : []) {
        let bucket = byKey.get(key) || null;
        // Older versions stored type keys with trailing colons stripped
        // (e.g. "TODO" for "TODO:"); keep that saved drag order working.
        if (!bucket || used.has(bucket.key)) {
            const legacy = legacyOrderKey(key);
            bucket =
                present.find(
                    (candidate) =>
                        !used.has(candidate.key) &&
                        legacyOrderKey(candidate.key) === legacy
                ) || null;
        }
        if (bucket && !used.has(bucket.key)) {
            used.add(bucket.key);
            ordered.push(bucket);
        }
    }
    const rest = present.filter((bucket) => !used.has(bucket.key)).sort(compareTodoTypeEntries);
    ordered.push(...rest);
    return ordered;
}

// Move `fromKey` immediately before/after `toKey`; returns a new array.
function moveTypeKey(order, fromKey, toKey, before) {
    const list = Array.isArray(order) ? order.slice() : [];
    const fromIdx = list.indexOf(fromKey);
    if (fromIdx < 0 || fromKey === toKey) return list;
    list.splice(fromIdx, 1);
    let toIdx = list.indexOf(toKey);
    if (toIdx < 0) return Array.isArray(order) ? order.slice() : [];
    if (!before) toIdx += 1;
    list.splice(toIdx, 0, fromKey);
    return list;
}

/* =========================================================================
   Editor extension (Live Preview / Source mode)
   ========================================================================= */

function buildEditorExtension(runtime) {
    return ViewPlugin.fromClass(
        class {
            constructor(view) {
                this.compiled = runtime.compiled;
                this.matcher = null;
                this.rebuild(view);
            }

            rebuild(view) {
                this.compiled = runtime.compiled;
                if (!this.compiled.regexp) {
                    this.matcher = null;
                    this.decorations = Decoration.none;
                    return;
                }
                this.matcher = new MatchDecorator({
                    regexp: this.compiled.regexp,
                    decorate: (add, from, to, match) => {
                        const entry = resolveEntry(this.compiled, match);
                        if (!entry) return;
                        add(
                            from,
                            to,
                            Decoration.mark({
                                class: tagClasses(entry.item),
                                attributes: { style: buildInlineStyle(entry.item) },
                            })
                        );
                    },
                });
                this.decorations = this.matcher.createDeco(view);
            }

            update(update) {
                const forced = update.transactions.some((tr) =>
                    tr.effects.some((effect) => effect.is(refreshEffect))
                );
                if (forced || this.compiled !== runtime.compiled) {
                    this.rebuild(update.view);
                    return;
                }
                if (this.matcher) {
                    this.decorations = this.matcher.updateDeco(update, this.decorations);
                }
            }
        },
        { decorations: (v) => v.decorations }
    );
}

/* =========================================================================
   Reading view post-processor
   ========================================================================= */

const SKIP_SELECTOR =
    'pre, code, script, style, textarea, input, button, a, .math, .MathJax, .frontmatter, .metadata-container, .cc-tag';

function wrapTextNode(node, compiled) {
    const text = node.nodeValue;
    if (!text || !compiled.test.test(text)) return;

    // Use a fresh global regex per text node so lastIndex never leaks.
    const re = new RegExp(compiled.regexp.source, compiled.regexp.flags.includes('g') ? compiled.regexp.flags : `${compiled.regexp.flags}g`);
    const frag = document.createDocumentFragment();
    let last = 0;
    let m;

    while ((m = re.exec(text)) !== null) {
        const entry = resolveEntry(compiled, m);
        if (!entry) continue;
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        const span = document.createElement('span');
        span.className = tagClasses(entry.item);
        span.setAttribute('style', buildInlineStyle(entry.item));
        span.textContent = m[0];
        frag.appendChild(span);
        last = re.lastIndex;
    }

    if (last === 0) return;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
}

function decorateReadingView(root, compiled) {
    if (!compiled || !compiled.regexp) return;
    const doc = root.ownerDocument;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            if (!node.nodeValue || !compiled.test.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
            const parent = node.parentElement;
            if (!parent || parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
        },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => wrapTextNode(node, compiled));
}

/* =========================================================================
   Settings tab
   ========================================================================= */

class TodoHighlighterSettingTab extends PluginSettingTab {
    constructor(app, plugin) {
        super(app, plugin);
        this.plugin = plugin;
        this._popover = null;
        // Presets are read-only until the user explicitly unlocks editing.
        this.presetsUnlocked = false;
        // Collapsible section state (custom first, presets second).
        this.collapsedSections = { custom: false, presets: false };
    }

    display() {
        this.closeColorPopover();
        const { containerEl } = this;
        containerEl.empty();
        containerEl.addClass('cc-settings');

        const titleRow = containerEl.createDiv({ cls: 'cc-settings-title-row' });
        titleRow.createEl('h2', { text: 'Todo Highlighter' });
        const loadedVersion =
            this.plugin && this.plugin.manifest ? this.plugin.manifest.version : '';
        if (loadedVersion) {
            titleRow.createSpan({
                cls: 'cc-settings-version',
                text: `v${loadedVersion}`,
                attr: { title: 'Loaded plugin version — fully reload Obsidian after updating plugin files' },
            });
        }
        containerEl.createEl('p', {
            cls: 'setting-item-description',
            text: 'Highlight keywords in notes without changing the text. Each highlighter has its own keyword, background color, border and style preset.',
        });

        const entries = this.plugin.settings.items.map((item, index) => ({ item, index }));
        const presetEntries = entries.filter(({ item }) => item.preset === true);
        const customEntries = entries.filter(({ item }) => item.preset !== true);

        // Both sections are collapsible; clicking the title area toggles the body.
        const makeSection = (key, title, count, desc) => {
            const section = containerEl.createDiv({ cls: `cc-section cc-section-${key}` });
            const collapsed = this.collapsedSections[key] === true;
            const header = section.createDiv({ cls: 'cc-section-header' });
            const toggle = header.createDiv({
                cls: 'cc-section-info cc-section-toggle',
                attr: {
                    role: 'button',
                    tabindex: '0',
                    'aria-expanded': String(!collapsed),
                    title: collapsed ? 'Expand section' : 'Collapse section',
                },
            });
            const titleRow = toggle.createDiv({ cls: 'cc-section-title-row' });
            const chevron = titleRow.createSpan({ cls: 'cc-section-chevron' });
            setIcon(chevron, 'chevron-right');
            if (!collapsed) chevron.addClass('is-expanded');
            titleRow.createSpan({ cls: 'cc-section-title', text: title });
            titleRow.createSpan({ cls: 'cc-section-count', text: String(count) });
            toggle.createDiv({ cls: 'cc-section-desc', text: desc });

            const toggleSection = () => {
                this.collapsedSections[key] = !this.collapsedSections[key];
                this.display();
            };
            toggle.addEventListener('click', toggleSection);
            toggle.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    toggleSection();
                }
            });

            const actions = header.createDiv({ cls: 'cc-section-actions' });
            const body = collapsed ? null : section.createDiv({ cls: 'cc-section-body' });
            return { actions, body };
        };

        /* ---- Section 1: user-defined highlighters (always editable) ---- */
        const custom = makeSection(
            'custom',
            'Custom highlighters',
            customEntries.length,
            'Your own highlighters are always editable. Use Add highlighter to create one right below; click this header to collapse or expand the section.'
        );
        const addBtn = custom.actions.createEl('button', {
            cls: 'cc-section-btn is-cta',
            attr: { type: 'button', 'aria-label': 'Add a new custom highlighter' },
        });
        const addIcon = addBtn.createSpan({ cls: 'cc-section-btn-icon' });
        setIcon(addIcon, 'plus');
        addBtn.createSpan({ text: 'Add highlighter' });
        addBtn.addEventListener('click', () => {
            const newIndex = this.plugin.settings.items.length;
            this.plugin.settings.items.push({
                keyword: '',
                color: '#fff3a3',
                borderColor: '#9a8a3c',
                borderWidth: 0,
                style: 'rounded',
                radius: defaultRadiusFor('rounded'),
                enabled: true,
                preset: false,
                ignoreKeywordWarning: false,
            });
            // Reveal the section and bring the new card into view with focus on
            // its keyword field so the user can start typing immediately.
            this.collapsedSections.custom = false;
            this.plugin.scheduleRefresh();
            this.display();
            const card = this.containerEl.querySelector(
                `.cc-setting-card[data-index="${newIndex}"]`
            );
            if (!card) return;
            if (typeof card.scrollIntoView === 'function') {
                card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }
            const keywordInput = card.querySelector('.cc-keyword-field input');
            if (keywordInput) keywordInput.focus({ preventScroll: true });
        });

        if (custom.body) {
            if (customEntries.length === 0) {
                custom.body.createDiv({
                    cls: 'cc-section-empty',
                    text: 'No custom highlighters yet. Click Add highlighter to create one.',
                });
            } else {
                for (const { item, index } of customEntries) {
                    this.renderItem(custom.body, item, index, false);
                }
            }
        }

        /* ---- Section 2: built-in presets (locked by default) ---- */
        const presets = makeSection(
            'presets',
            'Built-in presets',
            presetEntries.length,
            this.presetsUnlocked
                ? 'Editing unlocked — changes apply immediately and are saved. Click Done to lock the presets again.'
                : 'Locked: use each switch to enable or disable a preset. Click Edit presets to change keywords, colors, styles or delete presets.'
        );
        const resetBtn = presets.actions.createEl('button', {
            cls: 'cc-section-btn',
            attr: { type: 'button', title: 'Restore all built-in presets' },
        });
        const resetIcon = resetBtn.createSpan({ cls: 'cc-section-btn-icon' });
        setIcon(resetIcon, 'rotate-ccw');
        resetBtn.createSpan({ text: 'Reset to defaults' });
        resetBtn.addEventListener('click', () => {
            this.plugin.settings.items = defaultItems();
            this.presetsUnlocked = false;
            this.plugin.scheduleRefresh();
            this.display();
        });

        const unlockBtn = presets.actions.createEl('button', {
            cls: `cc-section-btn${this.presetsUnlocked ? ' is-active' : ''}`,
            attr: {
                type: 'button',
                'aria-pressed': String(this.presetsUnlocked),
                title: this.presetsUnlocked ? 'Lock built-in presets' : 'Unlock built-in presets for editing',
            },
        });
        const unlockIcon = unlockBtn.createSpan({ cls: 'cc-section-btn-icon' });
        setIcon(unlockIcon, this.presetsUnlocked ? 'check' : 'pencil');
        unlockBtn.createSpan({ text: this.presetsUnlocked ? 'Done' : 'Edit presets' });
        unlockBtn.addEventListener('click', () => {
            this.presetsUnlocked = !this.presetsUnlocked;
            this.display();
        });

        if (presets.body) {
            if (presetEntries.length === 0) {
                presets.body.createDiv({
                    cls: 'cc-section-empty',
                    text: 'No built-in presets. Click Reset to defaults above to restore them.',
                });
            } else {
                for (const { item, index } of presetEntries) {
                    this.renderItem(presets.body, item, index, !this.presetsUnlocked);
                }
            }
        }
    }

    hide() {
        this.closeColorPopover();
        this.presetsUnlocked = false;
    }

    renderItem(containerEl, item, index, locked = false) {
        const card = containerEl.createDiv({ cls: `cc-setting-card${locked ? ' is-locked' : ''}` });
        card.setAttribute('data-index', String(index));

        /* ---- Row 1: keyword + enable switch + delete ---- */
        const headRow = card.createDiv({ cls: 'cc-keyword-row' });

        const keywordField = headRow.createDiv({ cls: 'cc-keyword-field' });
        keywordField.createDiv({ cls: 'cc-field-label', text: 'Keyword' });
        const keywordInput = keywordField.createEl('input', {
            cls: 'cc-text-input',
            attr: { type: 'text', placeholder: 'e.g. TODO:', spellcheck: 'false' },
        });
        keywordInput.value = item.keyword;
        keywordInput.disabled = locked;
        let syncKeywordWarning = null;
        if (locked) {
            keywordInput.title = 'Preset locked — click Edit presets to modify';
        } else {
            keywordInput.addEventListener('input', () => {
                this.closeColorPopover();
                item.keyword = keywordInput.value;
                // Editing the keyword clears an earlier "Ignore" acknowledgement
                // so the warning is re-evaluated for the new value.
                if (item.ignoreKeywordWarning) item.ignoreKeywordWarning = false;
                if (syncKeywordWarning) syncKeywordWarning();
                this.plugin.scheduleRefresh();
            });
        }

        const actions = headRow.createDiv({ cls: 'cc-card-actions' });

        const toggle = actions.createEl('button', {
            cls: 'cc-switch',
            attr: { type: 'button', role: 'switch', 'aria-label': 'Enable this highlighter' },
        });
        toggle.createSpan({ cls: 'cc-switch-thumb' });
        let syncDisabledState = null;
        const syncToggle = () => {
            const on = item.enabled !== false;
            toggle.toggleClass('is-enabled', on);
            toggle.setAttribute('aria-checked', String(on));
            toggle.setAttribute('title', on ? 'Enabled — click to disable' : 'Disabled — click to enable');
            if (syncDisabledState) syncDisabledState();
        };
        syncToggle();
        toggle.addEventListener('click', () => {
            this.closeColorPopover();
            item.enabled = item.enabled === false;
            syncToggle();
            this.plugin.scheduleRefresh();
        });

        if (!locked) {
            const deleteBtn = actions.createEl('button', {
                cls: 'cc-icon-btn',
                attr: { type: 'button', 'aria-label': 'Delete this highlighter', title: 'Delete this highlighter' },
            });
            setIcon(deleteBtn, 'trash-2');
            deleteBtn.addEventListener('click', () => {
                this.plugin.settings.items.splice(index, 1);
                this.plugin.scheduleRefresh();
                this.display();
            });
        }

        /* ---- Keyword delimiter warning (editable items only) ---- */
        if (!locked) {
            const warningEl = card.createDiv({
                cls: 'cc-keyword-warning',
                attr: { role: 'status', 'aria-live': 'polite' },
            });
            const warningIcon = warningEl.createSpan({ cls: 'cc-keyword-warning-icon' });
            setIcon(warningIcon, 'alert-triangle');
            const warningText = warningEl.createSpan({ cls: 'cc-keyword-warning-text' });
            const warningActions = warningEl.createDiv({ cls: 'cc-keyword-warning-actions' });

            const addColonBtn = warningActions.createEl('button', {
                cls: 'cc-warning-btn is-primary',
                text: 'Add colon',
                attr: { type: 'button', title: 'Append “:” to the keyword' },
            });
            addColonBtn.addEventListener('click', () => {
                const value = keywordInput.value.replace(/\s+$/, '');
                if (!value || /[:：]$/.test(value)) return;
                item.keyword = `${value}:`;
                item.ignoreKeywordWarning = false;
                keywordInput.value = item.keyword;
                keywordInput.focus();
                syncKeywordWarning();
                this.plugin.scheduleRefresh();
            });

            const ignoreBtn = warningActions.createEl('button', {
                cls: 'cc-warning-btn',
                text: 'Ignore',
                attr: { type: 'button', title: 'Keep this keyword as-is and hide this warning' },
            });
            ignoreBtn.addEventListener('click', () => {
                item.ignoreKeywordWarning = true;
                syncKeywordWarning();
                this.plugin.scheduleRefresh();
            });

            syncKeywordWarning = () => {
                const value = normalizeKeyword(item.keyword);
                const show =
                    keywordNeedsSymbolWarning(value) && item.ignoreKeywordWarning !== true;
                warningEl.toggleClass('is-visible', show);
                warningEl.setAttribute('aria-hidden', String(!show));
                if (show) {
                    warningText.setText(
                        `Keyword “${value}” does not end with “:” or another symbol, so it will match the standalone text “${value}” (case-insensitive) anywhere in your notes. Add a trailing “:” or other symbol, or click Ignore if this is intentional.`
                    );
                }
            };
            syncKeywordWarning();
        }

        /* ---- Row 2: appearance fields ---- */
        const grid = card.createDiv({ cls: 'cc-controls-grid' });

        // Style preset
        const styleField = grid.createDiv({ cls: 'cc-field' });
        styleField.createDiv({ cls: 'cc-field-label', text: 'Style' });
        const select = styleField.createEl('select', { cls: 'dropdown cc-style-select' });
        const styleOptions = [
            ['realistic', 'Realistic'],
            ['rounded', 'Rounded'],
            ['pill', 'Pill'],
            ['square', 'Square'],
        ];
        for (const [value, label] of styleOptions) {
            const option = select.createEl('option', { text: label });
            option.value = value;
        }
        select.value = normalizeStyle(item.style);

        // Corner radius (disabled when the style uses a fixed corner shape)
        const radiusField = grid.createDiv({ cls: 'cc-field' });
        radiusField.createDiv({ cls: 'cc-field-label', text: 'Corner radius' });
        const radiusGroup = radiusField.createDiv({ cls: 'cc-number-group' });
        const radiusInput = radiusGroup.createEl('input', {
            cls: 'cc-number-input',
            attr: {
                type: 'number',
                min: String(MIN_RADIUS),
                max: String(MAX_RADIUS),
                step: '1',
                'aria-label': 'Corner radius in px',
            },
        });
        radiusInput.value = String(clampRadius(item.radius, defaultRadiusFor(item.style)));
        radiusGroup.createSpan({ cls: 'cc-unit', text: 'px' });
        const radiusStepper = this.buildNumberStepper(radiusGroup, radiusInput, {
            min: MIN_RADIUS,
            max: MAX_RADIUS,
            step: 1,
            label: 'corner radius',
            onChange: (value) => {
                item.radius = clampRadius(value, defaultRadiusFor(item.style));
                this.plugin.scheduleRefresh();
            },
        });

        const syncRadiusState = () => {
            const supported = supportsCustomRadius(item.style);
            const enabled = item.enabled !== false;
            const blocked = !supported || !enabled || locked;
            radiusInput.disabled = blocked;
            radiusStepper.setDisabled(blocked);
            radiusField.toggleClass('is-disabled', !supported);
            radiusField.setAttribute(
                'title',
                supported ? 'Corner radius in px' : 'This style has a fixed corner shape'
            );
        };
        syncRadiusState();
        radiusInput.addEventListener('input', () => {
            this.closeColorPopover();
            if (!supportsCustomRadius(item.style)) return;
            item.radius = clampRadius(radiusInput.value, defaultRadiusFor(item.style));
            radiusStepper.sync();
            this.plugin.scheduleRefresh();
        });

        select.addEventListener('change', () => {
            this.closeColorPopover();
            item.style = normalizeStyle(select.value);
            // Switching presets resets the radius to that preset's default so
            // e.g. moving to Pill still yields a fully rounded pill.
            item.radius = defaultRadiusFor(item.style);
            radiusInput.value = String(item.radius);
            syncRadiusState();
            this.plugin.scheduleRefresh();
        });

        // Background color
        const bgField = grid.createDiv({ cls: 'cc-field' });
        bgField.createDiv({ cls: 'cc-field-label', text: 'Background' });
        const bgControl = bgField.createDiv({ cls: 'cc-color-control' });
        const bgParts = this.buildColorControl(bgControl, () => item.color, (color) => {
            item.color = color;
            this.plugin.scheduleRefresh();
        });

        // Border color + width
        const borderField = grid.createDiv({ cls: 'cc-field' });
        borderField.createDiv({ cls: 'cc-field-label', text: 'Border' });
        const borderControl = borderField.createDiv({ cls: 'cc-border-control' });
        const borderParts = this.buildColorControl(borderControl, () => item.borderColor, (color) => {
            item.borderColor = color;
            this.plugin.scheduleRefresh();
        });
        const widthGroup = borderControl.createDiv({ cls: 'cc-number-group' });
        const widthInput = widthGroup.createEl('input', {
            cls: 'cc-number-input',
            attr: {
                type: 'number',
                min: '0',
                max: '8',
                step: '1',
                'aria-label': 'Border width in px',
                title: 'Border width in px (0 = no border)',
            },
        });
        widthInput.value = String(clampBorderWidth(item.borderWidth));
        widthGroup.createSpan({ cls: 'cc-unit', text: 'px' });
        const widthStepper = this.buildNumberStepper(widthGroup, widthInput, {
            min: 0,
            max: 8,
            step: 1,
            label: 'border width',
            onChange: (value) => {
                item.borderWidth = clampBorderWidth(value);
                this.plugin.scheduleRefresh();
            },
        });
        widthInput.addEventListener('input', () => {
            this.closeColorPopover();
            item.borderWidth = clampBorderWidth(widthInput.value);
            widthStepper.sync();
            this.plugin.scheduleRefresh();
        });

        // Keep every field below the switch disabled while the highlighter is off.
        syncDisabledState = () => {
            const enabled = item.enabled !== false;
            const blocked = !enabled || locked;
            grid.toggleClass('is-disabled', blocked);
            select.disabled = blocked;
            widthInput.disabled = blocked;
            widthStepper.setDisabled(blocked);
            bgParts.swatch.disabled = blocked;
            borderParts.swatch.disabled = blocked;
            syncRadiusState();
        };
        syncDisabledState();
    }

    // Compact vertical up/down stepper placed inside a .cc-number-group.
    // Click / tap steps by one; holding repeats quickly after a short delay.
    // Typing directly into the input stays fully supported.
    buildNumberStepper(groupEl, inputEl, { min, max, step = 1, label, onChange }) {
        const stepper = groupEl.createDiv({ cls: 'cc-number-stepper' });

        let disabled = false;
        let holdDelay = null;
        let holdInterval = null;
        let activePointerId = null;
        let activeBtn = null;

        const stopRepeat = () => {
            if (holdDelay !== null) {
                window.clearTimeout(holdDelay);
                holdDelay = null;
            }
            if (holdInterval !== null) {
                window.clearInterval(holdInterval);
                holdInterval = null;
            }
            activePointerId = null;
            activeBtn = null;
            window.removeEventListener('pointerup', stopRepeat, true);
            window.removeEventListener('pointercancel', stopRepeat, true);
            window.removeEventListener('pointermove', onPointerMove, true);
            window.removeEventListener('mouseup', stopRepeat, true);
            window.removeEventListener('blur', stopRepeat);
            document.removeEventListener('pointerup', stopRepeat, true);
            document.removeEventListener('pointercancel', stopRepeat, true);
            document.removeEventListener('mouseup', stopRepeat, true);
        };

        const onPointerMove = (event) => {
            if (activePointerId === null || !activeBtn) return;
            if (event.pointerId !== undefined && event.pointerId !== activePointerId) return;
            const rect = activeBtn.getBoundingClientRect();
            const pad = 4;
            if (
                event.clientX < rect.left - pad ||
                event.clientX > rect.right + pad ||
                event.clientY < rect.top - pad ||
                event.clientY > rect.bottom + pad
            ) {
                stopRepeat();
            }
        };

        const upBtn = stepper.createEl('button', {
            cls: 'cc-step-btn cc-step-up',
            attr: {
                type: 'button',
                'aria-label': `Increase ${label}`,
                title: `Increase ${label} by ${step} (hold to repeat)`,
            },
        });
        setIcon(upBtn, 'chevron-up');

        const downBtn = stepper.createEl('button', {
            cls: 'cc-step-btn cc-step-down',
            attr: {
                type: 'button',
                'aria-label': `Decrease ${label}`,
                title: `Decrease ${label} by ${step} (hold to repeat)`,
            },
        });
        setIcon(downBtn, 'chevron-down');

        const getValue = () => {
            const raw = Number(inputEl.value);
            return Number.isFinite(raw) ? raw : min;
        };

        const sync = () => {
            if (disabled) stopRepeat();
            const value = getValue();
            upBtn.disabled = disabled || value >= max;
            downBtn.disabled = disabled || value <= min;
        };

        const stepOnce = (delta) => {
            if (disabled) return;
            const base = getValue();
            const next = Math.max(min, Math.min(max, base + delta * step));
            if (next === base) {
                sync();
                return;
            }
            inputEl.value = String(next);
            onChange(next);
            sync();
        };

        const bindStepper = (btn, delta) => {
            const startHold = () => {
                // Immediate single step; only schedule auto-repeat for a real
                // hold after the delay. Releasing before then leaves exactly
                // one step and clears the pending timer.
                stepOnce(delta);
                if ((delta > 0 && upBtn.disabled) || (delta < 0 && downBtn.disabled)) return;
                holdDelay = window.setTimeout(() => {
                    holdDelay = null;
                    holdInterval = window.setInterval(() => {
                        if (disabled) {
                            stopRepeat();
                            return;
                        }
                        stepOnce(delta);
                        if ((delta > 0 && upBtn.disabled) || (delta < 0 && downBtn.disabled)) {
                            stopRepeat();
                        }
                    }, 55);
                }, 350);
            };

            btn.addEventListener('pointerdown', (event) => {
                if (event.button !== 0 || disabled) return;
                event.preventDefault();
                // Clear any previous hold first, then register release handlers
                // so pointerup always cancels the delayed/continuous repeat.
                stopRepeat();
                activePointerId = event.pointerId;
                activeBtn = btn;
                window.addEventListener('pointerup', stopRepeat, true);
                window.addEventListener('pointercancel', stopRepeat, true);
                window.addEventListener('pointermove', onPointerMove, true);
                window.addEventListener('mouseup', stopRepeat, true);
                window.addEventListener('blur', stopRepeat);
                document.addEventListener('pointerup', stopRepeat, true);
                document.addEventListener('pointercancel', stopRepeat, true);
                document.addEventListener('mouseup', stopRepeat, true);
                startHold();
            });

            // Direct button listeners back up the window/document listeners: a
            // release, cancel, lost capture, touch end or the pointer leaving
            // the button always stops a pending/pending-repeat hold.
            btn.addEventListener('pointerup', stopRepeat);
            btn.addEventListener('pointercancel', stopRepeat);
            btn.addEventListener('mouseup', stopRepeat);
            btn.addEventListener('mouseleave', stopRepeat);
            btn.addEventListener('lostpointercapture', stopRepeat);
            btn.addEventListener('touchend', stopRepeat);
            btn.addEventListener('touchcancel', stopRepeat);

            // Keyboard activation (Enter/Space) and assistive clicks have
            // detail === 0; pointer clicks are already handled on pointerdown.
            btn.addEventListener('click', (event) => {
                // Any click means the physical press has ended; make sure a
                // pending/active repeat can never survive a release.
                stopRepeat();
                if (event.detail !== 0) return;
                stepOnce(delta);
            });

            btn.addEventListener('contextmenu', (event) => event.preventDefault());
        };

        bindStepper(upBtn, 1);
        bindStepper(downBtn, -1);
        sync();

        return {
            sync,
            setDisabled(value) {
                disabled = value === true;
                sync();
            },
        };
    }

    buildColorControl(control, getColor, setColor) {
        const swatch = control.createEl('button', {
            cls: 'cc-color-swatch',
            attr: { type: 'button', 'aria-label': 'Pick a color', title: 'Pick a color' },
        });
        const hex = control.createSpan({ cls: 'cc-color-hex' });

        const sync = () => {
            const color = getColor();
            swatch.style.backgroundColor = color;
            hex.setText(String(color).toUpperCase());
        };
        sync();

        swatch.addEventListener('click', (event) => {
            event.stopPropagation();
            if (swatch.disabled) return;
            this.openColorPopover(swatch, getColor(), (color) => {
                setColor(color);
                sync();
            });
        });

        return { swatch, sync };
    }

    openColorPopover(anchor, current, onPick) {
        this.closeColorPopover();

        // Render the palette inside the field itself (position: absolute) so it
        // follows the settings scroll and never depends on body-level stacking.
        const host = anchor.closest('.cc-field') || anchor.parentElement || anchor;
        const pop = host.createDiv({ cls: 'cc-color-popover' });
        pop.createDiv({ cls: 'cc-popover-title', text: 'Preset colors' });

        const grid = pop.createDiv({ cls: 'cc-swatch-grid' });
        for (const color of COLOR_PALETTE) {
            const swatch = grid.createEl('button', {
                cls: 'cc-palette-swatch',
                attr: { type: 'button', title: color },
            });
            swatch.style.backgroundColor = color;
            if (String(color).toLowerCase() === String(current).toLowerCase()) {
                swatch.addClass('is-active');
            }
            swatch.addEventListener('click', () => {
                onPick(color);
                this.closeColorPopover();
            });
        }

        const customRow = pop.createDiv({ cls: 'cc-popover-custom' });
        const customBtn = customRow.createEl('button', {
            cls: 'cc-custom-color-btn',
            attr: { type: 'button' },
        });
        customBtn.createSpan({ cls: 'cc-custom-color-dot' });
        customBtn.createSpan({ text: 'Custom color…' });

        const nativeInput = customRow.createEl('input', {
            cls: 'cc-native-color',
            attr: { type: 'color', 'aria-label': 'Custom color' },
        });
        nativeInput.value = isValidHex(current) ? current : '#b1ffff';
        customBtn.addEventListener('click', () => nativeInput.click());
        nativeInput.addEventListener('input', () => onPick(nativeInput.value));
        nativeInput.addEventListener('change', () => {
            onPick(nativeInput.value);
            this.closeColorPopover();
        });

        const isInsidePopover = (event) => {
            if (!event || !event.target) return true;
            return pop.contains(event.target) || anchor.contains(event.target);
        };
        const onOutsideInteraction = (event) => {
            if (isInsidePopover(event)) return;
            // Dismiss without picking a color: the previously selected color
            // stays untouched and the panel closes as soon as the user starts
            // editing any other setting (pointer, mouse, touch or keyboard).
            this.closeColorPopover();
        };
        const onKeyDown = (event) => {
            if (event.key === 'Escape') this.closeColorPopover();
        };

        // Registered synchronously: the pointerdown/mousedown that opened the
        // popover has already finished dispatching, so it cannot re-close the
        // panel, and there is no setTimeout gap during which interactions could
        // slip through unobserved.
        const listenTargets = [document];
        const settingsRoot = this.containerEl;
        if (settingsRoot && settingsRoot.addEventListener) listenTargets.push(settingsRoot);
        const outsideEvents = ['pointerdown', 'mousedown', 'touchstart', 'focusin', 'click', 'input', 'change'];
        for (const target of listenTargets) {
            for (const type of outsideEvents) {
                target.addEventListener(type, onOutsideInteraction, true);
            }
            target.addEventListener('keydown', onKeyDown, true);
        }

        this._popover = {
            el: pop,
            cleanup: () => {
                for (const target of listenTargets) {
                    for (const type of outsideEvents) {
                        target.removeEventListener(type, onOutsideInteraction, true);
                    }
                    target.removeEventListener('keydown', onKeyDown, true);
                }
                pop.remove();
            },
        };
    }

    closeColorPopover() {
        if (!this._popover) return;
        this._popover.cleanup();
        this._popover = null;
    }
}

/* =========================================================================
   Todo Tree right-sidebar view
   ========================================================================= */

class TodoTreeView extends ItemView {
    constructor(leaf, plugin) {
        super(leaf);
        this.plugin = plugin;
        this.expandedHeadings = new Set();
        // Types in "Group by todo type" are expanded by default; this set only
        // tracks the ones the user explicitly collapsed.
        this.collapsedTypes = new Set();
        this.rootExpanded = true;
        this._renderedPath = null;
        this._refreshTimer = null;
        this._dragTypeKey = null;
        this._suppressTypeClick = false;
        this._currentTypeOrder = [];
        this.modeButtons = null;
    }

    getViewType() {
        return VIEW_TYPE_TODO_TREE;
    }

    getDisplayText() {
        return 'Todo Tree';
    }

    getIcon() {
        return TODO_TREE_ICON_ID;
    }

    async onOpen() {
        this.contentEl.empty();
        this.contentEl.addClass('todo-tree-view');

        const toolbar = this.contentEl.createDiv({ cls: 'todo-tree-toolbar' });
        const titleWrap = toolbar.createDiv({ cls: 'todo-tree-title-wrap' });
        const titleIcon = titleWrap.createSpan({ cls: 'todo-tree-title-icon' });
        setIcon(titleIcon, TODO_TREE_ICON_ID);
        titleWrap.createSpan({ cls: 'todo-tree-title', text: 'Todo Tree' });
        this.countEl = titleWrap.createSpan({ cls: 'todo-tree-count', text: '0' });

        const modeSwitch = toolbar.createDiv({ cls: 'todo-tree-mode-switch' });
        const makeModeButton = (mode, iconName, label) => {
            const btn = modeSwitch.createEl('button', {
                cls: 'todo-tree-mode-btn',
                attr: {
                    type: 'button',
                    'aria-label': label,
                    title: label,
                    'aria-pressed': 'false',
                },
            });
            setIcon(btn, iconName);
            btn.addEventListener('click', (event) => {
                event.stopPropagation();
                this.setGroupMode(mode);
            });
            return btn;
        };
        this.modeButtons = {
            // Heading mode follows the note's outline structure; type mode
            // groups todos by todo type, so it reuses the Todo Tree icon.
            heading: makeModeButton('heading', 'list-tree', 'Group by heading'),
            type: makeModeButton('type', TODO_TREE_ICON_ID, 'Group by todo type'),
        };
        this.syncModeButtons();

        const refreshBtn = toolbar.createEl('button', {
            cls: 'todo-tree-icon-button',
            attr: {
                type: 'button',
                'aria-label': 'Refresh Todo Tree',
                title: 'Refresh Todo Tree',
            },
        });
        setIcon(refreshBtn, 'refresh-cw');
        refreshBtn.addEventListener('click', () => this.refreshTree());

        this.listEl = this.contentEl.createDiv({ cls: 'todo-tree-list' });

        this.registerEvent(
            this.app.workspace.on('active-leaf-change', () => this.scheduleRefresh(30))
        );
        this.registerEvent(
            this.app.workspace.on('file-open', () => this.scheduleRefresh(30))
        );
        this.registerEvent(
            this.app.workspace.on('editor-change', () => this.scheduleRefresh(250))
        );
        this.registerEvent(
            this.app.vault.on('modify', (file) => {
                const view = this.plugin.getCurrentMarkdownView();
                if (view && view.file === file) this.scheduleRefresh(200);
            })
        );
        this.registerEvent(
            this.app.metadataCache.on('changed', (file) => {
                const view = this.plugin.getCurrentMarkdownView();
                if (view && view.file === file) this.scheduleRefresh(250);
            })
        );

        this.refreshTree();
    }

    onClose() {
        if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
        this._refreshTimer = null;
    }

    scheduleRefresh(delay = 150) {
        if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
        this._refreshTimer = window.setTimeout(() => {
            this._refreshTimer = null;
            this.refreshTree();
        }, delay);
    }

    getGroupMode() {
        return this.plugin.settings && this.plugin.settings.treeMode === 'type' ? 'type' : 'heading';
    }

    syncModeButtons() {
        if (!this.modeButtons) return;
        const mode = this.getGroupMode();
        for (const key of ['heading', 'type']) {
            const btn = this.modeButtons[key];
            if (!btn) continue;
            const active = key === mode;
            btn.toggleClass('is-active', active);
            btn.setAttribute('aria-pressed', String(active));
        }
    }

    setGroupMode(mode) {
        const next = mode === 'type' ? 'type' : 'heading';
        if (this.plugin.settings.treeMode !== next) {
            this.plugin.settings.treeMode = next;
            void this.plugin.saveSettings();
        }
        this.refreshTree();
    }

    refreshTree() {
        if (!this.listEl) return;
        this.syncModeButtons();

        const view = this.plugin.getCurrentMarkdownView();
        const file = view && view.file;

        if (this._renderedPath !== (file ? file.path : null)) {
            this._renderedPath = file ? file.path : null;
            this.expandedHeadings.clear();
            this.collapsedTypes.clear();
            this.rootExpanded = true;
            this._currentTypeOrder = [];
            this._dragTypeKey = null;
        }

        if (!file) {
            this.countEl.setText('0');
            this.renderEmpty('No active Markdown note.', 'file-question');
            return;
        }

        const compiled = this.plugin.runtime ? this.plugin.runtime.compiled : null;
        if (!compiled || !compiled.entries || compiled.entries.length === 0) {
            this.countEl.setText('0');
            this.renderEmpty('No highlighters enabled.', TODO_TREE_ICON_ID);
            return;
        }

        const text =
            typeof view.getViewData === 'function'
                ? view.getViewData()
                : view.editor
                  ? view.editor.getValue()
                  : '';
        const tree = collectTodosFromText(text, compiled);
        this.countEl.setText(String(tree.total));

        if (tree.total === 0) {
            this.renderEmpty('No todos in this note.', TODO_TREE_ICON_ID);
            return;
        }

        this.listEl.empty();
        const root = this.listEl.createDiv({ cls: 'todo-tree-node todo-tree-root-node' });

        const rootRow = root.createDiv({ cls: 'todo-tree-row todo-tree-root-row' });
        const rootChevron = rootRow.createSpan({ cls: 'todo-tree-chevron' });
        setIcon(rootChevron, 'chevron-right');
        if (this.rootExpanded) rootChevron.addClass('is-expanded');
        const fileIcon = rootRow.createSpan({ cls: 'todo-tree-file-icon' });
        setIcon(fileIcon, 'file-text');
        rootRow.createSpan({
            cls: 'todo-tree-root-label',
            text: file.basename,
            attr: { title: file.path },
        });
        rootRow.createSpan({ cls: 'todo-tree-badge', text: String(tree.total) });
        rootRow.addEventListener('click', () => {
            this.rootExpanded = !this.rootExpanded;
            this.refreshTree();
        });

        if (!this.rootExpanded) return;

        const groupsEl = root.createDiv({ cls: 'todo-tree-children' });

        if (this.getGroupMode() === 'type') {
            this.renderTypeMode(groupsEl, tree, compiled);
            return;
        }
        this._currentTypeOrder = [];

        for (const group of tree.groups) {
            const groupEl = groupsEl.createDiv({ cls: 'todo-tree-node todo-tree-heading-group' });
            const expanded = this.expandedHeadings.has(group.key);

            const headingRow = groupEl.createDiv({ cls: 'todo-tree-row todo-tree-heading-row' });
            const chevron = headingRow.createSpan({ cls: 'todo-tree-chevron' });
            setIcon(chevron, 'chevron-right');
            if (expanded) chevron.addClass('is-expanded');

            if (group.level > 0) {
                headingRow.createSpan({
                    cls: 'todo-tree-heading-level',
                    text: `H${group.level}`,
                });
            }
            headingRow.createSpan({
                cls: 'todo-tree-heading-text',
                text: group.text,
                attr: { title: group.text },
            });
            headingRow.createSpan({
                cls: 'todo-tree-badge',
                text: String(group.items.length),
            });
            headingRow.addEventListener('click', () => {
                if (this.expandedHeadings.has(group.key)) {
                    this.expandedHeadings.delete(group.key);
                } else {
                    this.expandedHeadings.add(group.key);
                }
                this.refreshTree();
            });

            if (!expanded) continue;

            const itemsEl = groupEl.createDiv({ cls: 'todo-tree-children todo-tree-items' });
            for (const item of group.items) {
                itemsEl.appendChild(this.createTodoRow(item));
            }
        }
    }

    renderTypeMode(groupsEl, tree, compiled) {
        const typeGroups = groupTodosByType(
            tree,
            compiled,
            this.plugin.settings ? this.plugin.settings.treeTypeOrder : []
        );
        this._currentTypeOrder = typeGroups.map((group) => group.key);

        for (const group of typeGroups) {
            const expanded = !this.collapsedTypes.has(group.key);
            const groupEl = groupsEl.createDiv({ cls: 'todo-tree-node todo-tree-type-group' });
            const row = groupEl.createDiv({ cls: 'todo-tree-row todo-tree-type-row' });
            row.setAttribute('draggable', 'true');
            row.dataset.typeKey = group.key;
            row.title = 'Click to expand or collapse · Drag to reorder';

            const chevron = row.createSpan({ cls: 'todo-tree-chevron' });
            setIcon(chevron, 'chevron-right');
            if (expanded) chevron.addClass('is-expanded');

            const rawKeyword = String(group.entry.item.keyword || group.key).trim() || group.key;
            const keyword = row.createSpan({
                cls: `${tagClasses(group.entry.item)} todo-tree-type-keyword`,
                text: rawKeyword,
                attr: { title: rawKeyword },
            });
            keyword.setAttribute('style', buildInlineStyle(group.entry.item));
            row.createSpan({ cls: 'todo-tree-badge', text: String(group.items.length) });

            const handle = row.createSpan({
                cls: 'todo-tree-drag-handle',
                attr: { 'aria-hidden': 'true', title: 'Drag to reorder' },
            });
            setIcon(handle, 'grip-vertical');

            row.addEventListener('click', () => {
                if (this._suppressTypeClick) return;
                if (this.collapsedTypes.has(group.key)) {
                    this.collapsedTypes.delete(group.key);
                } else {
                    this.collapsedTypes.add(group.key);
                }
                this.refreshTree();
            });
            this.attachTypeDrag(row, group.key);

            if (!expanded) continue;
            const itemsEl = groupEl.createDiv({ cls: 'todo-tree-children todo-tree-items' });
            for (const item of group.items) {
                itemsEl.appendChild(this.createTodoRow(item));
            }
        }
    }

    attachTypeDrag(row, key) {
        const clearIndicators = () => {
            if (!this.listEl) return;
            this.listEl.querySelectorAll('.todo-tree-type-row').forEach((el) => {
                el.removeClass('is-dragging');
                el.removeClass('is-drop-before');
                el.removeClass('is-drop-after');
            });
        };

        row.addEventListener('dragstart', (event) => {
            if (!event.dataTransfer) return;
            event.stopPropagation();
            this._dragTypeKey = key;
            this._suppressTypeClick = true;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', key);
            row.addClass('is-dragging');
        });

        row.addEventListener('dragend', () => {
            this._dragTypeKey = null;
            clearIndicators();
            window.setTimeout(() => {
                this._suppressTypeClick = false;
            }, 80);
        });

        row.addEventListener('dragover', (event) => {
            if (!this._dragTypeKey || this._dragTypeKey === key) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            const rect = row.getBoundingClientRect();
            const before = event.clientY < rect.top + rect.height / 2;
            row.toggleClass('is-drop-before', before);
            row.toggleClass('is-drop-after', !before);
        });

        row.addEventListener('dragleave', (event) => {
            if (event.relatedTarget && row.contains(event.relatedTarget)) return;
            row.removeClass('is-drop-before');
            row.removeClass('is-drop-after');
        });

        row.addEventListener('drop', (event) => {
            if (!this._dragTypeKey || this._dragTypeKey === key) return;
            event.preventDefault();
            event.stopPropagation();
            const rect = row.getBoundingClientRect();
            const before = event.clientY < rect.top + rect.height / 2;
            const fromKey = this._dragTypeKey;
            this._dragTypeKey = null;
            clearIndicators();
            window.setTimeout(() => {
                this._suppressTypeClick = false;
            }, 120);

            const nextOrder = moveTypeKey(this._currentTypeOrder, fromKey, key, before);
            if (nextOrder.join('\u0000') === this._currentTypeOrder.join('\u0000')) return;
            this._currentTypeOrder = nextOrder;
            void this.plugin.setTodoTreeTypeOrder(nextOrder);
            this.refreshTree();
        });
    }

    createTodoRow(item) {
        const row = document.createElement('div');
        row.className = 'todo-tree-row todo-tree-item-row';
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        row.title = item.fullLine || `${item.matched} ${item.rest}`.trim();

        const keyword = document.createElement('span');
        keyword.className = `${tagClasses(item.entry.item)} todo-tree-keyword`;
        keyword.setAttribute('style', buildInlineStyle(item.entry.item));
        keyword.textContent = item.matched;
        row.appendChild(keyword);

        const content = document.createElement('span');
        content.className = 'todo-tree-content';
        content.textContent = item.summary || '';
        if (item.summary) content.title = item.rest || item.summary;
        row.appendChild(content);

        const jump = () => {
            const view = this.plugin.getCurrentMarkdownView();
            if (view) this.plugin.revealInEditor(view, item.line, item.ch);
        };
        row.addEventListener('click', jump);
        row.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                jump();
            }
        });
        return row;
    }

    renderEmpty(message, iconName) {
        this.listEl.empty();
        const empty = this.listEl.createDiv({ cls: 'todo-tree-empty' });
        const icon = empty.createDiv({ cls: 'todo-tree-empty-icon' });
        setIcon(icon, iconName);
        empty.createSpan({ text: message });
    }
}

/* =========================================================================
   Plugin
   ========================================================================= */

module.exports = class TodoHighlighterPlugin extends Plugin {
    async onload() {
        await this.loadSettings();

        addIcon(TODO_TREE_ICON_ID, TODO_TREE_ICON_SVG);
        this.runtime = { compiled: buildMatcher(this.settings) };
        this.registerEditorExtension(buildEditorExtension(this.runtime));

        this.registerMarkdownPostProcessor((el) => {
            decorateReadingView(el, this.runtime.compiled);
        });

        this.lastMarkdownView = this.app.workspace.getActiveViewOfType(MarkdownView);
        this.registerEvent(
            this.app.workspace.on('active-leaf-change', (leaf) => {
                if (leaf && leaf.view instanceof MarkdownView) {
                    this.lastMarkdownView = leaf.view;
                }
            })
        );

        this.registerView(VIEW_TYPE_TODO_TREE, (leaf) => new TodoTreeView(leaf, this));
        this.addRibbonIcon(TODO_TREE_ICON_ID, 'Open Todo Tree', () => {
            void this.activateView();
        });
        this.addCommand({
            id: 'open-todo-tree',
            name: 'Open Todo Tree',
            callback: () => {
                void this.activateView();
            },
        });

        this.addSettingTab(new TodoHighlighterSettingTab(this.app, this));

        // Auto-open the Todo Tree when the plugin loads and the tab is missing
        // (first install, plugin reload/update, re-enable) unless the user
        // deliberately closed the tab. `layout-change` detection is only armed
        // after the layout has finished restoring so startup/shutdown never
        // counts as a user close.
        this._treeReady = false;
        this._hadTreeLeaf = false;
        this.registerEvent(
            this.app.workspace.on('layout-change', () => {
                if (!this._treeReady) return;
                const hasTree = this.app.workspace.getLeavesOfType(VIEW_TYPE_TODO_TREE).length > 0;
                if (hasTree) {
                    this._hadTreeLeaf = true;
                    if (this.settings.treeDismissed) {
                        this.settings.treeDismissed = false;
                        void this.saveSettings();
                    }
                } else if (this._hadTreeLeaf) {
                    this._hadTreeLeaf = false;
                    this.settings.treeDismissed = true;
                    void this.saveSettings();
                }
            })
        );

        this.app.workspace.onLayoutReady(() => {
            this._treeReady = true;
            this._hadTreeLeaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_TODO_TREE).length > 0;
            if (this._hadTreeLeaf && this.settings.treeDismissed) {
                this.settings.treeDismissed = false;
                void this.saveSettings();
            }
            void this.ensureTodoTreeOpen();
        });
    }

    async loadSettings() {
        const saved = await this.loadData();
        const hasSavedItems = Boolean(saved && Array.isArray(saved.items));
        let items = (hasSavedItems ? saved.items : defaultItems()).map((raw) => {
            const item = normalizeItem(raw);
            // Legacy data.json entries predate the `preset` flag: classify
            // them by whether the keyword is a built-in preset.
            if (hasSavedItems && (!raw || typeof raw.preset !== 'boolean')) {
                item.preset = BUILTIN_PRESET_KEY_SET.has(normalizeKeyword(item.keyword).toLowerCase());
            }
            return item;
        });
        const seedVersion = hasSavedItems
            ? (saved && Number.isFinite(saved.presetSeedVersion) ? saved.presetSeedVersion : 1)
            : PRESET_SEED_VERSION;

        let shouldPersist = false;
        if (seedVersion < PRESET_SEED_VERSION) {
            const merged = mergeBuiltinPresets(items);
            items = merged.items;
            shouldPersist = merged.changed;
        }

        this.settings = {
            items,
            treeDismissed: saved && saved.treeDismissed === true,
            treeMode: saved && saved.treeMode === 'type' ? 'type' : 'heading',
            treeTypeOrder:
                saved && Array.isArray(saved.treeTypeOrder)
                    ? saved.treeTypeOrder.filter((key) => typeof key === 'string' && key)
                    : [],
            presetSeedVersion: PRESET_SEED_VERSION,
        };

        if (shouldPersist || (hasSavedItems && seedVersion < PRESET_SEED_VERSION)) {
            await this.saveSettings();
        }
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }

    // Reorder types for "Group by todo type". Visible types are stored in the
    // dragged order; previously saved but currently absent types keep their
    // relative order after them so they do not jump back to alphabetical order.
    setTodoTreeTypeOrder(order) {
        const next = [];
        const seen = new Set();
        const add = (key) => {
            if (typeof key !== 'string' || !key || seen.has(key)) return;
            seen.add(key);
            next.push(key);
        };
        for (const key of Array.isArray(order) ? order : []) add(key);
        for (const key of this.settings.treeTypeOrder) add(key);
        this.settings.treeTypeOrder = next;
        return this.saveSettings();
    }

    /* ---- Todo Tree sidebar ---- */

    async activateView() {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(VIEW_TYPE_TODO_TREE)[0];
        if (!leaf) {
            if (typeof workspace.ensureSideLeaf === 'function') {
                leaf = await workspace.ensureSideLeaf(VIEW_TYPE_TODO_TREE, 'right', {
                    active: true,
                    reveal: true,
                });
            } else {
                leaf = workspace.getRightLeaf(false);
                if (!leaf) return;
                await leaf.setViewState({ type: VIEW_TYPE_TODO_TREE, active: true });
            }
        }
        if (leaf) workspace.revealLeaf(leaf);
        this._hadTreeLeaf = Boolean(leaf);
        if (this.settings.treeDismissed) {
            this.settings.treeDismissed = false;
            await this.saveSettings();
        }
    }

    // Open the sidebar tab when the plugin loads and no tab exists. If the user
    // closes the tab manually, `layout-change` persists treeDismissed = true and
    // this no longer reopens it; using the ribbon icon or command opens it again
    // and clears the flag.
    async ensureTodoTreeOpen() {
        if (this.settings.treeDismissed) return;
        if (this.app.workspace.getLeavesOfType(VIEW_TYPE_TODO_TREE).length > 0) return;
        await this.activateView();
    }

    getCurrentMarkdownView() {
        const active = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (active) return active;
        const last = this.lastMarkdownView;
        if (last && last.file) {
            const stillOpen = this.app.workspace
                .getLeavesOfType('markdown')
                .some((leaf) => leaf.view === last);
            if (stillOpen) return last;
        }
        const leaves = this.app.workspace.getLeavesOfType('markdown');
        for (const leaf of leaves) {
            if (leaf.view instanceof MarkdownView && leaf.view.file) return leaf.view;
        }
        return null;
    }

    revealInEditor(view, line, ch) {
        try {
            const editor = view && view.editor;
            if (!editor) return;
            const pos = { line, ch };
            editor.setCursor(pos);
            editor.scrollIntoView({ from: pos, to: pos }, true);
            editor.focus();
        } catch (error) {
            console.error('Todo Highlighter: failed to reveal todo', error);
        }
    }

    refreshTodoTreeViews() {
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_TODO_TREE)) {
            if (leaf.view instanceof TodoTreeView) leaf.view.refreshTree();
        }
    }

    /**
     * Refresh everything after a settings change:
     * - rebuild the matcher
     * - update existing editor views via a no-op transaction with refreshEffect
     * - let new editors pick up runtime.compiled in their constructor
     * - re-render reading views
     */
    scheduleRefresh() {
        if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
        this._refreshTimer = window.setTimeout(() => {
            this._refreshTimer = null;
            this.refreshHighlights();
        }, 150);
    }

    async refreshHighlights() {
        this.runtime.compiled = buildMatcher(this.settings);
        this.refreshTodoTreeViews();
        this.app.workspace.iterateAllLeaves((leaf) => {
            const view = leaf.view;
            if (view instanceof MarkdownView) {
                const cm = view.editor && view.editor.cm;
                if (cm) {
                    cm.dispatch({ effects: refreshEffect.of(null) });
                }
            }
        });
        await this.saveSettings();
        this.app.workspace.iterateAllLeaves((leaf) => {
            const view = leaf.view;
            if (view instanceof MarkdownView && view.getMode() === 'preview') {
                view.previewMode.rerender(true);
            }
        });
    }

    onunload() {
        this._treeReady = false;
        if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
    }
};
