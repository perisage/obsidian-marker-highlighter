const { Plugin, PluginSettingTab, Setting, MarkdownView, setIcon } = require('obsidian');
const { ViewPlugin, MatchDecorator, Decoration } = require('@codemirror/view');
const { StateEffect } = require('@codemirror/state');

/* =========================================================================
   Defaults & constants
   ========================================================================= */

const STYLE_PRESETS = ['realistic', 'rounded', 'square', 'pill'];

// Styles whose corner radius is user-configurable. Realistic and square keep
// their fixed, signature corner shapes so no radius field is shown for them.
const STYLES_WITH_RADIUS = ['rounded', 'pill'];

// Default radius (px) for the styles that expose the radius option.
const DEFAULT_RADIUS = { rounded: 8, pill: 999 };
const MIN_RADIUS = 0;
const MAX_RADIUS = 999;

// Built-in preset swatches offered by the color picker popover.
const COLOR_PALETTE = [
    '#b1ffff',
    '#a9d6ff',
    '#d7c4ff',
    '#fdbfff',
    '#ffb3b3',
    '#ffd0a6',
    '#ffe58a',
    '#c9f2a1',
    '#b1f2d0',
    '#d5d5d5',
];

// Used to force existing editor views to rebuild their decorations after a
// settings change (MatchDecorator is bound to a specific query when created).
const refreshEffect = StateEffect.define();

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
            borderColor: '#b070b4',
            borderWidth: 0,
            style: 'realistic',
            enabled: true,
        },
        {
            keyword: 'WIP:',
            color: '#f24b4b',
            borderColor: '#9e2d2d',
            borderWidth: 0,
            style: 'realistic',
            enabled: true,
        },
    ];
}

/* =========================================================================
   Helpers
   ========================================================================= */

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Users may type "TODO" or "TODO:"; trailing colon(s) are stripped so both
// "TODO" and "TODO:" (plus full-width "：") are matched by the same keyword.
function normalizeKeyword(raw) {
    return String(raw || '').trim().replace(/[:：]+$/, '');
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
        if (!core || seen.has(core)) continue;
        seen.add(core);
        entries.push({ core, item });
    }

    // Longer keywords first so "URGENT" wins over "URGE" if both are configured.
    entries.sort((a, b) => b.core.length - a.core.length);

    if (entries.length === 0) {
        return { regexp: null, test: null, entries };
    }

    const alternatives = entries.map(({ core }) => `(${escapeRegExp(core)})`).join('|');
    const source = `(?<![A-Za-z0-9_])(?:${alternatives})(?![A-Za-z0-9_])[:：]?`;
    return {
        regexp: new RegExp(source, 'g'),
        test: new RegExp(source),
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
    const re = new RegExp(compiled.regexp.source, 'g');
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
    }

    display() {
        this.closeColorPopover();
        const { containerEl } = this;
        containerEl.empty();
        containerEl.addClass('cc-settings');

        containerEl.createEl('h2', { text: 'Todo Highlighter' });
        containerEl.createEl('p', {
            cls: 'setting-item-description',
            text: 'Highlight keywords in notes without changing the text. Each highlighter has its own keyword, background color, border and style preset.',
        });

        // Actions stay at the top so adding / resetting does not require scrolling.
        new Setting(containerEl)
            .setName('Highlighters')
            .setDesc('Add a new custom highlighter or restore the built-in TODO / FIXME / WIP presets.')
            .addButton((button) =>
                button
                    .setButtonText('Add highlighter')
                    .setCta()
                    .onClick(() => {
                        this.plugin.settings.items.push({
                            keyword: '',
                            color: '#fff3a3',
                            borderColor: '#9a8a3c',
                            borderWidth: 0,
                            style: 'rounded',
                            radius: defaultRadiusFor('rounded'),
                            enabled: true,
                        });
                        this.plugin.scheduleRefresh();
                        this.display();
                    })
            )
            .addButton((button) =>
                button
                    .setButtonText('Reset to defaults')
                    .onClick(() => {
                        this.plugin.settings.items = defaultItems();
                        this.plugin.scheduleRefresh();
                        this.display();
                    })
            );

        this.plugin.settings.items.forEach((item, index) => {
            this.renderItem(containerEl, item, index);
        });
    }

    hide() {
        this.closeColorPopover();
    }

    renderItem(containerEl, item, index) {
        const card = containerEl.createDiv({ cls: 'cc-setting-card' });

        /* ---- Row 1: keyword + enable switch + delete ---- */
        const headRow = card.createDiv({ cls: 'cc-keyword-row' });

        const keywordField = headRow.createDiv({ cls: 'cc-keyword-field' });
        keywordField.createDiv({ cls: 'cc-field-label', text: 'Keyword' });
        const keywordInput = keywordField.createEl('input', {
            cls: 'cc-text-input',
            attr: { type: 'text', placeholder: 'e.g. TODO:', spellcheck: 'false' },
        });
        keywordInput.value = item.keyword;
        keywordInput.addEventListener('input', () => {
            item.keyword = keywordInput.value;
            this.plugin.scheduleRefresh();
        });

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
            item.enabled = item.enabled === false;
            syncToggle();
            this.plugin.scheduleRefresh();
        });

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

        const syncRadiusState = () => {
            const supported = supportsCustomRadius(item.style);
            const enabled = item.enabled !== false;
            radiusInput.disabled = !supported || !enabled;
            radiusField.toggleClass('is-disabled', !supported);
            radiusField.setAttribute(
                'title',
                supported ? 'Corner radius in px' : 'This style has a fixed corner shape'
            );
        };
        syncRadiusState();
        radiusInput.addEventListener('input', () => {
            if (!supportsCustomRadius(item.style)) return;
            item.radius = clampRadius(radiusInput.value, defaultRadiusFor(item.style));
            this.plugin.scheduleRefresh();
        });

        select.addEventListener('change', () => {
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
        widthInput.addEventListener('input', () => {
            item.borderWidth = clampBorderWidth(widthInput.value);
            this.plugin.scheduleRefresh();
        });

        // Keep every field below the switch disabled while the highlighter is off.
        syncDisabledState = () => {
            const enabled = item.enabled !== false;
            grid.toggleClass('is-disabled', !enabled);
            select.disabled = !enabled;
            widthInput.disabled = !enabled;
            bgParts.swatch.disabled = !enabled;
            borderParts.swatch.disabled = !enabled;
            syncRadiusState();
        };
        syncDisabledState();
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

        const onPointerDown = (event) => {
            if (pop.contains(event.target) || anchor.contains(event.target)) return;
            this.closeColorPopover();
        };
        const onKeyDown = (event) => {
            if (event.key === 'Escape') this.closeColorPopover();
        };

        // Defer registration so the click that opened the popover does not close it.
        const timer = window.setTimeout(() => {
            document.addEventListener('mousedown', onPointerDown, true);
            document.addEventListener('keydown', onKeyDown, true);
        }, 0);

        this._popover = {
            el: pop,
            cleanup: () => {
                window.clearTimeout(timer);
                document.removeEventListener('mousedown', onPointerDown, true);
                document.removeEventListener('keydown', onKeyDown, true);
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
   Plugin
   ========================================================================= */

module.exports = class TodoHighlighterPlugin extends Plugin {
    async onload() {
        await this.loadSettings();

        this.runtime = { compiled: buildMatcher(this.settings) };
        this.registerEditorExtension(buildEditorExtension(this.runtime));

        this.registerMarkdownPostProcessor((el) => {
            decorateReadingView(el, this.runtime.compiled);
        });

        this.addSettingTab(new TodoHighlighterSettingTab(this.app, this));
    }

    async loadSettings() {
        const saved = await this.loadData();
        const source = saved && Array.isArray(saved.items) ? saved.items : defaultItems();
        this.settings = { items: source.map(normalizeItem) };
    }

    async saveSettings() {
        await this.saveData(this.settings);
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
        if (this._refreshTimer) window.clearTimeout(this._refreshTimer);
    }
};
