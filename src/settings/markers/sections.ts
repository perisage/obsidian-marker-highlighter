import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import type { MarkerItem } from '../../core/types';
import { toggleFlag } from '../../core/ui-state';
import { renderMarkerCard, type SectionKey, type SettingsController } from './editor';
import { renderExclusionSettings } from './exclusions';
import { renderMatchTester } from './match-tester';

function describeSection(
	controller: SettingsController,
	key: SectionKey
): string {
	if (key === 'custom') return t('settings.customDesc');
	return controller.presetsUnlocked
		? t('settings.presetsDescUnlocked')
		: t('settings.presetsDescLocked');
}

function sectionTitle(key: SectionKey): string {
	return key === 'custom' ? t('settings.customTitle') : t('settings.presetsTitle');
}

export function renderHeaderContent(
	controller: SettingsController,
	containerEl: HTMLElement
): void {
	const headerRow = containerEl.createDiv({ cls: 'cc-settings-header' });
	headerRow.createEl('p', {
		cls: 'setting-item-description',
		text: t('settings.headerDesc'),
	});
	const loadedVersion =
		controller.plugin && controller.plugin.manifest
			? controller.plugin.manifest.version
			: '';
	if (loadedVersion) {
		headerRow.createSpan({
			cls: 'cc-settings-version',
			text: `v${loadedVersion}`,
			attr: {
				title: t('settings.versionTitle'),
			},
		});
	}
	renderConfigTools(controller, containerEl);
	if (controller.shouldShowPresetUpdateNotice()) {
		renderPresetUpdateNotice(controller, containerEl);
	}
}

function renderConfigTools(
	controller: SettingsController,
	containerEl: HTMLElement
): void {
	const tools = containerEl.createDiv({ cls: 'cc-settings-tools' });
	const exportBtn = tools.createEl('button', {
		cls: 'cc-section-btn',
		attr: { type: 'button', title: t('settings.exportTitle') },
	});
	const exportIcon = exportBtn.createSpan({ cls: 'cc-section-btn-icon' });
	setIcon(exportIcon, 'upload');
	exportBtn.createSpan({ text: t('settings.exportConfig') });
	exportBtn.addEventListener('click', () => controller.exportConfig());

	const importBtn = tools.createEl('button', {
		cls: 'cc-section-btn',
		attr: { type: 'button', title: t('settings.importModalTitle') },
	});
	const importIcon = importBtn.createSpan({ cls: 'cc-section-btn-icon' });
	setIcon(importIcon, 'download');
	importBtn.createSpan({ text: t('settings.importConfig') });
	importBtn.addEventListener('click', () => controller.openImportConfig());
}

function renderPresetUpdateNotice(
	controller: SettingsController,
	containerEl: HTMLElement
): void {
	const notice = containerEl.createDiv({ cls: 'cc-preset-notice' });
	const icon = notice.createSpan({ cls: 'cc-preset-notice-icon' });
	setIcon(icon, 'info');
	const body = notice.createDiv({ cls: 'cc-preset-notice-body' });
	body.createDiv({
		cls: 'cc-preset-notice-text',
		text: t('settings.presetUpdateNotice'),
	});
	const actions = body.createDiv({ cls: 'cc-preset-notice-actions' });
	const applyBtn = actions.createEl('button', {
		cls: 'cc-section-btn is-cta',
		text: t('settings.resetDefaults'),
		attr: { type: 'button' },
	});
	applyBtn.addEventListener('click', () => controller.confirmResetPresets());
	const dismissBtn = actions.createEl('button', {
		cls: 'cc-section-btn',
		text: t('settings.presetUpdateDismiss'),
		attr: { type: 'button' },
	});
	dismissBtn.addEventListener('click', () =>
		controller.dismissPresetUpdateNotice()
	);
}

export function renderHeaderDefinition(
	controller: SettingsController,
	host: HTMLElement
): void {
	host.empty();
	host.removeClass('setting-item');
	host.addClass('cc-settings', 'cc-header-definition');
	renderHeaderContent(controller, host);
}

function buildSectionHeader(
	controller: SettingsController,
	section: HTMLElement,
	key: SectionKey,
	count: number,
	withActions: boolean,
	withBody = true
): { actions: HTMLDivElement; body: HTMLDivElement | null } {
	const collapsed = controller.collapsedSections[key] === true;
	const header = section.createDiv({ cls: 'cc-section-header' });
	const toggle = header.createDiv({
		cls: 'cc-section-info cc-section-toggle',
		attr: {
			role: 'button',
			tabindex: '0',
			'aria-expanded': String(!collapsed),
			title: collapsed
				? t('settings.expandSection')
				: t('settings.collapseSection'),
		},
	});
	const toggleTitleRow = toggle.createDiv({ cls: 'cc-section-title-row' });
	const chevron = toggleTitleRow.createSpan({ cls: 'cc-section-chevron' });
	setIcon(chevron, 'chevron-right');
	if (!collapsed) chevron.addClass('is-expanded');
	toggleTitleRow.createSpan({
		cls: 'cc-section-title',
		text: sectionTitle(key),
	});
	toggleTitleRow.createSpan({ cls: 'cc-section-count', text: String(count) });
	toggle.createDiv({
		cls: 'cc-section-desc',
		text: describeSection(controller, key),
	});

	const toggleSection = () => {
		toggleFlag(controller.collapsedSections, key);
		controller.rerender();
	};
	toggle.addEventListener('click', toggleSection);
	toggle.addEventListener('keydown', (event) => {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			toggleSection();
		}
	});

	const actions = header.createDiv({ cls: 'cc-section-actions' });
	if (!withActions) actions.setAttribute('aria-hidden', 'true');
	const body =
		withBody && !collapsed
			? section.createDiv({ cls: 'cc-section-body' })
			: null;
	return { actions, body };
}

/** Declarative-mode section header row (cards render as separate definitions). */
export function renderSectionHeaderDefinition(
	controller: SettingsController,
	host: HTMLElement,
	key: SectionKey
): void {
	host.empty();
	host.removeClass('setting-item');
	host.addClass('cc-settings', 'cc-section-definition');
	const entries = controller.plugin.settings.items;
	const count =
		key === 'custom'
			? entries.filter((item) => item.preset !== true).length +
				(controller.pendingDraft ? 1 : 0)
			: entries.filter((item) => item.preset === true).length;
	const section = host.createDiv({
		cls: `cc-section cc-section-${key} cc-section-header-only`,
	});
	const collapsed = controller.collapsedSections[key] === true;
	const { actions } = buildSectionHeader(
		controller,
		section,
		key,
		count,
		true,
		false
	);
	if (key === 'custom') renderCustomActions(controller, actions);
	else renderPresetActions(controller, actions);
	if (count === 0 && !collapsed) {
		section.createDiv({
			cls: 'cc-section-empty',
			text:
				key === 'custom'
					? t('settings.emptyCustom')
					: t('settings.emptyPresets'),
		});
	}
}

function renderCustomActions(
	controller: SettingsController,
	actions: HTMLDivElement
): void {
	const addBtn = actions.createEl('button', {
		cls: 'cc-section-btn is-cta',
		attr: { type: 'button', 'aria-label': t('settings.addMarkerAria') },
	});
	const addIcon = addBtn.createSpan({ cls: 'cc-section-btn-icon' });
	setIcon(addIcon, 'plus');
	addBtn.createSpan({ text: t('settings.addMarker') });
	addBtn.addEventListener('click', () => controller.handleAddMarker());
}

function renderPresetActions(
	controller: SettingsController,
	actions: HTMLDivElement
): void {
	const resetBtn = actions.createEl('button', {
		cls: 'cc-section-btn',
		attr: { type: 'button', title: t('settings.resetDefaultsTitle') },
	});
	const resetIcon = resetBtn.createSpan({ cls: 'cc-section-btn-icon' });
	setIcon(resetIcon, 'rotate-ccw');
	resetBtn.createSpan({ text: t('settings.resetDefaults') });
	resetBtn.addEventListener('click', () => controller.confirmResetPresets());

	const unlockBtn = actions.createEl('button', {
		cls: `cc-section-btn is-cta${controller.presetsUnlocked ? ' is-active' : ''}`,
		attr: {
			type: 'button',
			'aria-pressed': String(controller.presetsUnlocked),
			title: controller.presetsUnlocked
				? t('settings.lockPresetsTitle')
				: t('settings.unlockPresetsTitle'),
		},
	});
	const unlockIcon = unlockBtn.createSpan({ cls: 'cc-section-btn-icon' });
	setIcon(unlockIcon, controller.presetsUnlocked ? 'check' : 'pencil');
	unlockBtn.createSpan({
		text: controller.presetsUnlocked
			? t('settings.done')
			: t('settings.editPresets'),
	});
	unlockBtn.addEventListener('click', () => controller.togglePresetUnlock());
}

function renderEntries(
	controller: SettingsController,
	body: HTMLElement,
	entries: Array<{ item: MarkerItem; index: number }>,
	preset: boolean,
	presetUnlocked: boolean
): void {
	for (const { item, index } of entries) {
		renderMarkerCard(controller, body, item, index, {
			preset,
			editing: controller.editDrafts.has(item),
			draft: false,
			presetUnlocked,
		});
	}
}

export function renderCustomSectionLegacy(
	controller: SettingsController,
	containerEl: HTMLElement
): void {
	const entries = controller.plugin.settings.items
		.map((item, index) => ({ item, index }))
		.filter(({ item }) => item.preset !== true);
	const count = entries.length + (controller.pendingDraft ? 1 : 0);
	const section = containerEl.createDiv({
		cls: 'cc-section cc-section-custom',
	});
	const { actions, body } = buildSectionHeader(
		controller,
		section,
		'custom',
		count,
		true
	);
	renderCustomActions(controller, actions);
	if (!body) return;
	if (entries.length === 0 && !controller.pendingDraft) {
		body.createDiv({
			cls: 'cc-section-empty',
			text: t('settings.emptyCustom'),
		});
		return;
	}
	if (controller.pendingDraft) {
		renderMarkerCard(controller, body, controller.pendingDraft, -1, {
			preset: false,
			editing: true,
			draft: true,
			presetUnlocked: false,
		});
	}
	renderEntries(controller, body, entries, false, false);
}

export function renderPresetsSectionLegacy(
	controller: SettingsController,
	containerEl: HTMLElement
): void {
	const entries = controller.plugin.settings.items
		.map((item, index) => ({ item, index }))
		.filter(({ item }) => item.preset === true);
	const section = containerEl.createDiv({
		cls: 'cc-section cc-section-presets',
	});
	const { actions, body } = buildSectionHeader(
		controller,
		section,
		'presets',
		entries.length,
		true
	);
	renderPresetActions(controller, actions);
	if (!body) return;
	if (entries.length === 0) {
		body.createDiv({
			cls: 'cc-section-empty',
			text: t('settings.emptyPresets'),
		});
		return;
	}
	renderEntries(controller, body, entries, true, controller.presetsUnlocked);
}

export function renderLegacySettings(
	controller: SettingsController,
	root: HTMLElement
): void {
	root.empty();
	root.addClass('cc-settings');
	renderHeaderContent(controller, root);
	renderMatchTester(controller, root);
	renderExclusionSettings(controller, root);
	renderCustomSectionLegacy(controller, root);
	renderPresetsSectionLegacy(controller, root);
}
