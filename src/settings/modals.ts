import { App, Modal, Notice } from 'obsidian';
import { t } from '../i18n';

export interface ConfirmModalDetail {
	label: string;
	value: string;
}

export interface ConfirmModalOptions {
	title: string;
	message: string;
	confirmLabel: string;
	details?: ConfirmModalDetail[];
	onConfirm: () => void;
}

export class ConfirmModal extends Modal {
	private readonly options: ConfirmModalOptions;

	constructor(app: App, options: ConfirmModalOptions) {
		super(app);
		this.options = options;
	}

	onOpen(): void {
		this.setTitle(this.options.title);
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: this.options.message });
		const details = this.options.details ?? [];
		if (details.length > 0) {
			const detailsEl = this.contentEl.createDiv({ cls: 'cc-modal-details' });
			for (const detail of details) {
				const row = detailsEl.createDiv({ cls: 'cc-modal-detail' });
				row.createDiv({
					cls: 'cc-modal-detail-label',
					text: detail.label,
				});
				row.createDiv({
					cls: 'cc-modal-detail-value',
					text: detail.value,
				});
			}
		}
		const actions = this.contentEl.createDiv({ cls: 'cc-modal-actions' });
		const cancelBtn = actions.createEl('button', {
			text: t('common.cancel'),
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
		cancelBtn.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export interface ExportConfigModalOptions {
	title: string;
	description: string;
	json: string;
	filename: string;
}

export class ExportConfigModal extends Modal {
	private readonly options: ExportConfigModalOptions;

	constructor(app: App, options: ExportConfigModalOptions) {
		super(app);
		this.options = options;
	}

	onOpen(): void {
		this.setTitle(this.options.title);
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: this.options.description });
		const area = this.contentEl.createEl('textarea', {
			cls: 'cc-config-textarea',
			attr: {
				readonly: 'readonly',
				spellcheck: 'false',
				'aria-label': this.options.title,
			},
		});
		area.value = this.options.json;

		const copyText = async (): Promise<boolean> => {
			try {
				if (
					navigator.clipboard &&
					typeof navigator.clipboard.writeText === 'function'
				) {
					await navigator.clipboard.writeText(this.options.json);
					return true;
				}
			} catch {
				// Fall back to selecting the textarea and copying it.
			}
			area.focus();
			area.select();
			return false;
		};

		const actions = this.contentEl.createDiv({ cls: 'cc-modal-actions' });
		const closeBtn = actions.createEl('button', {
			text: t('common.close'),
			attr: { type: 'button' },
		});
		closeBtn.addEventListener('click', () => this.close());
		const copyBtn = actions.createEl('button', {
			text: t('settings.copyJson'),
			attr: { type: 'button' },
		});
		copyBtn.addEventListener('click', () => {
			void copyText().then((copied) => {
				new Notice(
					t(copied ? 'settings.exportCopied' : 'settings.exportCopyFailed')
				);
				if (copied) this.close();
			});
		});
		const downloadBtn = actions.createEl('button', {
			text: t('settings.downloadJson'),
			cls: 'mod-cta',
			attr: { type: 'button' },
		});
		downloadBtn.addEventListener('click', () => {
			try {
				const doc = this.contentEl.ownerDocument;
				const blob = new Blob([this.options.json], {
					type: 'application/json',
				});
				const url = URL.createObjectURL(blob);
				const link = doc.body.createEl('a', {
					href: url,
					attr: {
						download: this.options.filename,
						'aria-hidden': 'true',
						tabindex: '-1',
					},
				});
				link.hidden = true;
				link.click();
				link.remove();
				window.setTimeout(() => URL.revokeObjectURL(url), 1000);
				new Notice(t('settings.exportDownloaded'));
				this.close();
			} catch {
				new Notice(t('settings.exportFailed'));
			}
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export type ImportConfigModalOutcome =
	| { error: string }
	| { proceed: () => void };

export interface ImportConfigModalOptions {
	title: string;
	description: string;
	placeholder: string;
	/** Validates the text; errors stay inside the dialog, proceed runs after close. */
	onImport: (text: string) => ImportConfigModalOutcome;
}

export class ImportConfigModal extends Modal {
	private readonly options: ImportConfigModalOptions;

	constructor(app: App, options: ImportConfigModalOptions) {
		super(app);
		this.options = options;
	}

	onOpen(): void {
		this.setTitle(this.options.title);
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: this.options.description });
		const area = this.contentEl.createEl('textarea', {
			cls: 'cc-config-textarea',
			attr: {
				spellcheck: 'false',
				placeholder: this.options.placeholder,
				'aria-label': this.options.title,
			},
		});
		const errorEl = this.contentEl.createDiv({
			cls: 'cc-modal-error',
			attr: { role: 'alert' },
		});
		errorEl.hidden = true;
		const showError = (message: string): void => {
			errorEl.textContent = message;
			errorEl.hidden = false;
		};
		const clearError = (): void => {
			errorEl.textContent = '';
			errorEl.hidden = true;
		};
		const submit = (text: string): void => {
			if (!text.trim()) {
				showError(t('settings.importEmpty'));
				area.focus();
				return;
			}
			const outcome = this.options.onImport(text);
			if ('error' in outcome) {
				showError(outcome.error);
				return;
			}
			this.close();
			outcome.proceed();
		};

		const actions = this.contentEl.createDiv({ cls: 'cc-modal-actions' });
		const cancelBtn = actions.createEl('button', {
			text: t('common.cancel'),
			attr: { type: 'button' },
		});
		cancelBtn.addEventListener('click', () => this.close());
		const fileInput = this.contentEl.createEl('input', {
			cls: 'cc-import-input',
			attr: {
				type: 'file',
				accept: '.json,application/json',
				tabindex: '-1',
				'aria-hidden': 'true',
			},
		});
		const fileBtn = actions.createEl('button', {
			text: t('settings.importFile'),
			attr: { type: 'button' },
		});
		fileBtn.addEventListener('click', () => fileInput.click());
		const importBtn = actions.createEl('button', {
			text: t('settings.importConfirmLabel'),
			cls: 'mod-cta',
			attr: { type: 'button' },
		});
		importBtn.addEventListener('click', () => submit(area.value));
		area.addEventListener('input', clearError);
		fileInput.addEventListener('change', () => {
			const file = fileInput.files && fileInput.files[0];
			fileInput.value = '';
			if (!file) return;
			void file
				.text()
				.then((text) => {
					area.value = text;
					clearError();
					submit(text);
				})
				.catch(() => {
					showError(t('settings.importReadError'));
				});
		});
		area.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export function showUndoNotice(
	message: string,
	undo: () => void
): void {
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
		text: t('common.undo'),
		cls: 'cc-notice-undo',
		attr: { type: 'button', 'aria-label': t('notice.undoAria') },
	});
	undoBtn.addEventListener('click', () => {
		undoBtn.disabled = true;
		undo();
		notice.hide();
	});
}
