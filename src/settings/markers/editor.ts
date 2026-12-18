import { setIcon } from 'obsidian';
import { MAX_RADIUS, MIN_RADIUS } from '../../core/constants';
import { replaceTreeTypeKey } from '../../core/grouping';
import {
	keywordNeedsSymbolWarning,
	normalizeKeyword,
	validateMarkerKeywords,
	validateMarkerName,
} from '../../core/keyword';
import { keywordsHaveLetterCase } from '../../core/markers';
import {
	addKeywordsToDraft,
	appendColonToKeyword,
	finalizeDraftForSave,
	ignoreKeywordWarning,
	parseKeywordInput,
	removeKeywordAt,
} from '../../core/marker-draft';
import {
	removeItemWithIndex,
	restoreItemAtIndex,
} from '../../core/order';
import {
	clampBorderWidth,
	clampRadius,
	defaultRadiusFor,
	normalizeIndicator,
	normalizeMatchMode,
	normalizeMatchRegions,
	normalizeScope,
	normalizeStyle,
	supportsCustomRadius,
} from '../../core/style';
import type { HighlightStyle, MarkerItem, MarkerRegion } from '../../core/types';
import { t } from '../../i18n';
import type MarkerHighlighterPlugin from '../../main';
import { buildColorControl, type ColorPopoverManager } from '../controls/color-control';
import { buildNumberStepper } from '../controls/number-stepper';
import type { ConfirmModalOptions } from '../modals';
import { attachCustomMarkerDrag } from './drag';

export type SectionKey = 'custom' | 'presets';

export interface SettingsController {
	readonly plugin: MarkerHighlighterPlugin;
	readonly colorPopover: ColorPopoverManager;
	readonly editDrafts: Map<MarkerItem, MarkerItem>;
	pendingDraft: MarkerItem | null;
	presetsUnlocked: boolean;
	readonly collapsedSections: Record<SectionKey, boolean>;
	root(): HTMLElement;
	cloneMarkerItem(item: MarkerItem): MarkerItem;
	rerender(focusSelector?: string): void;
	closeColorPopover(): void;
	/** Sample text kept across settings rerenders for the match tester. */
	matchTesterText: string;
	scheduleRefresh(): void;
	showUndoNotice(message: string, undo: () => void): void;
	confirm(options: ConfirmModalOptions): void;
	setDragCancel(cancel: (() => void) | null): void;
	readonly hasActiveDrag: boolean;
	/** Register a resource owned by the current settings page. */
	addPageDisposer(dispose: () => void): void;
	handleAddMarker(): void;
	confirmResetPresets(): void;
	togglePresetUnlock(): void;
	shouldShowPresetUpdateNotice(): boolean;
	dismissPresetUpdateNotice(): void;
	exportConfig(): void;
	openImportConfig(): void;
}

export interface MarkerCardOptions {
	preset: boolean;
	editing: boolean;
	draft: boolean;
	presetUnlocked: boolean;
}

function keywordUsedMessage(keyword: string, ownerName?: string): string {
	return ownerName
		? t('settings.keywordUsedNamed', { keyword, name: ownerName })
		: t('settings.keywordUsedOther', { keyword });
}

export function renderMarkerCard(
	controller: SettingsController,
	host: HTMLElement,
	item: MarkerItem,
	index: number,
	options: MarkerCardOptions
): void {
	const { preset, editing, draft, presetUnlocked } = options;
	const isCustom = !preset;
	const locked = !editing;
	// Editing cards work on a draft copy so nothing is applied until Save.
	const working: MarkerItem =
		editing && !draft
			? controller.editDrafts.get(item) ?? controller.cloneMarkerItem(item)
			: item;
	// Presets can only be edited per card after Edit Presets is enabled.
	const canEdit = isCustom || presetUnlocked;
	const canDelete = isCustom || presetUnlocked;

	const card = host.createDiv({
		cls: `cc-setting-card${locked ? ' is-locked' : ''}`,
	});
	if (draft) {
		card.setAttribute('data-draft', 'true');
	} else {
		card.setAttribute('data-index', String(index));
	}
	if (locked) {
		card.setAttribute('data-lock-suffix', t('settings.lockedSuffix'));
	}
	if (isCustom) {
		card.setAttribute('data-custom', 'true');
	}

	let syncValidation: (() => void) | null = null;
	let syncKeywordWarning: (() => void) | null = null;
	let syncCaseOption: (() => void) | null = null;
	let flushAddInput: (() => boolean) | null = null;

	/* ---- Row 1: drag handle + name + edit/save + enable switch + delete ---- */
	const headRow = card.createDiv({ cls: 'cc-keyword-row' });

	if (isCustom && !draft) {
		const dragHandle = headRow.createSpan({
			cls: 'cc-card-drag-handle',
			attr: {
				role: 'button',
				tabindex: '0',
				'aria-label': t('settings.dragReorderMarker'),
				title: t('settings.dragToReorder'),
			},
		});
		setIcon(dragHandle, 'grip-vertical');
		const clearDragCancel = () => {
			if (controller.hasActiveDrag) controller.setDragCancel(null);
		};
		controller.addPageDisposer(clearDragCancel);
		attachCustomMarkerDrag(card, dragHandle, {
			root: () => controller.root(),
			items: () => controller.plugin.settings.items,
			scheduleRefresh: () => controller.scheduleRefresh(),
			rerender: () => controller.rerender(),
			setCancel: (cancel) => controller.setDragCancel(cancel),
		});
	}

	const nameField = headRow.createDiv({ cls: 'cc-name-field' });
	nameField.createDiv({ cls: 'cc-field-label', text: t('settings.name') });
	const nameInput = nameField.createEl('input', {
		cls: 'cc-text-input cc-name-input',
		attr: {
			type: 'text',
			placeholder: t('settings.namePlaceholder'),
			spellcheck: 'false',
		},
	});
	nameInput.value = working.name;
	nameInput.disabled = locked;
	if (locked) {
		nameInput.title = canEdit
			? t('settings.nameClickEdit')
			: t('settings.presetLocked');
	} else {
		nameInput.addEventListener('input', () => {
			controller.closeColorPopover();
			working.name = nameInput.value;
			syncValidation?.();
		});
	}

	const actions = headRow.createDiv({ cls: 'cc-card-actions' });

	// Left to right: Edit/Save, enable switch, delete. The switch stays
	// usable even when the rest of the card is read-only.
	const actionBtn = actions.createEl('button', {
		cls: `cc-card-btn${editing ? ' is-primary' : ''}`,
		attr: {
			type: 'button',
			'aria-label': editing
				? t('settings.saveMarker')
				: t('settings.editMarker'),
			title: editing
				? t('settings.saveMarker')
				: canEdit
					? t('settings.editMarker')
					: t('settings.presetLocked'),
		},
	});
	const actionIcon = actionBtn.createSpan({ cls: 'cc-card-btn-icon' });
	setIcon(actionIcon, editing ? 'check' : 'pencil');
	actionBtn.createSpan({
		text: editing ? t('settings.save') : t('settings.edit'),
	});
	actionBtn.disabled = locked && !canEdit;
	actionBtn.addEventListener('click', () => {
		controller.closeColorPopover();
		if (!editing) {
			if (!canEdit) return;
			controller.editDrafts.set(item, controller.cloneMarkerItem(item));
			controller.rerender(`.cc-setting-card[data-index="${index}"]`);
			return;
		}
		if (flushAddInput && !flushAddInput()) {
			syncValidation?.();
			return;
		}
		const currentItem = draft ? undefined : item;
		const nameIssue = validateMarkerName(
			working.name,
			controller.plugin.settings.items,
			currentItem
		);
		const keywordProblems = validateMarkerKeywords(
			working.keywords,
			controller.plugin.settings.items,
			currentItem
		);
		if (
			nameIssue ||
			working.keywords.length === 0 ||
			keywordProblems.length > 0
		) {
			syncValidation?.();
			if (nameIssue) {
				nameInput.focus();
			} else {
				const addInput = card.querySelector<HTMLInputElement>(
					'.cc-keyword-add-input'
				);
				addInput?.focus();
			}
			return;
		}
		finalizeDraftForSave(working);
		working.caseSensitive =
			working.caseSensitive === true &&
			keywordsHaveLetterCase(working.keywords);
		if (draft) {
			const committed = controller.cloneMarkerItem({
				...working,
				preset: false,
			});
			controller.pendingDraft = null;
			// The newest marker always appears at the top of the list.
			controller.plugin.settings.items.unshift(committed);
		} else {
			const oldName = item.name;
			Object.assign(item, controller.cloneMarkerItem(working));
			controller.editDrafts.delete(item);
			if (normalizeKeyword(oldName) !== working.name) {
				controller.plugin.settings.treeTypeOrder = replaceTreeTypeKey(
					controller.plugin.settings.treeTypeOrder,
					oldName,
					working.name
				);
			}
		}
		controller.scheduleRefresh();
		controller.rerender();
	});

	const toggle = actions.createEl('button', {
		cls: 'cc-switch',
		attr: {
			type: 'button',
			role: 'switch',
			'aria-label': t('settings.enableMarker'),
		},
	});
	toggle.createSpan({ cls: 'cc-switch-thumb' });
	let syncDisabledState: (() => void) | null = null;
	const syncToggle = () => {
		const on = working.enabled !== false;
		toggle.toggleClass('is-enabled', on);
		card.toggleClass('is-marker-disabled', !on);
		toggle.setAttribute('aria-checked', String(on));
		toggle.setAttribute(
			'title',
			on
				? t('settings.enabledClickDisable')
				: t('settings.disabledClickEnable')
		);
		syncDisabledState?.();
	};
	syncToggle();
	toggle.addEventListener('click', () => {
		controller.closeColorPopover();
		working.enabled = working.enabled === false;
		syncToggle();
		// Read-only cards apply the switch immediately. While editing, the
		// change is part of the draft and is committed when Save is clicked.
		if (!editing) controller.scheduleRefresh();
	});

	if (canDelete) {
		const deleteBtn = actions.createEl('button', {
			cls: 'cc-icon-btn',
			attr: {
				type: 'button',
				'aria-label': t('settings.deleteMarker'),
				title: t('settings.deleteMarker'),
			},
		});
		setIcon(deleteBtn, 'trash-2');
		deleteBtn.addEventListener('click', () => {
			controller.closeColorPopover();
			const label = normalizeKeyword(item.name) || t('settings.unsavedMarker');
			const message = draft
				? t('settings.discardNewMarkerMessage')
				: preset
					? t('settings.deletePresetMessage', { name: label })
					: t('settings.deleteMarkerMessage', { name: label });
			controller.confirm({
				title: draft
					? t('settings.discardMarkerTitle')
					: t('settings.deleteMarkerTitle'),
				message,
				confirmLabel: draft ? t('settings.discard') : t('settings.delete'),
				onConfirm: () => {
					if (draft) {
						const removed = controller.pendingDraft;
						controller.pendingDraft = null;
						controller.rerender();
						controller.showUndoNotice(t('settings.discardedUnsaved'), () => {
							controller.pendingDraft = removed;
							controller.rerender();
						});
						return;
					}
					const removedDraft = controller.editDrafts.get(item);
					controller.editDrafts.delete(item);
					const removedIndex = removeItemWithIndex(
						controller.plugin.settings.items,
						item
					);
					controller.scheduleRefresh();
					controller.rerender();
					controller.showUndoNotice(
						t('settings.deletedMarker', { name: label }),
						() => {
							restoreItemAtIndex(
								controller.plugin.settings.items,
								item,
								removedIndex
							);
							if (removedDraft) controller.editDrafts.set(item, removedDraft);
							controller.scheduleRefresh();
							controller.rerender();
						}
					);
				},
			});
		});
	}

	/* ---- Keywords: chip list + add editor ---- */
	const keywordsField = card.createDiv({ cls: 'cc-keywords-field' });
	const keywordsHead = keywordsField.createDiv({ cls: 'cc-keywords-head' });
	const keywordsLabelRow = keywordsHead.createDiv({
		cls: 'cc-keywords-label-row',
	});
	keywordsLabelRow.createDiv({ cls: 'cc-field-label', text: t('settings.keywords') });
	const chipsEl = keywordsField.createDiv({ cls: 'cc-keyword-chips' });

	let addInput: HTMLInputElement | null = null;
	let addErrorMessage = '';
	let renderChips: (() => void) | null = null;

	const removeKeyword = (removeIndex: number): void => {
		if (removeKeywordAt(working, removeIndex) === null) return;
		addErrorMessage = '';
		renderChips?.();
		syncValidation?.();
		syncKeywordWarning?.();
		syncCaseOption?.();
	};

	renderChips = () => {
		chipsEl.empty();
		const currentItem = draft ? undefined : item;
		const problems = editing
			? validateMarkerKeywords(
					working.keywords,
					controller.plugin.settings.items,
					currentItem
				)
			: [];
		const problemByIndex = new Map(
			problems.map((problem) => [problem.index, problem])
		);
		if (working.keywords.length === 0) {
			chipsEl.createSpan({
				cls: 'cc-keyword-empty',
				text: locked
					? t('settings.noKeywords')
					: t('settings.noKeywordsYet'),
			});
			return;
		}
		working.keywords.forEach((rawKeyword, keywordIndex) => {
			const keyword = normalizeKeyword(rawKeyword);
			const chip = chipsEl.createSpan({
				cls: `cc-keyword-chip${locked ? ' is-static' : ''}`,
			});
			const problem = problemByIndex.get(keywordIndex);
			if (problem) {
				chip.addClass('is-invalid');
				chip.setAttribute(
					'title',
					problem.reason === 'empty'
						? t('settings.keywordEmptyError')
						: problem.reason === 'duplicate-own'
							? t('settings.keywordDuplicateOwn')
							: keywordUsedMessage(problem.keyword, problem.ownerName)
				);
			}
			chip.createSpan({
				cls: 'cc-keyword-chip-text',
				text: keyword || t('settings.emptyKeywordChip'),
			});
			if (!locked) {
				const removeBtn = chip.createEl('button', {
					cls: 'cc-keyword-chip-remove',
					text: '\u00d7',
					attr: {
						type: 'button',
						'aria-label': t('settings.removeKeywordAria', { keyword }),
						title: t('settings.removeKeywordTitle'),
					},
				});
				removeBtn.addEventListener('click', (event) => {
					event.preventDefault();
					event.stopPropagation();
					controller.closeColorPopover();
					removeKeyword(keywordIndex);
				});
			}
		});
	};

	renderChips();

	if (!locked) {
		const addRow = keywordsHead.createDiv({ cls: 'cc-keyword-add-row' });
		addInput = addRow.createEl('input', {
			cls: 'cc-text-input cc-keyword-add-input',
			attr: {
				type: 'text',
				placeholder: t('settings.addKeywordPlaceholder'),
				spellcheck: 'false',
			},
		});
		const addBtn = addRow.createEl('button', {
			cls: 'cc-keyword-add-btn',
			text: t('settings.add'),
			attr: {
				type: 'button',
				'aria-label': t('settings.addKeywordAria'),
				title: t('settings.addKeywordTitle'),
			},
		});

		const addKeywordsFromInput = (): boolean => {
			if (!addInput) return true;
			const parts = parseKeywordInput(addInput.value);
			if (parts.length === 0) {
				addInput.value = '';
				addErrorMessage = '';
				syncValidation?.();
				return true;
			}
			const wasUnnamed = !normalizeKeyword(working.name);
			const { added, duplicate } = addKeywordsToDraft(working, parts);
			if (!added) {
				addErrorMessage = duplicate
					? t('settings.keywordAlreadyInMarker', { keyword: duplicate })
					: t('settings.enterKeyword');
				syncValidation?.();
				return false;
			}
			if (wasUnnamed) nameInput.value = working.name;
			addInput.value = '';
			addErrorMessage = '';
			renderChips?.();
			syncValidation?.();
			syncKeywordWarning?.();
			syncCaseOption?.();
			return true;
		};

		addInput.addEventListener('input', () => {
			controller.closeColorPopover();
			addErrorMessage = '';
			syncValidation?.();
		});
		addBtn.addEventListener('click', () => {
			controller.closeColorPopover();
			if (addKeywordsFromInput()) addInput?.focus();
		});
		addInput.addEventListener('keydown', (event) => {
			if (event.key !== 'Enter') return;
			event.preventDefault();
			if (addKeywordsFromInput()) addInput?.focus();
		});
		flushAddInput = () => {
			if (!addInput || !addInput.value.trim()) return true;
			return addKeywordsFromInput();
		};
	}

	// Inline validation for markers being edited (name, empty list or
	// duplicate keywords). Red outlines stay until all values are valid.
	const keywordErrorEl = card.createDiv({
		cls: 'cc-keyword-error',
		attr: { role: 'alert' },
	});
	syncValidation = () => {
		if (!editing) {
			nameInput.removeClass('is-invalid');
			nameInput.removeAttribute('aria-invalid');
			keywordsField.removeClass('is-invalid');
			if (addInput) {
				addInput.removeClass('is-invalid');
				addInput.removeAttribute('aria-invalid');
			}
			keywordErrorEl.removeClass('is-visible');
			keywordErrorEl.setText('');
			return;
		}
		const currentItem = draft ? undefined : item;
		const nameIssue = validateMarkerName(
			working.name,
			controller.plugin.settings.items,
			currentItem
		);
		const noKeywords = working.keywords.length === 0;
		const problems = validateMarkerKeywords(
			working.keywords,
			controller.plugin.settings.items,
			currentItem
		);
		const nameInvalid = nameIssue !== null;
		const keywordsInvalid = noKeywords || problems.length > 0;
		nameInput.toggleClass('is-invalid', nameInvalid);
		nameInput.setAttribute('aria-invalid', String(nameInvalid));
		keywordsField.toggleClass('is-invalid', keywordsInvalid);
		const addInvalid = Boolean(addErrorMessage && addInput?.value.trim());
		if (addInput) {
			addInput.toggleClass('is-invalid', addInvalid);
			addInput.setAttribute('aria-invalid', String(addInvalid));
		}
		let message = '';
		if (nameIssue === 'empty') {
			message = t('settings.nameEmptyError');
		} else if (nameIssue === 'duplicate') {
			message = t('settings.nameDuplicateError', {
				name: normalizeKeyword(working.name),
			});
		} else if (noKeywords) {
			message = t('settings.keywordRequiredError');
		} else if (problems.length > 0) {
			const problem = problems[0];
			if (!problem) {
				// Unreachable guard for strict indexed access.
			} else if (problem.reason === 'empty') {
				message = t('settings.keywordEmptyEntryError');
			} else if (problem.reason === 'duplicate-own') {
				message = t('settings.keywordDuplicatedError', {
					keyword: problem.keyword,
				});
			} else {
				message = keywordUsedMessage(problem.keyword, problem.ownerName);
			}
		} else if (addErrorMessage) {
			message = addErrorMessage;
		}
		keywordErrorEl.toggleClass('is-visible', Boolean(message));
		keywordErrorEl.setText(message);
	};
	syncValidation();

	/* ---- Keyword delimiter warnings (editable items only) ---- */
	if (!locked) {
		const warningEl = card.createDiv({
			cls: 'cc-keyword-warning',
			attr: { role: 'status', 'aria-live': 'polite' },
		});
		const appendColon = (targetKeyword: string): void => {
			if (!appendColonToKeyword(working, targetKeyword)) return;
			renderChips?.();
			syncKeywordWarning?.();
			syncCaseOption?.();
			syncValidation?.();
		};
		syncKeywordWarning = () => {
			warningEl.empty();
			const problematic = working.keywords
				.map((keyword) => normalizeKeyword(keyword))
				.filter(
					(keyword) =>
						keywordNeedsSymbolWarning(keyword) &&
						!working.ignoredKeywordWarnings.includes(keyword.toLowerCase())
				);
			const show = problematic.length > 0;
			warningEl.toggleClass('is-visible', show);
			warningEl.setAttribute('aria-hidden', String(!show));
			for (const keyword of problematic) {
				const row = warningEl.createDiv({ cls: 'cc-keyword-warning-item' });
				const icon = row.createSpan({ cls: 'cc-keyword-warning-icon' });
				setIcon(icon, 'alert-triangle');
				row.createSpan({
					cls: 'cc-keyword-warning-text',
					text: t('settings.keywordWarning', { keyword }),
				});
				const warningActions = row.createDiv({
					cls: 'cc-keyword-warning-actions',
				});
				const addColonBtn = warningActions.createEl('button', {
					cls: 'cc-warning-btn is-primary',
					text: t('settings.addColon'),
					attr: {
						type: 'button',
						title: t('settings.addColonTitle'),
					},
				});
				addColonBtn.addEventListener('click', () => {
					controller.closeColorPopover();
					appendColon(keyword);
				});
				const ignoreBtn = warningActions.createEl('button', {
					cls: 'cc-warning-btn',
					text: t('settings.ignore'),
					attr: {
						type: 'button',
						title: t('settings.ignoreTitle'),
					},
				});
				ignoreBtn.addEventListener('click', () => {
					ignoreKeywordWarning(working, keyword);
					syncKeywordWarning?.();
					syncValidation?.();
				});
			}
		};
		syncKeywordWarning();
	}

	/* ---- Row 2: appearance fields ---- */
	const grid = card.createDiv({ cls: 'cc-controls-grid' });

	// Style preset
	const styleField = grid.createDiv({ cls: 'cc-field' });
	styleField.createDiv({ cls: 'cc-field-label', text: t('settings.style') });
	const select = styleField.createEl('select', { cls: 'cc-style-select' });
	const styleOptions: Array<[HighlightStyle, string]> = [
		['realistic', t('settings.styleRealistic')],
		['rounded', t('settings.styleRounded')],
		['pill', t('settings.stylePill')],
		['square', t('settings.styleSquare')],
	];
	for (const [value, label] of styleOptions) {
		const option = select.createEl('option', { text: label });
		option.value = value;
	}
	select.value = normalizeStyle(working.style);

	// Corner radius (disabled when the style uses a fixed corner shape)
	const radiusField = grid.createDiv({ cls: 'cc-field' });
	radiusField.createDiv({ cls: 'cc-field-label', text: t('settings.cornerRadius') });
	const radiusGroup = radiusField.createDiv({ cls: 'cc-number-group' });
	const radiusInput = radiusGroup.createEl('input', {
		cls: 'cc-number-input',
		attr: {
			type: 'number',
			min: String(MIN_RADIUS),
			max: String(MAX_RADIUS),
			step: '1',
			'aria-label': t('settings.cornerRadiusAria'),
		},
	});
	radiusInput.value = String(
		clampRadius(working.radius, defaultRadiusFor(working.style))
	);
	radiusGroup.createSpan({ cls: 'cc-unit', text: 'px' });
	const radiusStepper = buildNumberStepper(radiusGroup, radiusInput, {
		min: MIN_RADIUS,
		max: MAX_RADIUS,
		step: 1,
		label: t('settings.cornerRadiusShort'),
		onChange: (value) => {
			working.radius = clampRadius(value, defaultRadiusFor(working.style));
		},
	});
	controller.addPageDisposer(() => radiusStepper.dispose());

	const syncRadiusState = () => {
		const supported = supportsCustomRadius(working.style);
		const enabled = working.enabled !== false;
		const blocked = !supported || !enabled || locked;
		radiusInput.disabled = blocked;
		radiusStepper.setDisabled(blocked);
		radiusField.toggleClass('is-disabled', !supported);
		radiusField.setAttribute(
			'title',
			supported ? t('settings.cornerRadiusTitle') : t('settings.fixedCorner')
		);
	};
	syncRadiusState();
	radiusInput.addEventListener('input', () => {
		controller.closeColorPopover();
		if (!supportsCustomRadius(working.style)) return;
		working.radius = clampRadius(radiusInput.value, defaultRadiusFor(working.style));
		radiusStepper.sync();
	});

	select.addEventListener('change', () => {
		controller.closeColorPopover();
		working.style = normalizeStyle(select.value);
		// Switching presets resets the radius to that preset's default so
		// e.g. moving to Pill still yields a fully rounded pill.
		working.radius = defaultRadiusFor(working.style);
		radiusInput.value = String(working.radius);
		syncRadiusState();
	});

	// Background color
	const bgField = grid.createDiv({ cls: 'cc-field' });
	bgField.createDiv({ cls: 'cc-field-label', text: t('settings.background') });
	const bgControl = bgField.createDiv({ cls: 'cc-color-control' });
	const bgParts = buildColorControl(
		bgControl,
		() => working.color,
		(color) => {
			working.color = color;
		},
		controller.colorPopover,
		controller.root()
	);

	// Border color + width
	const borderField = grid.createDiv({ cls: 'cc-field cc-border-field' });
	borderField.createDiv({ cls: 'cc-field-label', text: t('settings.border') });
	const borderControl = borderField.createDiv({ cls: 'cc-border-control' });
	const borderParts = buildColorControl(
		borderControl,
		() => working.borderColor,
		(color) => {
			working.borderColor = color;
		},
		controller.colorPopover,
		controller.root()
	);
	const widthGroup = borderControl.createDiv({ cls: 'cc-number-group' });
	const widthInput = widthGroup.createEl('input', {
		cls: 'cc-number-input',
		attr: {
			type: 'number',
			min: '0',
			max: '8',
			step: '1',
			'aria-label': t('settings.borderWidthAria'),
			title: t('settings.borderWidthTitle'),
		},
	});
	widthInput.value = String(clampBorderWidth(working.borderWidth));
	widthGroup.createSpan({ cls: 'cc-unit', text: 'px' });
	const widthStepper = buildNumberStepper(widthGroup, widthInput, {
		min: 0,
		max: 8,
		step: 1,
		label: t('settings.borderWidthShort'),
		onChange: (value) => {
			working.borderWidth = clampBorderWidth(value);
		},
	});
	controller.addPageDisposer(() => widthStepper.dispose());
	widthInput.addEventListener('input', () => {
		controller.closeColorPopover();
		working.borderWidth = clampBorderWidth(widthInput.value);
		widthStepper.sync();
	});

	// Highlight area: how much text around the keyword receives the tint.
	const scopeField = grid.createDiv({ cls: 'cc-field' });
	scopeField.createDiv({ cls: 'cc-field-label', text: t('settings.highlightArea') });
	const scopeSelect = scopeField.createEl('select', {
		cls: 'cc-field-select',
		attr: {
			'aria-label': t('settings.highlightArea'),
			title: t('settings.highlightAreaTitle'),
		},
	});
	const scopeOptions: Array<[MarkerItem['scope'], string]> = [
		['keyword', t('settings.scopeKeyword')],
		['line', t('settings.scopeLine')],
		['paragraph', t('settings.scopeParagraph')],
	];
	for (const [value, label] of scopeOptions) {
		const option = scopeSelect.createEl('option', { text: label });
		option.value = value;
	}
	scopeSelect.value = normalizeScope(working.scope);
	scopeSelect.addEventListener('change', () => {
		controller.closeColorPopover();
		working.scope = normalizeScope(scopeSelect.value);
	});

	// Keyword match rule: whole word (default), substring, or line start.
	const matchField = grid.createDiv({ cls: 'cc-field' });
	const matchLabelRow = matchField.createDiv({ cls: 'cc-field-label-row' });
	matchLabelRow.createDiv({
		cls: 'cc-field-label',
		text: t('settings.matchRule'),
	});
	const matchSelect = matchField.createEl('select', {
		cls: 'cc-field-select',
		attr: {
			'aria-label': t('settings.matchRuleAria'),
			title: t('settings.matchRuleTitle'),
		},
	});
	const matchOptions: Array<[MarkerItem['matchMode'], string]> = [
		['word', t('settings.matchWord')],
		['contains', t('settings.matchContains')],
		['line-start', t('settings.matchLineStart')],
	];
	for (const [value, label] of matchOptions) {
		const option = matchSelect.createEl('option', { text: label });
		option.value = value;
	}
	matchSelect.value = normalizeMatchMode(working.matchMode);
	matchSelect.addEventListener('change', () => {
		controller.closeColorPopover();
		working.matchMode = normalizeMatchMode(matchSelect.value);
		syncKeywordWarning?.();
	});

	// Per-marker case sensitivity (off by default to keep case-insensitive
	// matching, matching earlier releases). It sits beside the Match rule
	// label so row heights stay aligned, and is hidden when no keyword has
	// letters with case (e.g. Chinese-only keywords).
	const caseOption = matchLabelRow.createEl('label', {
		cls: 'cc-case-option',
		attr: { title: t('settings.caseSensitiveTitle') },
	});
	const caseInput = caseOption.createEl('input', {
		attr: {
			type: 'checkbox',
			'aria-label': t('settings.caseSensitiveAria'),
		},
	});
	caseInput.checked = working.caseSensitive === true;
	caseInput.addEventListener('change', () => {
		controller.closeColorPopover();
		working.caseSensitive = caseInput.checked;
	});
	caseOption.createSpan({ text: t('settings.caseSensitive') });

	syncCaseOption = () => {
		const relevant = keywordsHaveLetterCase(working.keywords);
		caseOption.toggleClass('is-hidden', !relevant);
		caseOption.setAttribute('aria-hidden', String(!relevant));
		if (!relevant) {
			if (editing) working.caseSensitive = false;
			caseInput.checked = false;
		} else {
			caseInput.checked = working.caseSensitive === true;
		}
	};
	syncCaseOption();

	// Optional left indicator: a one-line-tall bar at the matched line's
	// start, or a thin continuous border along the highlighted area.
	const indicatorField = grid.createDiv({ cls: 'cc-field' });
	indicatorField.createDiv({ cls: 'cc-field-label', text: t('settings.leftIndicator') });
	const indicatorSelect = indicatorField.createEl('select', {
		cls: 'cc-field-select',
		attr: {
			'aria-label': t('settings.leftIndicatorAria'),
			title: t('settings.leftIndicatorTitle'),
		},
	});
	const indicatorOptions: Array<[MarkerItem['indicator'], string]> = [
		['none', t('settings.indicatorNone')],
		['marker', t('settings.indicatorMarker')],
		['line', t('settings.indicatorLine')],
	];
	for (const [value, label] of indicatorOptions) {
		const option = indicatorSelect.createEl('option', { text: label });
		option.value = value;
	}
	indicatorSelect.value = normalizeIndicator(working.indicator);
	indicatorSelect.addEventListener('change', () => {
		controller.closeColorPopover();
		working.indicator = normalizeIndicator(indicatorSelect.value);
	});

	// Content regions skipped by default: frontmatter (Obsidian Properties),
	// fenced code blocks, inline code and comments. Frontmatter and comments
	// are always skipped; code blocks and inline code can be enabled per
	// marker.
	const regionsField = grid.createDiv({ cls: 'cc-field cc-regions-field' });
	regionsField.createDiv({ cls: 'cc-field-label', text: t('settings.alsoMatchInside') });
	const regionsControl = regionsField.createDiv({ cls: 'cc-region-options' });
	const regionOptions: Array<[MarkerRegion, string, string]> = [
		[
			'codeBlock',
			t('settings.regionCodeBlock'),
			t('settings.regionCodeBlockTitle'),
		],
		[
			'inlineCode',
			t('settings.regionInlineCode'),
			t('settings.regionInlineCodeTitle'),
		],
	];
	const selectedRegions = new Set(normalizeMatchRegions(working.matchRegions));
	const regionInputs: HTMLInputElement[] = [];
	for (const [region, label, title] of regionOptions) {
		const option = regionsControl.createEl('label', {
			cls: 'cc-region-option',
			attr: { title },
		});
		const input = option.createEl('input', {
			attr: {
				type: 'checkbox',
				'aria-label': t('settings.regionOptionAria', { label }),
			},
		});
		input.checked = selectedRegions.has(region);
		input.addEventListener('change', () => {
			controller.closeColorPopover();
			if (input.checked) selectedRegions.add(region);
			else selectedRegions.delete(region);
			working.matchRegions = normalizeMatchRegions(
				Array.from(selectedRegions)
			);
		});
		option.createSpan({ text: label });
		regionInputs.push(input);
	}

	// Keep every field below the switch disabled while the marker is off
	// or the card is read-only.
	syncDisabledState = () => {
		const enabled = working.enabled !== false;
		const blocked = !enabled || locked;
		grid.toggleClass('is-disabled', blocked);
		select.disabled = blocked;
		widthInput.disabled = blocked;
		widthStepper.setDisabled(blocked);
		bgParts.swatch.disabled = blocked;
		borderParts.swatch.disabled = blocked;
		scopeSelect.disabled = blocked;
		matchSelect.disabled = blocked;
		caseInput.disabled = blocked;
		indicatorSelect.disabled = blocked;
		for (const input of regionInputs) input.disabled = blocked;
		syncRadiusState();
	};
	syncDisabledState();
}
