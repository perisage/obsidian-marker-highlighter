import { Notice, type App } from 'obsidian';
import {
	CONFIG_VERSION,
	parseConfigExport,
	planConfigImport,
	previewHasChanges,
	serializeConfig,
	type ConfigImportErrorReason,
	type ConfigImportPreview,
} from '../../core/config-transfer';
import { applyCustomMarkerOrder } from '../../core/order';
import {
	defaultPresetSignature,
	previewBuiltinPresetReset,
	resetBuiltinPresets,
	shouldShowPresetUpdateNotice as presetUpdateNoticeDue,
} from '../../core/presets';
import { defaultRadiusFor } from '../../core/style';
import type { MarkerItem } from '../../core/types';
import { t } from '../../i18n';
import type MarkerHighlighterPlugin from '../../main';
import { ColorPopoverManager } from '../controls/color-control';
import {
	ConfirmModal,
	ExportConfigModal,
	ImportConfigModal,
	showUndoNotice,
	type ConfirmModalDetail,
	type ConfirmModalOptions,
	type ImportConfigModalOutcome,
} from '../modals';
import type { SectionKey, SettingsController } from './editor';
import { refreshMatchTester } from './match-tester';
import { renderLegacySettings } from './sections';

export interface ControllerOptions {
	app: App;
	plugin: MarkerHighlighterPlugin;
	containerEl: () => HTMLElement;
	/** Called on Obsidian 1.13+ to rebuild declarative setting definitions. */
	requestUpdate?: () => void;
}

export class MarkerSettingsController implements SettingsController {
	readonly app: App;
	readonly plugin: MarkerHighlighterPlugin;
	readonly colorPopover = new ColorPopoverManager();
	readonly editDrafts = new Map<MarkerItem, MarkerItem>();
	readonly collapsedSections: Record<SectionKey, boolean> = {
		custom: false,
		presets: false,
	};
	pendingDraft: MarkerItem | null = null;
	presetsUnlocked = false;
	matchTesterText = '';

	private readonly getContainerEl: () => HTMLElement;
	private readonly requestUpdate: (() => void) | null;
	private settingsRoot: HTMLElement | null = null;
	private cancelActiveDragFn: (() => void) | null = null;
	private focusTimer: number | null = null;
	private focusWindow: Window | null = null;
	private pageDisposers: Array<() => void> = [];

	constructor(options: ControllerOptions) {
		this.app = options.app;
		this.plugin = options.plugin;
		this.getContainerEl = options.containerEl;
		this.requestUpdate = options.requestUpdate ?? null;
	}

	get usesDefinitions(): boolean {
		return this.requestUpdate !== null;
	}

	root(): HTMLElement {
		return this.settingsRoot ?? this.getContainerEl();
	}

	cloneMarkerItem(item: MarkerItem): MarkerItem {
		return {
			...item,
			keywords: [...item.keywords],
			ignoredKeywordWarnings: [...item.ignoredKeywordWarnings],
			matchRegions: [...(item.matchRegions ?? [])],
		};
	}

	closeColorPopover(): void {
		this.colorPopover.close();
	}

	scheduleRefresh(): void {
		this.plugin.scheduleRefresh();
		refreshMatchTester(this);
	}

	showUndoNotice(message: string, undo: () => void): void {
		showUndoNotice(message, undo);
	}

	confirm(options: ConfirmModalOptions): void {
		new ConfirmModal(this.app, options).open();
	}

	setDragCancel(cancel: (() => void) | null): void {
		this.cancelActiveDragFn = cancel;
	}

	get hasActiveDrag(): boolean {
		return this.cancelActiveDragFn !== null;
	}

	private cancelActiveDrag(): void {
		this.cancelActiveDragFn?.();
		this.cancelActiveDragFn = null;
	}

	/** Register a resource owned by the currently rendered settings page. */
	addPageDisposer(dispose: () => void): void {
		this.pageDisposers.push(dispose);
		// A drag in progress belongs to the page that registered its disposer.
		if (this.cancelActiveDragFn === null) {
			this.cancelActiveDragFn = dispose;
		}
	}

	private clearFocusTimer(): void {
		if (this.focusTimer !== null) {
			(this.focusWindow ?? window).clearTimeout(this.focusTimer);
			this.focusTimer = null;
		}
		this.focusWindow = null;
	}

	/**
	 * Release listeners, timers and transient UI owned by the rendered
	 * settings page. Called before a full rerender and when the tab closes.
	 */
	dispose(): void {
		this.clearFocusTimer();
		this.cancelActiveDrag();
		this.closeColorPopover();
		const disposers = this.pageDisposers;
		this.pageDisposers = [];
		for (const dispose of disposers) {
			try {
				dispose();
			} catch (error) {
				console.error('Marker Highlighter: failed to dispose settings page', error);
			}
		}
		this.cancelActiveDrag();
		this.settingsRoot = null;
	}

	clearPresetDrafts(): void {
		for (const key of Array.from(this.editDrafts.keys())) {
			if (key.preset === true) this.editDrafts.delete(key);
		}
	}

	/** Renders the full page imperatively (Obsidian < 1.13 fallback). */
	renderLegacy(root: HTMLElement): void {
		this.dispose();
		this.settingsRoot = root;
		renderLegacySettings(this, root);
	}

	private rerenderLegacy(): void {
		this.renderLegacy(this.settingsRoot ?? this.getContainerEl());
	}

	rerender(focusSelector?: string): void {
		const previousRoot = this.settingsRoot;
		this.dispose();
		this.settingsRoot = previousRoot;
		if (this.requestUpdate) {
			this.requestUpdate();
			if (focusSelector) this.scheduleFocus(focusSelector);
			return;
		}
		this.rerenderLegacy();
		if (focusSelector) this.revealAndFocusCard(focusSelector);
	}

	/** Waits for Obsidian to render the rebuilt definitions before focusing. */
	private scheduleFocus(selector: string, attempt = 0): void {
		this.clearFocusTimer();
		const win = this.root().ownerDocument.defaultView ?? window;
		this.focusWindow = win;
		this.focusTimer = win.setTimeout(
			() => {
				this.focusTimer = null;
				this.focusWindow = null;
				if (this.revealAndFocusCard(selector)) return;
				if (attempt < 5) this.scheduleFocus(selector, attempt + 1);
			},
			attempt === 0 ? 0 : 16
		);
	}

	/** Kept for legacy template helpers that used to call the tab directly. */
	refreshForAction(focusSelector?: string): void {
		this.rerender(focusSelector);
	}

	revealAndFocusCard(selector: string): boolean {
		const root = this.root();
		const card = root.querySelector<HTMLElement>(selector);
		if (!card) return false;
		if (typeof card.scrollIntoView === 'function') {
			card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		}
		const focusTarget = card.querySelector<HTMLInputElement>(
			'.cc-name-field input, .cc-keyword-add-input'
		);
		if (!focusTarget || focusTarget.disabled) return false;
		focusTarget.focus({ preventScroll: true });
		return true;
	}

	handleAddMarker(): void {
		this.closeColorPopover();
		this.collapsedSections.custom = false;

		// Never create a second empty marker while one is already being edited.
		if (this.pendingDraft) {
			this.rerender('[data-draft="true"]');
			return;
		}
		const blankExisting = this.plugin.settings.items.find(
			(item) => item.preset !== true && item.keywords.length === 0
		);
		if (blankExisting) {
			this.editDrafts.set(blankExisting, this.cloneMarkerItem(blankExisting));
			const existingIndex = this.plugin.settings.items.indexOf(blankExisting);
			this.rerender(`.cc-setting-card[data-index="${existingIndex}"]`);
			return;
		}

		this.pendingDraft = {
			name: '',
			keywords: [],
			color: '#fff3a3',
			borderColor: '#9a8a3c',
			borderWidth: 0,
			style: 'rounded',
			radius: defaultRadiusFor('rounded'),
			scope: 'keyword',
			matchMode: 'word',
			caseSensitive: false,
			indicator: 'none',
			matchRegions: [],
			enabled: true,
			preset: false,
			ignoredKeywordWarnings: [],
		};
		this.rerender('[data-draft="true"]');
	}

	confirmResetPresets(): void {
		this.closeColorPopover();
		const preview = previewBuiltinPresetReset(this.plugin.settings.items);
		const separator = t('common.listSeparator');
		const join = (values: string[]): string => values.join(separator);
		const overwritten = [
			...preview.modifiedPresets,
			...preview.removedPresets,
		];
		const details: ConfirmModalDetail[] = [];
		if (overwritten.length > 0) {
			details.push({
				label: t('settings.resetPreviewOverwrite'),
				value: join(overwritten),
			});
		}
		if (preview.restoredPresets.length > 0) {
			details.push({
				label: t('settings.resetPreviewRestore'),
				value: join(preview.restoredPresets),
			});
		}
		if (preview.droppedKeywords.length > 0) {
			details.push({
				label: t('settings.resetPreviewRemovedKeywords'),
				value: join(
					preview.droppedKeywords.map((entry) =>
						t('settings.resetPreviewKeywordEntry', {
							preset: entry.preset,
							keyword: entry.keyword,
						})
					)
				),
			});
		}
		if (preview.skippedPresets.length > 0) {
			details.push({
				label: t('settings.resetPreviewSkippedPresets'),
				value: join(preview.skippedPresets),
			});
		}
		details.push({
			label: t('settings.resetPreviewKeptCustom', {
				count: preview.keptCustomMarkers.length,
			}),
			value:
				preview.keptCustomMarkers.length > 0
					? join(preview.keptCustomMarkers)
					: t('settings.resetPreviewNone'),
		});
		const hasChanges =
			overwritten.length > 0 ||
			preview.restoredPresets.length > 0 ||
			preview.droppedKeywords.length > 0 ||
			preview.skippedPresets.length > 0;
		this.confirm({
			title: t('settings.resetConfirmTitle'),
			message: hasChanges
				? t('settings.resetConfirmMessage')
				: t('settings.resetPreviewNoChanges'),
			details,
			confirmLabel: t('settings.resetDefaults'),
			onConfirm: () => {
				this.clearPresetDrafts();
				this.plugin.settings.items = resetBuiltinPresets(
					this.plugin.settings.items
				);
				this.plugin.settings.presetNoticeSignature =
					defaultPresetSignature();
				this.presetsUnlocked = false;
				this.scheduleRefresh();
				this.rerender();
			},
		});
	}

	togglePresetUnlock(): void {
		this.closeColorPopover();
		this.presetsUnlocked = !this.presetsUnlocked;
		if (!this.presetsUnlocked) this.clearPresetDrafts();
		this.rerender();
	}

	shouldShowPresetUpdateNotice(): boolean {
		const settings = this.plugin.settings;
		return presetUpdateNoticeDue(
			settings.items,
			settings.presetNoticeSignature
		);
	}

	dismissPresetUpdateNotice(): void {
		this.plugin.settings.presetNoticeSignature = defaultPresetSignature();
		this.plugin.scheduleSettingsSave();
		this.rerender();
	}

	exportConfig(): void {
		this.closeColorPopover();
		const json = serializeConfig(this.plugin.settings.items);
		const date = new Date().toISOString().slice(0, 10);
		new ExportConfigModal(this.app, {
			title: t('settings.exportTitle'),
			description: t('settings.exportDesc'),
			json,
			filename: `marker-highlighter-config-${date}.json`,
		}).open();
	}

	openImportConfig(): void {
		this.closeColorPopover();
		new ImportConfigModal(this.app, {
			title: t('settings.importModalTitle'),
			description: t('settings.importModalDesc'),
			placeholder:
				'{"format": "marker-highlighter-config", "version": 1, "customMarkers": [], "presets": []}',
			onImport: (text) => this.prepareConfigImport(text),
		}).open();
	}

	private configImportError(
		reason: ConfigImportErrorReason,
		version?: string
	): string {
		switch (reason) {
			case 'json':
				return t('settings.importInvalidJson');
			case 'format':
				return t('settings.importInvalidFormat');
			case 'version':
				return t('settings.importUnsupportedVersion', {
					version: version || '?',
					supported: String(CONFIG_VERSION),
				});
			case 'entries':
				return t('settings.importInvalidEntry');
		}
	}

	private prepareConfigImport(text: string): ImportConfigModalOutcome {
		const parsed = parseConfigExport(text);
		if (!parsed.ok) {
			return {
				error: this.configImportError(parsed.reason, parsed.version),
			};
		}
		const plan = planConfigImport(this.plugin.settings.items, parsed.data);
		if (!previewHasChanges(plan.preview)) {
			return {
				proceed: () => {
					new Notice(t('settings.importNoChanges'));
				},
			};
		}
		return {
			proceed: () => this.confirmConfigImport(plan.items, plan.preview),
		};
	}

	private confirmConfigImport(
		items: MarkerItem[],
		preview: ConfigImportPreview
	): void {
		const separator = t('common.listSeparator');
		const join = (values: string[]): string => values.join(separator);
		const details: ConfirmModalDetail[] = [];
		if (preview.added.length > 0) {
			details.push({
				label: t('settings.importPreviewAdded', {
					count: preview.added.length,
				}),
				value: join(preview.added),
			});
		}
		if (preview.overwritten.length > 0) {
			details.push({
				label: t('settings.importPreviewOverwritten', {
					count: preview.overwritten.length,
				}),
				value: join(preview.overwritten),
			});
		}
		if (preview.removed.length > 0) {
			details.push({
				label: t('settings.importPreviewRemoved', {
					count: preview.removed.length,
				}),
				value: join(preview.removed),
			});
		}
		if (preview.renamedMarkers.length > 0) {
			details.push({
				label: t('settings.importPreviewRenamed', {
					count: preview.renamedMarkers.length,
				}),
				value: join(
					preview.renamedMarkers.map((entry) =>
						t('settings.importPreviewRenamedEntry', {
							from: entry.from,
							to: entry.to,
						})
					)
				),
			});
		}
		if (preview.droppedKeywords.length > 0) {
			details.push({
				label: t('settings.importPreviewDroppedKeywords', {
					count: preview.droppedKeywords.length,
				}),
				value: join(
					preview.droppedKeywords.map((entry) =>
						t('settings.importPreviewKeywordEntry', {
							marker: entry.marker,
							keyword: entry.keyword,
						})
					)
				),
			});
		}
		if (preview.skippedMarkers.length > 0) {
			details.push({
				label: t('settings.importPreviewSkipped', {
					count: preview.skippedMarkers.length,
				}),
				value: join(preview.skippedMarkers),
			});
		}
		if (preview.orderChanged) {
			details.push({
				label: t('settings.importPreviewOrder'),
				value: t('settings.importPreviewOrderChanged'),
			});
		}
		this.confirm({
			title: t('settings.importTitle'),
			message: t('settings.importDesc'),
			details,
			confirmLabel: t('settings.importConfirmLabel'),
			onConfirm: () => {
				this.applyConfigImport(items);
				new Notice(
					t('settings.importDone', { count: items.length })
				);
			},
		});
	}

	private applyConfigImport(items: MarkerItem[]): void {
		this.cancelActiveDrag();
		this.closeColorPopover();
		this.editDrafts.clear();
		this.pendingDraft = null;
		this.presetsUnlocked = false;
		this.plugin.settings.items = items.map((item) =>
			this.cloneMarkerItem(item)
		);
		this.plugin.settings.presetNoticeSignature = defaultPresetSignature();
		this.scheduleRefresh();
		this.rerender();
	}

	applyCustomOrder(ordered: MarkerItem[]): boolean {
		return applyCustomMarkerOrder(this.plugin.settings.items, ordered);
	}

	hide(): void {
		this.dispose();
		this.presetsUnlocked = false;
		// Closing the settings tab discards unsaved edits and drafts.
		this.editDrafts.clear();
		this.pendingDraft = null;
		void this.plugin.flushSettingsSave().catch((error) => {
			console.error('Marker Highlighter: failed to save settings on close', error);
		});
	}
}
