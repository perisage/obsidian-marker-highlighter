import {
	cloneExclusionRules,
	normalizeFolderPattern,
	validateExclusionPattern,
	type ExclusionMode,
	type ExclusionRule,
	type ExclusionTarget,
} from '../../core/exclusions';
import { t } from '../../i18n';
import type { SettingsController } from './editor';

function modeOptions(): Array<[ExclusionMode, string]> {
	return [
		['highlight', t('settings.exclusionModeHighlight')],
		['stats', t('settings.exclusionModeStats')],
		['both', t('settings.exclusionModeBoth')],
	];
}

function targetOptions(): Array<[ExclusionTarget, string]> {
	return [
		['folder', t('settings.exclusionTargetFolder')],
		['file', t('settings.exclusionTargetFile')],
	];
}

function placeholderFor(target: ExclusionTarget): string {
	return target === 'folder'
		? t('settings.exclusionFolderPlaceholder')
		: t('settings.exclusionFilePlaceholder');
}

function focusInput(input: HTMLInputElement): void {
	input.focus({ preventScroll: true });
	input.select();
}

function errorMessageFor(
	target: ExclusionTarget,
	issue: string | null
): string {
	if (issue === 'empty') {
		return target === 'folder'
			? t('settings.exclusionFolderEmptyError')
			: t('settings.exclusionFileEmptyError');
	}
	if (issue === 'invalid') return t('settings.exclusionInvalidError');
	return '';
}

function commitRules(controller: SettingsController, rules: ExclusionRule[]): void {
	controller.plugin.settings.exclusions.rules = cloneExclusionRules(rules);
	controller.scheduleRefresh();
}

function buildRuleRow(
	controller: SettingsController,
	rule: ExclusionRule,
	index: number,
	rules: ExclusionRule[]
): HTMLElement {
	const row = controller.root().createDiv({ cls: 'cc-exclusion-row' });
	const input = row.createEl('input', {
		cls: 'cc-text-input cc-exclusion-input',
		attr: {
			type: 'text',
			spellcheck: 'false',
			placeholder: placeholderFor(rule.target),
			'aria-label': t('settings.exclusionPatternAria'),
		},
	});
	input.value = rule.pattern;

	const targetSelect = row.createEl('select', {
		cls: 'cc-field-select cc-exclusion-target',
		attr: { 'aria-label': t('settings.exclusionTargetAria') },
	});
	for (const [value, label] of targetOptions()) {
		const option = targetSelect.createEl('option', { text: label });
		option.value = value;
	}
	targetSelect.value = rule.target;

	const modeSelect = row.createEl('select', {
		cls: 'cc-field-select cc-exclusion-mode',
		attr: { 'aria-label': t('settings.exclusionModeAria') },
	});
	for (const [value, label] of modeOptions()) {
		const option = modeSelect.createEl('option', { text: label });
		option.value = value;
	}
	modeSelect.value = rule.mode;

	const error = row.createDiv({
		cls: 'cc-exclusion-error',
		attr: { role: 'alert' },
	});

	const syncValidation = (
		target: ExclusionTarget = targetSelect.value as ExclusionTarget
	): string | null => {
		const issue = validateExclusionPattern(input.value, target);
		input.toggleClass('is-invalid', issue !== null);
		input.setAttribute('aria-invalid', String(issue !== null));
		input.placeholder = placeholderFor(target);
		error.toggleClass('is-visible', issue !== null);
		error.setText(errorMessageFor(target, issue));
		return issue;
	};
	syncValidation();

	input.addEventListener('input', () => {
		controller.closeColorPopover();
		if (syncValidation() !== null) return;
		const next = rules.map((item) => ({ ...item }));
		const pattern =
			targetSelect.value === 'folder'
				? normalizeFolderPattern(input.value)
				: input.value.trim();
		next[index] = { ...next[index]!, pattern };
		commitRules(controller, next);
	});

	targetSelect.addEventListener('change', () => {
		controller.closeColorPopover();
		const target = targetSelect.value as ExclusionTarget;
		const next = rules.map((item) => ({ ...item }));
		const issue = syncValidation(target);
		const pattern =
			issue === null
				? target === 'folder'
					? normalizeFolderPattern(input.value)
					: input.value.trim()
				: input.value;
		next[index] = { ...next[index]!, target, pattern };
		commitRules(controller, next);
	});

	modeSelect.addEventListener('change', () => {
		controller.closeColorPopover();
		const next = rules.map((item) => ({ ...item }));
		next[index] = {
			...next[index]!,
			mode: modeSelect.value as ExclusionMode,
		};
		commitRules(controller, next);
	});

	const remove = row.createEl('button', {
		cls: 'cc-icon-btn cc-exclusion-remove',
		attr: {
			type: 'button',
			'aria-label': t('settings.exclusionRemoveAria'),
			title: t('settings.exclusionRemoveTitle'),
		},
	});
	remove.setText('×');
	remove.addEventListener('click', () => {
		controller.closeColorPopover();
		const next = rules.filter((_, ruleIndex) => ruleIndex !== index);
		commitRules(controller, next);
		// Remove only this row in place so other rows keep their DOM state
		// (focused/cursor input, unsaved text) instead of rerendering the page.
		row.remove();
		if (next.length === 0) {
			const list = row.parentElement;
			if (list) {
				list.createDiv({
					cls: 'cc-exclusion-empty',
					text: t('settings.exclusionEmptyList'),
				});
			}
			return;
		}
		const list = row.parentElement;
		const rows = list
			? Array.from(list.querySelectorAll<HTMLElement>('.cc-exclusion-row'))
			: [];
		const nextRow = rows[Math.min(index, rows.length - 1)];
		const focusInputEl = nextRow?.querySelector<HTMLInputElement>('.cc-exclusion-input');
		if (focusInputEl) focusInput(focusInputEl);
	});
	return row;
}

/** Renders the Exclusions panel (used by declarative settings and legacy). */
export function renderExclusionSettings(
	controller: SettingsController,
	container: HTMLElement
): void {
	const section = container.createDiv({ cls: 'cc-exclusions' });
	const head = section.createDiv({ cls: 'cc-exclusion-head' });
	head.createDiv({
		cls: 'cc-exclusion-title',
		text: t('settings.exclusionTitle'),
	});
	const add = head.createEl('button', {
		cls: 'cc-exclusion-add mod-cta',
		attr: {
			type: 'button',
			'aria-label': t('settings.exclusionAddRuleAria'),
		},
	});
	add.setText(t('settings.exclusionAddRule'));
	const desc = section.createDiv({
		cls: 'cc-exclusion-desc',
		text: t('settings.exclusionDesc'),
	});
	void desc;
	// Inline suppression for one keyword occurrence (`!Task:`): a single global
	// switch that belongs to the Exclusions section, above the path rules.
	const suppressRow = section.createDiv({ cls: 'cc-suppress-row' });
	const suppressToggle = suppressRow.createEl('input', {
		cls: 'cc-suppress-checkbox',
		attr: {
			type: 'checkbox',
			'aria-label': t('settings.suppressWithBang'),
		},
	});
	suppressToggle.checked = controller.plugin.settings.suppressWithBang !== false;
	const suppressLabel = suppressRow.createDiv({ cls: 'cc-suppress-text' });
	suppressLabel.createDiv({
		cls: 'cc-suppress-title',
		text: t('settings.suppressWithBang'),
	});
	suppressLabel.createDiv({
		cls: 'cc-suppress-desc',
		text: t('settings.suppressWithBangDesc'),
	});
	suppressToggle.addEventListener('change', () => {
		controller.closeColorPopover();
		controller.plugin.settings.suppressWithBang = suppressToggle.checked;
		controller.scheduleRefresh();
	});
	const rules = controller.plugin.settings.exclusions.rules;
	const list = section.createDiv({ cls: 'cc-exclusion-list' });
	const renderEmpty = () => {
		if (list.querySelector('.cc-exclusion-row')) return;
		list.empty();
		list.createDiv({
			cls: 'cc-exclusion-empty',
			text: t('settings.exclusionEmptyList'),
		});
	};
	if (rules.length === 0) renderEmpty();
	rules.forEach((rule, index) => {
		list.appendChild(buildRuleRow(controller, rule, index, rules));
	});
	add.addEventListener('click', () => {
		controller.closeColorPopover();
		const currentRules = controller.plugin.settings.exclusions.rules;
		const newRule: ExclusionRule = { target: 'file', pattern: '', mode: 'both' };
		currentRules.push(newRule);
		controller.plugin.settings.exclusions.rules = cloneExclusionRules(currentRules);
		const empty = list.querySelector('.cc-exclusion-empty');
		if (empty) empty.remove();
		const rowEl = buildRuleRow(
			controller,
			newRule,
			currentRules.length - 1,
			currentRules
		);
		list.appendChild(rowEl);
		const newInput = rowEl.querySelector<HTMLInputElement>('.cc-exclusion-input');
		if (newInput) focusInput(newInput);
	});
}
