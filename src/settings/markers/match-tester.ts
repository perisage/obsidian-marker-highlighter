import type { MarkerItem } from '../../core/types';
import {
	testMatcher,
	type MatchTesterConflict,
	type MatchTesterHit,
	type MatchTesterShadow,
} from '../../core/match-tester';
import { buildInlineStyle } from '../../core/style';
import { t } from '../../i18n';
import type { SettingsController } from './editor';

function renderConflicts(
	containerEl: HTMLElement,
	conflicts: readonly MatchTesterConflict[]
): void {
	const group = containerEl.createDiv({
		cls: 'cc-tester-conflicts',
		attr: { role: 'status' },
	});
	group.createDiv({
		cls: 'cc-tester-group-title',
		text: t('settings.testerConflictsTitle'),
	});
	for (const conflict of conflicts) {
		group.createDiv({
			cls: 'cc-tester-conflict',
			text: t('settings.testerConflictDuplicate', {
				keyword: conflict.keyword,
				marker: conflict.marker,
				owner: conflict.owner,
			}),
		});
	}
}

function renderHit(containerEl: HTMLElement, hit: MatchTesterHit): void {
	const row = containerEl.createDiv({ cls: 'cc-tester-hit' });
	row.createSpan({
		cls: 'cc-tester-swatch',
		attr: { style: buildInlineStyle(hit.item) },
	});
	const body = row.createDiv({ cls: 'cc-tester-hit-body' });
	const main = body.createDiv({ cls: 'cc-tester-hit-main' });
	main.createSpan({ cls: 'cc-tester-matched', text: hit.matched });
	main.createSpan({ cls: 'cc-tester-marker', text: hit.marker });
	if (hit.item.caseSensitive === true) {
		main.createSpan({
			cls: 'cc-tester-case',
			text: t('settings.testerCaseBadge'),
		});
	}
	body.createDiv({
		cls: 'cc-tester-hit-meta',
		text: `${hit.keyword} · ${t('settings.testerPosition', {
			line: hit.line,
			column: hit.column,
		})} · ${t('settings.testerPriority', { priority: hit.priority })}`,
	});
}

function renderShadow(
	containerEl: HTMLElement,
	shadow: MatchTesterShadow
): void {
	containerEl.createDiv({
		cls: 'cc-tester-shadow',
		text: t('settings.testerShadowed', {
			keyword: shadow.keyword,
			marker: shadow.marker,
			priority: shadow.priority,
			winnerKeyword: shadow.winner.keyword,
			winnerMarker: shadow.winner.marker,
			line: shadow.line,
			column: shadow.column,
		}),
	});
}

function renderTesterOutput(
	controller: SettingsController,
	outputEl: HTMLElement,
	text: string
): void {
	outputEl.empty();
	const items: MarkerItem[] = controller.plugin.settings.items;
	const result = testMatcher(
		items,
		text,
		controller.plugin.settings.suppressWithBang !== false
	);
	if (result.conflicts.length > 0) {
		renderConflicts(outputEl, result.conflicts);
	}
	if (!text.trim()) {
		outputEl.createDiv({
			cls: 'cc-tester-empty',
			text: t('settings.testerEmpty'),
		});
		return;
	}
	outputEl.createDiv({
		cls: 'cc-tester-summary',
		text: t('settings.testerSummary', { count: result.hits.length }),
		attr: { role: 'status', 'aria-live': 'polite' },
	});
	if (result.hits.length === 0) {
		outputEl.createDiv({
			cls: 'cc-tester-empty',
			text: t('settings.testerNoMatches'),
		});
	} else {
		const hitsEl = outputEl.createDiv({ cls: 'cc-tester-hits' });
		for (const hit of result.hits) renderHit(hitsEl, hit);
	}
	if (result.shadowed.length > 0) {
		const shadowsEl = outputEl.createDiv({ cls: 'cc-tester-shadows' });
		shadowsEl.createDiv({
			cls: 'cc-tester-group-title',
			text: t('settings.testerShadowedTitle'),
		});
		for (const shadow of result.shadowed) {
			renderShadow(shadowsEl, shadow);
		}
	}
}

export function renderMatchTester(
	controller: SettingsController,
	containerEl: HTMLElement
): void {
	const section = containerEl.createDiv({ cls: 'cc-match-tester' });
	const head = section.createDiv({ cls: 'cc-tester-head' });
	head.createDiv({
		cls: 'cc-tester-title',
		text: t('settings.testerTitle'),
	});
	head.createDiv({
		cls: 'cc-tester-desc',
		text: t('settings.testerDesc'),
	});
	const input = section.createEl('textarea', {
		cls: 'cc-tester-input',
		attr: {
			rows: '3',
			placeholder: t('settings.testerPlaceholder'),
			'aria-label': t('settings.testerInputAria'),
			spellcheck: 'false',
		},
	});
	input.value = controller.matchTesterText;
	const output = section.createDiv({ cls: 'cc-tester-output' });
	input.addEventListener('input', () => {
		controller.matchTesterText = input.value;
		renderTesterOutput(controller, output, input.value);
	});
	renderTesterOutput(controller, output, controller.matchTesterText);
}

/** Re-run the tester in place after settings changed outside a full rerender. */
export function refreshMatchTester(controller: SettingsController): void {
	const outputEl = controller
		.root()
		.querySelector<HTMLElement>('.cc-tester-output');
	if (!outputEl) return;
	renderTesterOutput(controller, outputEl, controller.matchTesterText);
}
