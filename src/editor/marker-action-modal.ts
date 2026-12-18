import { App, Modal } from 'obsidian';
import { normalizeKeyword } from '../core/markers';
import { buildInlineStyle } from '../core/style';
import type { MarkerItem } from '../core/types';
import { t } from '../i18n';

export interface MarkerKeywordChoice {
	keyword: string;
	marker: string;
	item: MarkerItem;
}

export interface MarkerActionModalOptions {
	title: string;
	description: string;
	confirmLabel: string;
	initialKeyword: string;
	choices: readonly MarkerKeywordChoice[];
	onConfirm: (keyword: string) => void;
}

export class MarkerActionModal extends Modal {
	private readonly options: MarkerActionModalOptions;

	constructor(app: App, options: MarkerActionModalOptions) {
		super(app);
		this.options = options;
	}

	onOpen(): void {
		this.setTitle(this.options.title);
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: this.options.description });

		const field = this.contentEl.createDiv({ cls: 'cc-marker-action-field' });
		const input = field.createEl('input', {
			cls: 'cc-marker-keyword-input',
			attr: {
				type: 'text',
				placeholder: t('command.keywordPlaceholder'),
				'aria-label': t('command.keywordLabel'),
				spellcheck: 'false',
				autocomplete: 'off',
				autocapitalize: 'off',
			},
		});
		input.value = normalizeKeyword(this.options.initialKeyword);

		const errorEl = this.contentEl.createDiv({
			cls: 'cc-modal-error',
			attr: { role: 'alert' },
		});
		errorEl.hidden = true;
		const clearError = (): void => {
			errorEl.textContent = '';
			errorEl.hidden = true;
		};
		const showError = (message: string): void => {
			errorEl.textContent = message;
			errorEl.hidden = false;
		};

		if (this.options.choices.length > 0) {
			this.contentEl.createDiv({
				cls: 'cc-keyword-choices-label',
				text: t('command.keywordChoices'),
			});
			const list = this.contentEl.createDiv({ cls: 'cc-keyword-choices' });
			const seen = new Set<string>();
			for (const choice of this.options.choices) {
				const key = choice.keyword.toLowerCase();
				if (seen.has(key)) continue;
				seen.add(key);
				const btn = list.createEl('button', {
					cls: 'cc-keyword-choice',
					attr: {
						type: 'button',
						'aria-label': t('command.pickKeywordAria', {
							keyword: choice.keyword,
							marker: choice.marker,
						}),
						title: `${choice.marker} · ${choice.keyword}`,
					},
				});
				const swatch = btn.createSpan({ cls: 'cc-keyword-choice-swatch' });
				swatch.setAttribute('style', buildInlineStyle(choice.item));
				btn.createSpan({
					cls: 'cc-keyword-choice-keyword',
					text: choice.keyword,
				});
				btn.createSpan({
					cls: 'cc-keyword-choice-marker',
					text: choice.marker,
				});
				btn.addEventListener('click', () => {
					input.value = choice.keyword;
					clearError();
					input.focus();
				});
			}
		} else {
			this.contentEl.createDiv({
				cls: 'cc-keyword-choices-empty',
				text: t('command.keywordChoicesEmpty'),
			});
		}

		const submit = (): void => {
			const keyword = normalizeKeyword(input.value);
			if (!keyword) {
				showError(t('settings.keywordEmptyError'));
				input.focus();
				return;
			}
			const onConfirm = this.options.onConfirm;
			this.close();
			onConfirm(keyword);
		};

		const actions = this.contentEl.createDiv({ cls: 'cc-modal-actions' });
		const cancelBtn = actions.createEl('button', {
			text: t('common.cancel'),
			attr: { type: 'button' },
		});
		cancelBtn.addEventListener('click', () => this.close());
		const confirmBtn = actions.createEl('button', {
			text: this.options.confirmLabel,
			cls: 'mod-cta',
			attr: { type: 'button' },
		});
		confirmBtn.addEventListener('click', submit);
		input.addEventListener('input', clearError);
		input.addEventListener('keydown', (event) => {
			if (event.key !== 'Enter') return;
			event.preventDefault();
			submit();
		});
		input.focus();
		input.select();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
