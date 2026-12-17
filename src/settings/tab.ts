import {
	App,
	Modal,
	Notice,
	PluginSettingTab,
	setIcon,
	type SettingDefinitionItem,
} from 'obsidian';
import { MAX_RADIUS, MIN_RADIUS } from '../core/constants';
import {
	keywordNeedsSymbolWarning,
	normalizeKeyword,
	validateMarkerKeyword,
} from '../core/keyword';
import { applyCustomMarkerOrder } from '../core/order';
import { resetBuiltinPresets } from '../core/presets';
import {
	clampBorderWidth,
	clampRadius,
	defaultRadiusFor,
	normalizeIndicator,
	normalizeMatchMode,
	normalizeScope,
	normalizeStyle,
	supportsCustomRadius,
} from '../core/style';
import type { HighlightStyle, MarkerItem } from '../core/types';
import type MarkerHighlighterPlugin from '../main';
import { buildColorControl, ColorPopoverManager } from './color-control';
import { buildNumberStepper } from './number-stepper';

type SectionKey = 'custom' | 'presets';

interface ConfirmModalOptions {
	title: string;
	message: string;
	confirmLabel: string;
	onConfirm: () => void;
}

class ConfirmModal extends Modal {
	private readonly options: ConfirmModalOptions;

	constructor(app: App, options: ConfirmModalOptions) {
		super(app);
		this.options = options;
	}

	onOpen(): void {
		this.setTitle(this.options.title);
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: this.options.message });
		const actions = this.contentEl.createDiv({ cls: 'cc-modal-actions' });
		const cancelBtn = actions.createEl('button', {
			text: 'Cancel',
			attr: { type: 'button' },
		});
		cancelBtn.addEventListener('click', () => this.close());
		const confirmBtn = actions.createEl('button', {
			text: this.options.confirmLabel,
			cls: 'mod-warning',
			attr: { type: 'button' },
		});
		confirmBtn.addEventListener('click', () => {
			this.close();
			this.options.onConfirm();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class MarkerHighlighterSettingTab extends PluginSettingTab {
	plugin: MarkerHighlighterPlugin;
	private colorPopover = new ColorPopoverManager();
	private settingsRoot: HTMLElement | null = null;
	// Presets are read-only until the user explicitly unlocks editing.
	private presetsUnlocked = false;
	// Custom markers are read-only once saved; this maps persisted items that
	// are currently open for editing to their uncommitted draft copies.
	// `pendingDraft` is a brand-new marker that has not been saved yet and is
	// therefore not persisted in settings.items.
	private editDrafts = new Map<MarkerItem, MarkerItem>();
	private pendingDraft: MarkerItem | null = null;
	private cancelActiveDrag: (() => void) | null = null;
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
				desc: 'Highlight keywords in notes without changing the text. Each marker has its own keyword, background color, border, style preset, highlight area, match rule and left indicator.',
				aliases: [
					'Custom markers',
					'Built-in presets',
					'Marker Tree',
					'Highlight keywords',
					'Highlight area',
					'Match rule',
					'Left indicator',
					'Highlight scope',
					'Match mode',
					'Line background',
				],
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
		this.cancelActiveDrag?.();
		this.cancelActiveDrag = null;
		this.closeColorPopover();
		this.settingsRoot = root;
		root.empty();
		root.addClass('cc-settings');
		const containerEl = root;

		const headerRow = containerEl.createDiv({ cls: 'cc-settings-header' });
		headerRow.createEl('p', {
			cls: 'setting-item-description',
			text: 'Highlight keywords in notes without changing the text. Each marker has its own keyword, background color, border, style preset, highlight area, match rule and left indicator.',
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
			customEntries.length + (this.pendingDraft ? 1 : 0),
			'Your own markers. Use Add Marker to create one at the top; drag the handle to reorder them; click Edit on a saved marker to change its configuration.'
		);
		const addBtn = custom.actions.createEl('button', {
			cls: 'cc-section-btn is-cta',
			attr: { type: 'button', 'aria-label': 'Add a new custom marker' },
		});
		const addIcon = addBtn.createSpan({ cls: 'cc-section-btn-icon' });
		setIcon(addIcon, 'plus');
		addBtn.createSpan({ text: 'Add Marker' });
		addBtn.addEventListener('click', () => this.handleAddMarker());

		if (custom.body) {
			if (customEntries.length === 0 && !this.pendingDraft) {
				custom.body.createDiv({
					cls: 'cc-section-empty',
					text: 'No custom markers yet. Click Add Marker to create one.',
				});
			} else {
				if (this.pendingDraft) {
					this.renderItem(custom.body, this.pendingDraft, -1, {
						preset: false,
						editing: true,
						draft: true,
						presetUnlocked: false,
					});
				}
				for (const { item, index } of customEntries) {
					const editing = this.editDrafts.has(item);
					this.renderItem(custom.body, item, index, {
						preset: false,
						editing,
						draft: false,
						presetUnlocked: false,
					});
				}
			}
		}

		/* ---- Section 2: built-in presets (locked by default) ---- */
		const presets = makeSection(
			'presets',
			'Built-in presets',
			presetEntries.length,
			this.presetsUnlocked
				? 'Editing unlocked — click Edit on a preset to change it, then click Save. Click Done to lock the presets again.'
				: 'Locked: use each switch to enable or disable a preset. Click Edit Presets to enable per-preset editing.'
		);
		const resetBtn = presets.actions.createEl('button', {
			cls: 'cc-section-btn',
			attr: { type: 'button', title: 'Restore all built-in presets' },
		});
		const resetIcon = resetBtn.createSpan({ cls: 'cc-section-btn-icon' });
		setIcon(resetIcon, 'rotate-ccw');
		resetBtn.createSpan({ text: 'Reset to Defaults' });
		resetBtn.addEventListener('click', () => {
			this.closeColorPopover();
			new ConfirmModal(this.app, {
				title: 'Reset built-in presets?',
				message:
					'This restores all 11 built-in presets to their default keywords, styles, background colors, borders and enabled state. Any changes you made to built-in presets will be discarded. Your custom markers are kept.',
				confirmLabel: 'Reset to Defaults',
				onConfirm: () => {
					this.clearPresetDrafts();
					this.plugin.settings.items = resetBuiltinPresets(
						this.plugin.settings.items
					);
					this.presetsUnlocked = false;
					this.plugin.scheduleRefresh();
					this.rerender();
				},
			}).open();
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
		unlockBtn.createSpan({ text: this.presetsUnlocked ? 'Done' : 'Edit Presets' });
		unlockBtn.addEventListener('click', () => {
			this.closeColorPopover();
			this.presetsUnlocked = !this.presetsUnlocked;
			if (!this.presetsUnlocked) this.clearPresetDrafts();
			this.rerender();
		});

		if (presets.body) {
			if (presetEntries.length === 0) {
				presets.body.createDiv({
					cls: 'cc-section-empty',
					text: 'No built-in presets. Click Reset to Defaults above to restore them.',
				});
			} else {
				for (const { item, index } of presetEntries) {
					const editing = this.editDrafts.has(item);
					this.renderItem(presets.body, item, index, {
						preset: true,
						editing,
						draft: false,
						presetUnlocked: this.presetsUnlocked,
					});
				}
			}
		}
	}

	hide(): void {
		this.cancelActiveDrag?.();
		this.cancelActiveDrag = null;
		this.closeColorPopover();
		this.presetsUnlocked = false;
		this.settingsRoot = null;
		// Closing the settings tab discards unsaved edits and drafts.
		this.editDrafts.clear();
		this.pendingDraft = null;
	}

	private savedCustomCards(container: HTMLElement): HTMLElement[] {
		return Array.from(container.children).filter(
			(child): child is HTMLElement =>
				child.classList.contains('cc-setting-card') &&
				!child.hasAttribute('data-draft')
		);
	}

	private attachCustomDrag(card: HTMLElement, handle: HTMLElement): void {
		const beginDrag = (startY: number, pointerId: number | null): void => {
			const container = card.parentElement;
			if (!container) return;
			this.cancelActiveDrag?.();
			this.cancelActiveDrag = null;

			const initialRect = card.getBoundingClientRect();
			const grabOffsetY = startY - initialRect.top;
			const initialCards = this.savedCustomCards(container);
			const initialIndex = initialCards.indexOf(card);
			const others = initialCards.filter((el) => el !== card);
			const usePointerCapture = pointerId !== null;
			const originalStyle = card.getAttribute('style');
			let dragging = false;
			let finished = false;
			let placeholder: HTMLElement | null = null;
			let dropIndex = initialIndex;
			let currentIndex = initialIndex;

			const setImportant = (
				el: HTMLElement,
				name: string,
				value: string
			): void => {
				el.style.setProperty(name, value, 'important');
			};

			const cancelAnimations = (el: HTMLElement): void => {
				if (typeof el.getAnimations !== 'function') return;
				for (const animation of el.getAnimations()) animation.cancel();
			};

			// Compare the floating card's center against the remaining cards'
			// layout boxes (offsetTop ignores running FLIP transforms, so
			// mid-animation shifts cannot feed back into the target slot).
			const computeDropIndex = (pointerY: number): number => {
				const containerTop = container.getBoundingClientRect().top;
				const cardCenter =
					pointerY -
					grabOffsetY +
					initialRect.height / 2 -
					containerTop;
				let index = 0;
				for (const el of others) {
					const center = el.offsetTop + el.offsetHeight / 2;
					if (center < cardCenter) index++;
				}
				return index;
			};

			// Move the dashed slot to the new insertion point and FLIP-slide
			// every affected card (and the slot itself) from its old visual
			// position to its new layout position.
			const movePlaceholder = (index: number): void => {
				if (!placeholder || index === currentIndex) return;
				const target = placeholder;
				const animated: HTMLElement[] = [...others, target];
				const oldTops = new Map<HTMLElement, number>();
				for (const el of animated) {
					oldTops.set(el, el.getBoundingClientRect().top);
				}
				for (const el of animated) cancelAnimations(el);
				container.insertBefore(target, others[index] ?? null);
				currentIndex = index;
				for (const el of animated) {
					const oldTop = oldTops.get(el);
					if (oldTop === undefined) continue;
					const delta = oldTop - el.getBoundingClientRect().top;
					if (Math.abs(delta) < 0.5 || typeof el.animate !== 'function') {
						continue;
					}
					el.animate(
						[
							{ transform: `translateY(${delta}px)` },
							{ transform: 'translateY(0)' },
						],
						{
							duration: 170,
							easing: 'cubic-bezier(0.2, 0, 0, 1)',
						}
					);
				}
			};

			const startDragging = (): void => {
				const containerRect = container.getBoundingClientRect();
				container.addClass('is-reordering');
				document.body.classList.add('cc-marker-dragging');

				placeholder = createDiv({ cls: 'cc-card-drag-placeholder' });
				placeholder.style.height = `${initialRect.height}px`;
				container.insertBefore(placeholder, card);

				// Float the real card element itself (no clone, no body-level
				// overlay) so it always renders in the same DOM it came from and
				// tracks the pointer on every mousemove.
				card.addClass('is-floating');
				setImportant(card, 'position', 'absolute');
				setImportant(
					card,
					'left',
					`${initialRect.left - containerRect.left}px`
				);
				setImportant(
					card,
					'top',
					`${initialRect.top - containerRect.top}px`
				);
				setImportant(card, 'width', `${initialRect.width}px`);
				setImportant(card, 'margin', '0');
				setImportant(card, 'z-index', '1000');
				setImportant(card, 'pointer-events', 'none');
				setImportant(card, 'transition', 'none');
				setImportant(card, 'will-change', 'transform');
			};

			const handleMove = (clientY: number): void => {
				if (!dragging) {
					if (Math.abs(clientY - startY) < 3) return;
					dragging = true;
					startDragging();
					if (pointerId !== null) {
						try {
							handle.setPointerCapture(pointerId);
						} catch {
							// Best-effort; window listeners still receive moves.
						}
					}
				}
				setImportant(
					card,
					'transform',
					`translate3d(0, ${clientY - startY}px, 0)`
				);
				const nextIndex = computeDropIndex(clientY);
				if (nextIndex !== dropIndex) {
					dropIndex = nextIndex;
					movePlaceholder(dropIndex);
				}
			};

			const finish = (commit: boolean): void => {
				if (finished) return;
				finished = true;
				if (usePointerCapture) {
					window.removeEventListener('pointermove', onPointerMove, true);
					window.removeEventListener('pointerup', onPointerUp, true);
					window.removeEventListener('pointercancel', onPointerCancel, true);
				} else {
					window.removeEventListener('mousemove', onMouseMove, true);
					window.removeEventListener('mouseup', onMouseUp, true);
				}
				window.removeEventListener('keydown', onKeyDown, true);
				window.removeEventListener('blur', onBlur);
				this.cancelActiveDrag = null;
				if (pointerId !== null) {
					try {
						handle.releasePointerCapture(pointerId);
					} catch {
						// Capture may never have been acquired.
					}
				}
				for (const el of others) cancelAnimations(el);
				if (placeholder) cancelAnimations(placeholder);
				placeholder?.remove();
				placeholder = null;
				container.removeClass('is-reordering');
				document.body.classList.remove('cc-marker-dragging');
				card.removeClass('is-floating');
				if (originalStyle === null) {
					card.removeAttribute('style');
				} else {
					card.setAttribute('style', originalStyle);
				}
				if (!dragging || !commit) return;
				if (dropIndex === initialIndex || initialIndex < 0) return;

				const ordered = others
					.map((el) => this.plugin.settings.items[Number(el.dataset.index)])
					.filter(
						(entry): entry is MarkerItem =>
							entry !== undefined && entry.preset !== true
					);
				const draggedItem =
					this.plugin.settings.items[Number(card.dataset.index)];
				if (!draggedItem || draggedItem.preset === true) return;
				ordered.splice(dropIndex, 0, draggedItem);
				if (applyCustomMarkerOrder(this.plugin.settings.items, ordered)) {
					this.plugin.scheduleRefresh();
				}
				this.rerender();
			};

			const onMouseMove = (moveEvent: MouseEvent) => {
				moveEvent.preventDefault();
				handleMove(moveEvent.clientY);
			};
			const onMouseUp = (upEvent: MouseEvent) => {
				if (upEvent.button !== 0) return;
				finish(true);
			};
			const onPointerMove = (moveEvent: PointerEvent) => {
				if (moveEvent.pointerId !== pointerId) return;
				moveEvent.preventDefault();
				handleMove(moveEvent.clientY);
			};
			const onPointerUp = (upEvent: PointerEvent) => {
				if (upEvent.pointerId !== pointerId) return;
				finish(true);
			};
			const onPointerCancel = (cancelEvent: PointerEvent) => {
				if (cancelEvent.pointerId !== pointerId) return;
				finish(false);
			};
			const onKeyDown = (keyEvent: KeyboardEvent) => {
				if (keyEvent.key !== 'Escape') return;
				keyEvent.preventDefault();
				finish(false);
			};
			const onBlur = () => finish(false);

			this.cancelActiveDrag = () => finish(false);
			if (usePointerCapture) {
				window.addEventListener('pointermove', onPointerMove, true);
				window.addEventListener('pointerup', onPointerUp, true);
				window.addEventListener('pointercancel', onPointerCancel, true);
			} else {
				window.addEventListener('mousemove', onMouseMove, true);
				window.addEventListener('mouseup', onMouseUp, true);
			}
			window.addEventListener('keydown', onKeyDown, true);
			window.addEventListener('blur', onBlur);
		};

		// Never let the browser start its own native drag from the handle.
		handle.addEventListener('dragstart', (event) => event.preventDefault());
		// Mouse uses the classic mouse event path (rock-solid in Electron);
		// touch and pen use pointer events.
		handle.addEventListener('mousedown', (event) => {
			if (event.button !== 0) return;
			event.preventDefault();
			event.stopPropagation();
			beginDrag(event.clientY, null);
		});
		handle.addEventListener('pointerdown', (event) => {
			if (event.pointerType === 'mouse') return;
			event.preventDefault();
			event.stopPropagation();
			beginDrag(event.clientY, event.pointerId);
		});
	}

	private clearPresetDrafts(): void {
		for (const key of Array.from(this.editDrafts.keys())) {
			if (key.preset === true) this.editDrafts.delete(key);
		}
	}

	private handleAddMarker(): void {
		this.closeColorPopover();
		this.collapsedSections.custom = false;

		// Never create a second empty marker while one is already being edited.
		if (this.pendingDraft) {
			this.rerender();
			this.revealAndFocusCard('[data-draft="true"]');
			return;
		}
		const blankExisting = this.plugin.settings.items.find(
			(item) => item.preset !== true && normalizeKeyword(item.keyword) === ''
		);
		if (blankExisting) {
			this.editDrafts.set(blankExisting, { ...blankExisting });
			const existingIndex = this.plugin.settings.items.indexOf(blankExisting);
			this.rerender();
			this.revealAndFocusCard(`.cc-setting-card[data-index="${existingIndex}"]`);
			return;
		}

		this.pendingDraft = {
			keyword: '',
			color: '#fff3a3',
			borderColor: '#9a8a3c',
			borderWidth: 0,
			style: 'rounded',
			radius: defaultRadiusFor('rounded'),
			scope: 'keyword',
			matchMode: 'word',
			indicator: 'none',
			enabled: true,
			preset: false,
			ignoreKeywordWarning: false,
		};
		this.rerender();
		this.revealAndFocusCard('[data-draft="true"]');
	}

	private revealAndFocusCard(selector: string): void {
		const root = this.settingsRoot ?? this.containerEl;
		const card = root.querySelector<HTMLElement>(selector);
		if (!card) return;
		if (typeof card.scrollIntoView === 'function') {
			card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		}
		const keywordInput = card.querySelector<HTMLInputElement>(
			'.cc-keyword-field input'
		);
		if (keywordInput) keywordInput.focus({ preventScroll: true });
	}

	renderItem(
		containerEl: HTMLElement,
		item: MarkerItem,
		index: number,
		options: {
			preset: boolean;
			editing: boolean;
			draft: boolean;
			presetUnlocked: boolean;
		}
	): void {
		const { preset, editing, draft, presetUnlocked } = options;
		const isCustom = !preset;
		const locked = !editing;
		// Editing cards work on a draft copy so nothing is applied until Save.
		const working: MarkerItem =
			editing && !draft ? this.editDrafts.get(item) ?? { ...item } : item;
		// Presets can only be edited per card after Edit Presets is enabled.
		const canEdit = isCustom || presetUnlocked;
		const canDelete = isCustom || presetUnlocked;

		const card = containerEl.createDiv({
			cls: `cc-setting-card${locked ? ' is-locked' : ''}`,
		});
		if (draft) {
			card.setAttribute('data-draft', 'true');
		} else {
			card.setAttribute('data-index', String(index));
		}

		/* ---- Row 1: drag handle + keyword + edit/save + enable switch + delete ---- */
		const headRow = card.createDiv({ cls: 'cc-keyword-row' });

		if (isCustom && !draft) {
			const dragHandle = headRow.createSpan({
				cls: 'cc-card-drag-handle',
				attr: {
					role: 'button',
					tabindex: '0',
					'aria-label': 'Drag to reorder marker',
					title: 'Drag to reorder',
				},
			});
			setIcon(dragHandle, 'grip-vertical');
			this.attachCustomDrag(card, dragHandle);
		}

		const keywordField = headRow.createDiv({ cls: 'cc-keyword-field' });
		keywordField.createDiv({ cls: 'cc-field-label', text: 'Keyword' });
		const keywordInput = keywordField.createEl('input', {
			cls: 'cc-text-input',
			attr: { type: 'text', placeholder: 'e.g. TODO:', spellcheck: 'false' },
		});
		keywordInput.value = working.keyword;
		keywordInput.disabled = locked;
		let syncKeywordWarning: (() => void) | null = null;
		let syncKeywordValidation: (() => void) | null = null;
		if (locked) {
			keywordInput.title = canEdit
				? 'Click Edit to change this marker'
				: 'Preset locked — click Edit Presets to enable editing';
		} else {
			keywordInput.addEventListener('input', () => {
				this.closeColorPopover();
				working.keyword = keywordInput.value;
				// Editing the keyword clears an earlier "Ignore" acknowledgement
				// so the warning is re-evaluated for the new value.
				if (working.ignoreKeywordWarning) working.ignoreKeywordWarning = false;
				syncKeywordWarning?.();
				syncKeywordValidation?.();
			});
		}

		const actions = headRow.createDiv({ cls: 'cc-card-actions' });

		// Left to right: Edit/Save, enable switch, delete. The switch stays
		// usable even when the rest of the card is read-only.
		const actionBtn = actions.createEl('button', {
			cls: `cc-card-btn${editing ? ' is-primary' : ''}`,
			attr: {
				type: 'button',
				'aria-label': editing ? 'Save this marker' : 'Edit this marker',
				title: editing
					? 'Save this marker'
					: canEdit
						? 'Edit this marker'
						: 'Preset locked — click Edit Presets to enable editing',
			},
		});
		const actionIcon = actionBtn.createSpan({ cls: 'cc-card-btn-icon' });
		setIcon(actionIcon, editing ? 'check' : 'pencil');
		actionBtn.createSpan({ text: editing ? 'Save' : 'Edit' });
		actionBtn.disabled = locked && !canEdit;
		actionBtn.addEventListener('click', () => {
			this.closeColorPopover();
			if (!editing) {
				if (!canEdit) return;
				this.editDrafts.set(item, { ...item });
				this.rerender();
				this.revealAndFocusCard(`.cc-setting-card[data-index="${index}"]`);
				return;
			}
			const currentItem = draft ? undefined : item;
			const issue = validateMarkerKeyword(
				working.keyword,
				this.plugin.settings.items,
				currentItem
			);
			if (issue) {
				syncKeywordValidation?.();
				keywordInput.focus();
				return;
			}
			const normalized = normalizeKeyword(working.keyword);
			if (draft) {
				const committed: MarkerItem = {
					...working,
					keyword: normalized,
					preset: false,
				};
				this.pendingDraft = null;
				// The newest marker always appears at the top of the list.
				this.plugin.settings.items.unshift(committed);
			} else {
				working.keyword = normalized;
				Object.assign(item, working);
				this.editDrafts.delete(item);
			}
			this.plugin.scheduleRefresh();
			this.rerender();
		});

		const toggle = actions.createEl('button', {
			cls: 'cc-switch',
			attr: {
				type: 'button',
				role: 'switch',
				'aria-label': 'Enable this marker',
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
				on ? 'Enabled — click to disable' : 'Disabled — click to enable'
			);
			syncDisabledState?.();
		};
		syncToggle();
		toggle.addEventListener('click', () => {
			this.closeColorPopover();
			working.enabled = working.enabled === false;
			syncToggle();
			// Read-only cards apply the switch immediately. While editing, the
			// change is part of the draft and is committed when Save is clicked.
			if (!editing) this.plugin.scheduleRefresh();
		});

		if (canDelete) {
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
				this.closeColorPopover();
				const label = normalizeKeyword(item.keyword) || 'unsaved marker';
				const message = draft
					? 'Discard this new marker? It has not been saved yet.'
					: preset
						? `Delete the built-in preset \u201c${label}\u201d? It will be removed from the preset list. You can undo this within 5 seconds.`
						: `Delete the marker \u201c${label}\u201d? Its highlight style will be removed. You can undo this within 5 seconds.`;
				new ConfirmModal(this.app, {
					title: draft ? 'Discard marker?' : 'Delete marker?',
					message,
					confirmLabel: draft ? 'Discard' : 'Delete',
					onConfirm: () => {
						if (draft) {
							const removed = this.pendingDraft;
							this.pendingDraft = null;
							this.rerender();
							this.showUndoNotice('Discarded unsaved marker.', () => {
								this.pendingDraft = removed;
								this.rerender();
							});
							return;
						}
						const removedDraft = this.editDrafts.get(item);
						this.editDrafts.delete(item);
						const removedIndex = this.plugin.settings.items.indexOf(item);
						if (removedIndex !== -1) {
							this.plugin.settings.items.splice(removedIndex, 1);
						}
						this.plugin.scheduleRefresh();
						this.rerender();
						this.showUndoNotice(`Deleted marker \u201c${label}\u201d.`, () => {
							const insertAt = Math.min(
								removedIndex === -1
									? this.plugin.settings.items.length
									: removedIndex,
								this.plugin.settings.items.length
							);
							this.plugin.settings.items.splice(insertAt, 0, item);
							if (removedDraft) this.editDrafts.set(item, removedDraft);
							this.plugin.scheduleRefresh();
							this.rerender();
						});
					},
				}).open();
			});
		}

		// Inline validation for markers being edited (empty or duplicate
		// keyword). The red outline stays until the value is valid.
		const keywordErrorEl = card.createDiv({
			cls: 'cc-keyword-error',
			attr: { role: 'alert' },
		});
		syncKeywordValidation = () => {
			if (!editing) {
				keywordInput.classList.remove('is-invalid');
				keywordErrorEl.classList.remove('is-visible');
				return;
			}
			const currentItem = draft ? undefined : item;
			const issue = validateMarkerKeyword(
				working.keyword,
				this.plugin.settings.items,
				currentItem
			);
			const invalid = issue !== null;
			keywordInput.toggleClass('is-invalid', invalid);
			keywordInput.setAttribute('aria-invalid', String(invalid));
			keywordErrorEl.toggleClass('is-visible', invalid);
			if (issue === 'empty') {
				keywordErrorEl.setText('Enter a keyword for this marker.');
			} else if (issue === 'duplicate') {
				keywordErrorEl.setText(
					`Keyword “${normalizeKeyword(working.keyword)}” is already used by another marker.`
				);
			}
		};
		syncKeywordValidation();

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
				text: 'Add Colon',
				attr: { type: 'button', title: 'Append “:” to the keyword' },
			});
			addColonBtn.addEventListener('click', () => {
				const value = keywordInput.value.replace(/\s+$/, '');
				if (!value || /[:：]$/.test(value)) return;
				working.keyword = `${value}:`;
				working.ignoreKeywordWarning = false;
				keywordInput.value = working.keyword;
				keywordInput.focus();
				syncKeywordWarning?.();
				syncKeywordValidation?.();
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
				working.ignoreKeywordWarning = true;
				syncKeywordWarning?.();
			});

			syncKeywordWarning = () => {
				const value = normalizeKeyword(working.keyword);
				const show =
					keywordNeedsSymbolWarning(value) &&
					working.ignoreKeywordWarning !== true;
				warningEl.toggleClass('is-visible', show);
				warningEl.setAttribute('aria-hidden', String(!show));
				if (show) {
					warningText.setText(
						`Keyword “${value}” does not end with “:” or another symbol, so it can also match ordinary prose containing “${value}” (case-insensitive). Add a trailing “:” or other symbol, or click Ignore if this is intentional.`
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
		const select = styleField.createEl('select', { cls: 'cc-style-select' });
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
		select.value = normalizeStyle(working.style);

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
		radiusInput.value = String(
			clampRadius(working.radius, defaultRadiusFor(working.style))
		);
		radiusGroup.createSpan({ cls: 'cc-unit', text: 'px' });
		const radiusStepper = buildNumberStepper(radiusGroup, radiusInput, {
			min: MIN_RADIUS,
			max: MAX_RADIUS,
			step: 1,
			label: 'corner radius',
			onChange: (value) => {
				working.radius = clampRadius(value, defaultRadiusFor(working.style));
			},
		});

		const syncRadiusState = () => {
			const supported = supportsCustomRadius(working.style);
			const enabled = working.enabled !== false;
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
			if (!supportsCustomRadius(working.style)) return;
			working.radius = clampRadius(radiusInput.value, defaultRadiusFor(working.style));
			radiusStepper.sync();
		});

		select.addEventListener('change', () => {
			this.closeColorPopover();
			working.style = normalizeStyle(select.value);
			// Switching presets resets the radius to that preset's default so
			// e.g. moving to Pill still yields a fully rounded pill.
			working.radius = defaultRadiusFor(working.style);
			radiusInput.value = String(working.radius);
			syncRadiusState();
		});

		// Background color
		const bgField = grid.createDiv({ cls: 'cc-field' });
		bgField.createDiv({ cls: 'cc-field-label', text: 'Background' });
		const bgControl = bgField.createDiv({ cls: 'cc-color-control' });
		const bgParts = buildColorControl(
			bgControl,
			() => working.color,
			(color) => {
				working.color = color;
			},
			this.colorPopover,
			this.settingsRoot ?? this.containerEl
		);

		// Border color + width
		const borderField = grid.createDiv({ cls: 'cc-field cc-border-field' });
		borderField.createDiv({ cls: 'cc-field-label', text: 'Border' });
		const borderControl = borderField.createDiv({ cls: 'cc-border-control' });
		const borderParts = buildColorControl(
			borderControl,
			() => working.borderColor,
			(color) => {
				working.borderColor = color;
			},
			this.colorPopover,
			this.settingsRoot ?? this.containerEl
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
		widthInput.value = String(clampBorderWidth(working.borderWidth));
		widthGroup.createSpan({ cls: 'cc-unit', text: 'px' });
		const widthStepper = buildNumberStepper(widthGroup, widthInput, {
			min: 0,
			max: 8,
			step: 1,
			label: 'border width',
			onChange: (value) => {
				working.borderWidth = clampBorderWidth(value);
			},
		});
		widthInput.addEventListener('input', () => {
			this.closeColorPopover();
			working.borderWidth = clampBorderWidth(widthInput.value);
			widthStepper.sync();
		});

		// Highlight area: how much text around the keyword receives the tint.
		const scopeField = grid.createDiv({ cls: 'cc-field' });
		scopeField.createDiv({ cls: 'cc-field-label', text: 'Highlight area' });
		const scopeSelect = scopeField.createEl('select', {
			cls: 'cc-field-select',
			attr: {
				'aria-label': 'Highlight area',
				title: 'How much of the text around the keyword is highlighted',
			},
		});
		const scopeOptions: Array<[MarkerItem['scope'], string]> = [
			['keyword', 'Keyword only'],
			['line', 'Whole line'],
			['paragraph', 'Whole paragraph'],
		];
		for (const [value, label] of scopeOptions) {
			const option = scopeSelect.createEl('option', { text: label });
			option.value = value;
		}
		scopeSelect.value = normalizeScope(working.scope);
		scopeSelect.addEventListener('change', () => {
			this.closeColorPopover();
			working.scope = normalizeScope(scopeSelect.value);
		});

		// Keyword match rule: whole word (default), substring, or line start.
		const matchField = grid.createDiv({ cls: 'cc-field' });
		matchField.createDiv({ cls: 'cc-field-label', text: 'Match rule' });
		const matchSelect = matchField.createEl('select', {
			cls: 'cc-field-select',
			attr: {
				'aria-label': 'Keyword match rule',
				title: 'How the keyword is matched against note text',
			},
		});
		const matchOptions: Array<[MarkerItem['matchMode'], string]> = [
			['word', 'Whole word'],
			['contains', 'Contains'],
			['line-start', 'Line start only'],
		];
		for (const [value, label] of matchOptions) {
			const option = matchSelect.createEl('option', { text: label });
			option.value = value;
		}
		matchSelect.value = normalizeMatchMode(working.matchMode);
		matchSelect.addEventListener('change', () => {
			this.closeColorPopover();
			working.matchMode = normalizeMatchMode(matchSelect.value);
			syncKeywordWarning?.();
		});

		// Optional left indicator: a one-line-tall bar at the matched line's
		// start, or a thin continuous border along the highlighted area.
		const indicatorField = grid.createDiv({ cls: 'cc-field' });
		indicatorField.createDiv({ cls: 'cc-field-label', text: 'Left indicator' });
		const indicatorSelect = indicatorField.createEl('select', {
			cls: 'cc-field-select',
			attr: {
				'aria-label': 'Left indicator style',
				title: 'Line-start bar marks only the matched line; left border runs along the whole highlighted area',
			},
		});
		const indicatorOptions: Array<[MarkerItem['indicator'], string]> = [
			['none', 'None'],
			['marker', 'Line-start bar'],
			['line', 'Left border'],
		];
		for (const [value, label] of indicatorOptions) {
			const option = indicatorSelect.createEl('option', { text: label });
			option.value = value;
		}
		indicatorSelect.value = normalizeIndicator(working.indicator);
		indicatorSelect.addEventListener('change', () => {
			this.closeColorPopover();
			working.indicator = normalizeIndicator(indicatorSelect.value);
		});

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
			indicatorSelect.disabled = blocked;
			syncRadiusState();
		};
		syncDisabledState();
	}

	private showUndoNotice(message: string, undo: () => void): void {
		const notice = new Notice(message, 5000);
		const parts = notice as unknown as {
			containerEl?: HTMLElement;
			noticeEl?: HTMLElement;
		};
		// `containerEl` exists on newer versions (1.8.7+); `noticeEl` covers older
		// ones. Both are read through a cast so the code works on 1.7.2+.
		// Tag both the outer box and message element so the CSS palette applies
		// on every supported Obsidian version.
		for (const el of [parts.containerEl, parts.noticeEl]) {
			el?.classList.add('cc-notice');
		}
		const host = parts.noticeEl ?? parts.containerEl;
		if (!host) return;
		const undoBtn = host.createEl('button', {
			text: 'Undo',
			cls: 'cc-notice-undo',
			attr: { type: 'button', 'aria-label': 'Undo delete marker' },
		});
		undoBtn.addEventListener('click', () => {
			undoBtn.disabled = true;
			undo();
			notice.hide();
		});
	}

	private closeColorPopover(): void {
		this.colorPopover.close();
	}
}
