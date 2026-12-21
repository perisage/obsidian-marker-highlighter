import type {
	SettingDefinition,
	SettingDefinitionGroup,
	SettingDefinitionItem,
} from 'obsidian';
import type { MarkerItem } from '../../core/types';
import { en } from '../../i18n/en';
import { t } from '../../i18n';
import { zh } from '../../i18n/zh';
import {
	buildMarkerAliases,
	buildMarkerDescription,
	buildSectionAliases,
} from '../search';
import type { MarkerSettingsController } from './controller';
import { renderMarkerCard } from './editor';
import { renderExclusionSettings } from './exclusions';
import { renderMatchTester } from './match-tester';
import {
	renderHeaderDefinition,
	renderSectionHeaderDefinition,
} from './sections';

function both(key: keyof typeof en): string[] {
	return [en[key], zh[key]];
}

function markerDefinition(
	controller: MarkerSettingsController,
	item: MarkerItem,
	index: number,
	options: {
		preset: boolean;
		draft: boolean;
		presetUnlocked: boolean;
		visible: () => boolean;
	}
): SettingDefinition {
	const label =
		item.name.trim() ||
		(options.draft ? t('settings.unsavedMarker') : t('search.markerAlias'));
	const extra = options.preset
		? both('search.presetAlias')
		: both('search.customAlias');
	const desc = buildMarkerDescription(item) || t('settings.noKeywords');
	return {
		id: options.draft
			? 'custom-marker-draft'
			: `${options.preset ? 'preset' : 'custom'}-marker-${index}`,
		name: label,
		desc,
		aliases: buildMarkerAliases(item, extra),
		visible: options.visible,
		render: (setting) => {
			const host = setting.settingEl;
			host.empty();
			host.removeClass('setting-item');
			host.addClass('cc-settings', 'cc-marker-definition');
			renderMarkerCard(controller, host, item, index, {
				preset: options.preset,
				editing: options.draft || controller.editDrafts.has(item),
				draft: options.draft,
				presetUnlocked: options.presetUnlocked,
			});
		},
	};
}

export function buildSettingDefinitions(
	controller: MarkerSettingsController
): SettingDefinitionItem[] {
	const allEntries = controller.plugin.settings.items.map((item, index) => ({
		item,
		index,
	}));
	const customEntries = allEntries.filter(({ item }) => item.preset !== true);
	const presetEntries = allEntries.filter(({ item }) => item.preset === true);

	const definitions: SettingDefinitionItem[] = [];

	definitions.push({
		id: 'marker-highlighter-overview',
		name: 'Marker Highlighter',
		desc: t('settings.headerDesc'),
		aliases: [
			...both('settings.customTitle'),
			...both('settings.presetsTitle'),
			...both('tree.title'),
			...both('settings.highlightArea'),
			...both('settings.matchRule'),
			...both('settings.leftIndicator'),
			...both('search.styleAlias'),
			...both('settings.exportConfig'),
			...both('settings.importConfig'),
			...both('search.exportAlias'),
			...both('search.importAlias'),
		],
		render: (setting) => {
			renderHeaderDefinition(controller, setting.settingEl);
		},
	});

	definitions.push({
		id: 'match-tester',
		name: t('settings.testerTitle'),
		desc: t('settings.testerDesc'),
		aliases: [
			...both('settings.testerTitle'),
			...both('settings.caseSensitive'),
			...both('search.testerAlias'),
			...both('search.caseAlias'),
		],
		render: (setting) => {
			const host = setting.settingEl;
			host.empty();
			host.removeClass('setting-item');
			host.addClass('cc-settings', 'cc-tester-definition');
			renderMatchTester(controller, host);
		},
	});

	definitions.push({
		id: 'exclusions',
		name: t('settings.exclusionTitle'),
		desc: t('settings.exclusionDesc'),
		aliases: [
			...both('settings.exclusionTitle'),
			...both('settings.exclusionTargetFolder'),
			...both('settings.exclusionTargetFile'),
			...both('settings.exclusionAddRule'),
			...both('settings.suppressWithBang'),
			...both('search.exclusionAlias'),
			...both('search.suppressAlias'),
		],
		render: (setting) => {
			const host = setting.settingEl;
			host.empty();
			host.removeClass('setting-item');
			host.addClass('cc-settings', 'cc-exclusion-definition');
			renderExclusionSettings(controller, host);
		},
	});

	// The searchable section header row below renders the visible title,
	// description, count and collapse toggle, so the group itself has no
	// heading to avoid duplicating it.
	const customGroup: SettingDefinitionGroup = {
		type: 'group',
		id: 'custom-markers',
		cls: 'cc-settings cc-marker-group',
		items: [],
	};

	const customSectionAliases = buildSectionAliases(
		customEntries.map(({ item }) => item),
		[
			...both('settings.customTitle'),
			...both('settings.addMarker'),
			...both('search.addAlias'),
			...both('search.customAlias'),
		]
	);
	const customItems: SettingDefinition[] = [
		{
			id: 'custom-markers-section',
			name: t('settings.customTitle'),
			desc: t('search.customDesc'),
			aliases: customSectionAliases,
			render: (setting) => {
				renderSectionHeaderDefinition(controller, setting.settingEl, 'custom');
			},
		},
	];
	if (controller.pendingDraft) {
		customItems.push(
			markerDefinition(controller, controller.pendingDraft, -1, {
				preset: false,
				draft: true,
				presetUnlocked: false,
				visible: () => !controller.collapsedSections.custom,
			})
		);
	}
	for (const { item, index } of customEntries) {
		customItems.push(
			markerDefinition(controller, item, index, {
				preset: false,
				draft: false,
				presetUnlocked: false,
				visible: () => !controller.collapsedSections.custom,
			})
		);
	}
	customGroup.items = customItems;
	definitions.push(customGroup);

	const presetGroup: SettingDefinitionGroup = {
		type: 'group',
		id: 'built-in-presets',
		cls: 'cc-settings cc-marker-group',
		items: [],
	};
	const presetSectionAliases = buildSectionAliases(
		presetEntries.map(({ item }) => item),
		[
			...both('settings.presetsTitle'),
			...both('settings.resetDefaults'),
			...both('settings.editPresets'),
			...both('search.resetAlias'),
			...both('search.unlockAlias'),
			...both('search.presetAlias'),
		]
	);
	const presetItems: SettingDefinition[] = [
		{
			id: 'presets-section',
			name: t('settings.presetsTitle'),
			desc: controller.presetsUnlocked
				? t('settings.presetsDescUnlocked')
				: t('settings.presetsDescLocked'),
			aliases: presetSectionAliases,
			render: (setting) => {
				renderSectionHeaderDefinition(controller, setting.settingEl, 'presets');
			},
		},
	];
	for (const { item, index } of presetEntries) {
		presetItems.push(
			markerDefinition(controller, item, index, {
				preset: true,
				draft: false,
				presetUnlocked: controller.presetsUnlocked,
				visible: () => !controller.collapsedSections.presets,
			})
		);
	}
	presetGroup.items = presetItems;
	definitions.push(presetGroup);

	return definitions;
}
