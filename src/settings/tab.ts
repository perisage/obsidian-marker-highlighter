import {
	App,
	PluginSettingTab,
	requireApiVersion,
	type SettingDefinitionItem,
} from 'obsidian';
import { refreshLocale } from '../i18n';
import type MarkerHighlighterPlugin from '../main';
import { MarkerSettingsController } from './markers/controller';
import { buildSettingDefinitions } from './markers/definitions';

export class MarkerHighlighterSettingTab extends PluginSettingTab {
	plugin: MarkerHighlighterPlugin;
	private readonly controller: MarkerSettingsController;

	constructor(app: App, plugin: MarkerHighlighterPlugin) {
		super(app, plugin);
		this.plugin = plugin;
		const supportsDeclarativeSettings =
			typeof (
				PluginSettingTab.prototype as unknown as { update?: unknown }
			).update === 'function';
		this.controller = new MarkerSettingsController({
			app,
			plugin,
			containerEl: () => this.containerEl,
			requestUpdate: supportsDeclarativeSettings
				? () => {
						if (requireApiVersion('1.13.0')) this.update();
					}
				: undefined,
		});
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		refreshLocale();
		return buildSettingDefinitions(this.controller);
	}

	display(): void {
		refreshLocale();
		this.controller.renderLegacy(this.containerEl);
	}

	hide(): void {
		this.controller.hide();
	}
}
