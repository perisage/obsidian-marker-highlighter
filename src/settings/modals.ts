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
