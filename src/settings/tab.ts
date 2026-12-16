import { App, PluginSettingTab, setIcon, type SettingDefinitionItem } from 'obsidian';
import { MAX_RADIUS, MIN_RADIUS } from '../core/constants';
import { keywordNeedsSymbolWarning, normalizeKeyword } from '../core/keyword';
import { resetBuiltinPresets } from '../core/presets';
import {
	clampBorderWidth,
	clampRadius,
	defaultRadiusFor,
	normalizeStyle,
	supportsCustomRadius,
} from '../core/style';
import type { HighlightStyle, MarkerItem } from '../core/types';
import type MarkerHighlighterPlugin from '../main';
import { buildColorControl, ColorPopoverManager } from './color-control';
import { buildNumberStepper } from './number-stepper';

type SectionKey = 'custom' | 'presets';

export class MarkerHighlighterSettingTab extends PluginSettingTab {
	plugin: MarkerHighlighterPlugin;
	private colorPopover = new ColorPopoverManager();
	private settingsRoot: HTMLElement | null = null;
	// Presets are read-only until the user explicitly unlocks editing.
	private presetsUnlocked = false;
	// Collapsible section state (custom first, presets second).
	private collapsedSections: Record<SectionKey, boolean> = {
		custom: false,
		presets: false,
	};

	constructor(app: App, plugin: MarkerHighlighterPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				name: 'Marker Highlighter',
				desc: 'Highlight keywords in notes without changing the text. Each marker has its own keyword, background color, border and style preset.',
				aliases: ['Custom markers', 'Built-in presets', 'Marker Tree', 'Highlight keywords'],
				render: (setting) => {
					const root = setting.settingEl;
					root.classList.remove('setting-item');
					this.renderSettings(root);
					return () => {
						this.closeColorPopover();
						if (this.settingsRoot === root) this.settingsRoot = null;
					};
				},
			},
		];
	}

	display(): void {
		this.renderSettings(this.containerEl);
	}

	private rerender(): void {
		this.renderSettings(this.settingsRoot ?? this.containerEl);
	}

	private renderSettings(root: HTMLElement): void {
		this.closeColorPopover();
		this.settingsRoot = root;
		root.empty();
		root.addClass('cc-settings');
		const containerEl = root;

		const headerRow = containerEl.createDiv({ cls: 'cc-settings-header' });
		headerRow.createEl('p', {
			cls: 'setting-item-description',
			text: 'Highlight keywords in notes without changing the text. Each marker has its own keyword, background color, border and style preset.',
		});
		const loadedVersion =
			this.plugin && this.plugin.manifest ? this.plugin.manifest.version : '';
		if (loadedVersion) {
			headerRow.createSpan({
				cls: 'cc-settings-version',
				text: `v${loadedVersion}`,
				attr: {
					title:
						'Loaded plugin version — fully reload Obsidian after updating plugin files',
				},
			});
		}

		const entries = this.plugin.settings.items.map((item, index) => ({ item, index }));
		const presetEntries = entries.filter(({ item }) => item.preset === true);
		const customEntries = entries.filter(({ item }) => item.preset !== true);

		// Both sections are collapsible; clicking the title area toggles the body.
		const makeSection = (
			key: SectionKey,
			title: string,
			count: number,
			desc: string
		): { actions: HTMLDivElement; body: HTMLDivElement | null } => {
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
			const toggleTitleRow = toggle.createDiv({ cls: 'cc-section-title-row' });
			const chevron = toggleTitleRow.createSpan({ cls: 'cc-section-chevron' });
			setIcon(chevron, 'chevron-right');
			if (!collapsed) chevron.addClass('is-expanded');
			toggleTitleRow.createSpan({ cls: 'cc-section-title', text: title });
			toggleTitleRow.createSpan({ cls: 'cc-section-count', text: String(count) });
			toggle.createDiv({ cls: 'cc-section-desc', text: desc });

			const toggleSection = () => {
				this.collapsedSections[key] = !this.collapsedSections[key];
				this.rerender();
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

		/* ---- Section 1: user-defined markers (always editable) ---- */
		const custom = makeSection(
			'custom',
			'Custom markers',
			customEntries.length,
			'Your own markers are always editable. Use Add marker to create one right below; click this header to collapse or expand the section.'
		);
		const addBtn = custom.actions.createEl('button', {
			cls: 'cc-section-btn is-cta',
			attr: { type: 'button', 'aria-label': 'Add a new custom marker' },
		});
		const addIcon = addBtn.createSpan({ cls: 'cc-section-btn-icon' });
		setIcon(addIcon, 'plus');
		addBtn.createSpan({ text: 'Add marker' });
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
			this.rerender();
			const card = this.containerEl.querySelector<HTMLElement>(
				`.cc-setting-card[data-index="${newIndex}"]`
			);
			if (!card) return;
			if (typeof card.scrollIntoView === 'function') {
				card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
			}
			const keywordInput = card.querySelector<HTMLInputElement>(
				'.cc-keyword-field input'
			);
			if (keywordInput) keywordInput.focus({ preventScroll: true });
		});

		if (custom.body) {
			if (customEntries.length === 0) {
				custom.body.createDiv({
					cls: 'cc-section-empty',
					text: 'No custom markers yet. Click Add marker to create one.',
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
			this.closeColorPopover();
			this.plugin.settings.items = resetBuiltinPresets(this.plugin.settings.items);
			this.presetsUnlocked = false;
			this.plugin.scheduleRefresh();
			this.rerender();
		});

		const unlockBtn = presets.actions.createEl('button', {
			cls: `cc-section-btn is-cta${this.presetsUnlocked ? ' is-active' : ''}`,
			attr: {
				type: 'button',
				'aria-pressed': String(this.presetsUnlocked),
				title: this.presetsUnlocked
					? 'Lock built-in presets'
					: 'Unlock built-in presets for editing',
			},
		});
		const unlockIcon = unlockBtn.createSpan({ cls: 'cc-section-btn-icon' });
		setIcon(unlockIcon, this.presetsUnlocked ? 'check' : 'pencil');
		unlockBtn.createSpan({ text: this.presetsUnlocked ? 'Done' : 'Edit presets' });
		unlockBtn.addEventListener('click', () => {
			this.presetsUnlocked = !this.presetsUnlocked;
			this.rerender();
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

	hide(): void {
		this.closeColorPopover();
		this.presetsUnlocked = false;
		this.settingsRoot = null;
	}

	renderItem(
		containerEl: HTMLElement,
		item: MarkerItem,
		index: number,
		locked = false
	): void {
		const card = containerEl.createDiv({
			cls: `cc-setting-card${locked ? ' is-locked' : ''}`,
		});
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
		let syncKeywordWarning: (() => void) | null = null;
		if (locked) {
			keywordInput.title = 'Preset locked — click Edit presets to modify';
		} else {
			keywordInput.addEventListener('input', () => {
				this.closeColorPopover();
				item.keyword = keywordInput.value;
				// Editing the keyword clears an earlier "Ignore" acknowledgement
				// so the warning is re-evaluated for the new value.
				if (item.ignoreKeywordWarning) item.ignoreKeywordWarning = false;
				syncKeywordWarning?.();
				this.plugin.scheduleRefresh();
			});
		}

		const actions = headRow.createDiv({ cls: 'cc-card-actions' });

		const toggle = actions.createEl('button', {
			cls: 'cc-switch',
			attr: { type: 'button', role: 'switch', 'aria-label': 'Enable this marker' },
		});
		toggle.createSpan({ cls: 'cc-switch-thumb' });
		let syncDisabledState: (() => void) | null = null;
		const syncToggle = () => {
			const on = item.enabled !== false;
			toggle.toggleClass('is-enabled', on);
			toggle.setAttribute('aria-checked', String(on));
			toggle.setAttribute(
				'title',
				on ? 'Enabled — click to disable' : 'Disabled — click to enable'
			);
			syncDisabledState?.();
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
				attr: {
					type: 'button',
					'aria-label': 'Delete this marker',
					title: 'Delete this marker',
				},
			});
			setIcon(deleteBtn, 'trash-2');
			deleteBtn.addEventListener('click', () => {
				this.plugin.settings.items.splice(index, 1);
				this.plugin.scheduleRefresh();
				this.rerender();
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
				syncKeywordWarning?.();
				this.plugin.scheduleRefresh();
			});

			const ignoreBtn = warningActions.createEl('button', {
				cls: 'cc-warning-btn',
				text: 'Ignore',
				attr: {
					type: 'button',
					title: 'Keep this keyword as-is and hide this warning',
				},
			});
			ignoreBtn.addEventListener('click', () => {
				item.ignoreKeywordWarning = true;
				syncKeywordWarning?.();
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
		const styleOptions: Array<[HighlightStyle, string]> = [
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
		const radiusStepper = buildNumberStepper(radiusGroup, radiusInput, {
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
		const bgParts = buildColorControl(
			bgControl,
			() => item.color,
			(color) => {
				item.color = color;
				this.plugin.scheduleRefresh();
			},
			this.colorPopover,
			this.containerEl
		);

		// Border color + width
		const borderField = grid.createDiv({ cls: 'cc-field' });
		borderField.createDiv({ cls: 'cc-field-label', text: 'Border' });
		const borderControl = borderField.createDiv({ cls: 'cc-border-control' });
		const borderParts = buildColorControl(
			borderControl,
			() => item.borderColor,
			(color) => {
				item.borderColor = color;
				this.plugin.scheduleRefresh();
			},
			this.colorPopover,
			this.containerEl
		);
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
		const widthStepper = buildNumberStepper(widthGroup, widthInput, {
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

		// Keep every field below the switch disabled while the marker is off.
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

	private closeColorPopover(): void {
		this.colorPopover.close();
	}
}
