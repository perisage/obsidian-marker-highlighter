import type { App } from 'obsidian';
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
	showUndoNotice,
	type ConfirmModalDetail,
	type ConfirmModalOptions,
} from '../modals';
import type { SectionKey, SettingsController } from './editor';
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

	private readonly getContainerEl: () => HTMLElement;
	private readonly requestUpdate: (() => void) | null;
	private settingsRoot: HTMLElement | null = null;
	private cancelActiveDragFn: (() => void) | null = null;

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

	private cancelActiveDrag(): void {
		this.cancelActiveDragFn?.();
		this.cancelActiveDragFn = null;
	}

	clearPresetDrafts(): void {
		for (const key of Array.from(this.editDrafts.keys())) {
			if (key.preset === true) this.editDrafts.delete(key);
		}
	}

	/** Renders the full page imperatively (Obsidian < 1.13 fallback). */
	renderLegacy(root: HTMLElement): void {
		this.cancelActiveDrag();
		this.closeColorPopover();
		this.settingsRoot = root;
		renderLegacySettings(this, root);
	}

	private rerenderLegacy(): void {
		this.renderLegacy(this.settingsRoot ?? this.getContainerEl());
	}

	rerender(focusSelector?: string): void {
		this.cancelActiveDrag();
		this.closeColorPopover();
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
		window.setTimeout(
			() => {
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
		void this.plugin.saveSettings();
		this.rerender();
	}

	applyCustomOrder(ordered: MarkerItem[]): boolean {
		return applyCustomMarkerOrder(this.plugin.settings.items, ordered);
	}

	hide(): void {
		this.cancelActiveDrag();
		this.closeColorPopover();
		this.presetsUnlocked = false;
		this.settingsRoot = null;
		// Closing the settings tab discards unsaved edits and drafts.
		this.editDrafts.clear();
		this.pendingDraft = null;
	}
}
