import { MarkdownView, Notice, type Editor } from 'obsidian';
import { collectMarkersFromText } from '../core/collect';
import {
	findAdjacentMarker,
	flattenMarkerScan,
	planMarkerInsertion,
	planMarkerWrap,
	compareMarkerPositions,
	type PlannedMarkerEdits,
} from '../core/marker-commands';
import { t } from '../i18n';
import type MarkerHighlighterPlugin from '../main';
import {
	MarkerActionModal,
	type MarkerKeywordChoice,
} from './marker-action-modal';

type MarkerActionMode = 'insert' | 'wrap';

interface CapturedSelection {
	anchor: { line: number; ch: number };
	head: { line: number; ch: number };
}

interface CapturedEditorState {
	docText: string;
	selections: CapturedSelection[];
}

// Last jumped marker span per MarkdownView, so repeated "next/previous"
// continues from the marker just visited even after wrapping around.
const lastReadingTarget = new WeakMap<MarkdownView, HTMLElement>();

function captureEditorState(editor: Editor): CapturedEditorState {
	const selections = editor.listSelections().map((selection) => ({
		anchor: { line: selection.anchor.line, ch: selection.anchor.ch },
		head: { line: selection.head.line, ch: selection.head.ch },
	}));
	return { docText: editor.getValue(), selections };
}

function hasNonEmptySelection(state: CapturedEditorState): boolean {
	return state.selections.some(
		(selection) =>
			selection.anchor.line !== selection.head.line ||
			selection.anchor.ch !== selection.head.ch
	);
}

function keywordChoices(plugin: MarkerHighlighterPlugin): MarkerKeywordChoice[] {
	const compiled = plugin.runtime.compiled;
	const choices: MarkerKeywordChoice[] = [];
	const seen = new Set<string>();
	for (const entry of compiled.entries) {
		const key = entry.core.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		choices.push({
			keyword: entry.core,
			marker: entry.item.name,
			item: entry.item,
		});
	}
	return choices;
}

function prefillKeywordFromSelection(editor: Editor): string {
	const selected = editor.getSelection().trim();
	if (!selected || /[\r\n]/.test(selected)) return '';
	return selected;
}

function applyMarkerPlan(editor: Editor, plan: PlannedMarkerEdits): void {
	const edits = [...plan.edits].sort(
		(a, b) =>
			compareMarkerPositions(b.from, a.from) ||
			compareMarkerPositions(b.to, a.to)
	);
	for (const edit of edits) {
		editor.replaceRange(edit.text, edit.from, edit.to);
	}
	editor.setSelections(plan.selections);
	editor.focus();
}

function openMarkerActionModal(
	plugin: MarkerHighlighterPlugin,
	editor: Editor,
	mode: MarkerActionMode
): void {
	const snapshot = captureEditorState(editor);
	if (mode === 'wrap' && !hasNonEmptySelection(snapshot)) {
		new Notice(t('command.wrapNoSelection'));
		return;
	}
	const initialKeyword =
		mode === 'insert' ? prefillKeywordFromSelection(editor) : '';
	const modal = new MarkerActionModal(plugin.app, {
		title: t(
			mode === 'insert'
				? 'command.insertModalTitle'
				: 'command.wrapModalTitle'
		),
		description: t(
			mode === 'insert'
				? 'command.insertModalDesc'
				: 'command.wrapModalDesc'
		),
		confirmLabel: t(
			mode === 'insert' ? 'command.confirmInsert' : 'command.confirmWrap'
		),
		initialKeyword,
		choices: keywordChoices(plugin),
		onConfirm: (keyword) => {
			if (editor.getValue() !== snapshot.docText) {
				new Notice(t('command.documentChanged'));
				return;
			}
			const plan =
				mode === 'insert'
					? planMarkerInsertion(snapshot.docText, snapshot.selections, keyword)
					: planMarkerWrap(snapshot.docText, snapshot.selections, keyword);
			if (!plan) {
				if (mode === 'wrap') new Notice(t('command.wrapNoSelection'));
				return;
			}
			applyMarkerPlan(editor, plan);
		},
	});
	modal.open();
}

function editableEditor(plugin: MarkerHighlighterPlugin): Editor | null {
	const view = plugin.getCurrentMarkdownView();
	if (!view || view.getMode() === 'preview') return null;
	return view.editor ?? null;
}

function jumpInReadingView(
	view: MarkdownView,
	direction: 1 | -1
): void {
	const root = view.previewMode?.containerEl ?? view.containerEl;
	const markers = Array.from(
		root.querySelectorAll<HTMLElement>('.cc-reading-marker')
	).filter(
		(el) => !el.closest('.markdown-embed') && el.getClientRects().length > 0
	);
	if (markers.length === 0) {
		new Notice(t('tree.noMarkersInNote'));
		return;
	}
	const previous = lastReadingTarget.get(view);
	let index = previous ? markers.indexOf(previous) : -1;
	if (index !== -1) {
		index = (index + direction + markers.length) % markers.length;
	} else {
		const scroller = readingScroller(root);
		const reference = scroller.getBoundingClientRect().top + 24;
		if (direction > 0) {
			index = markers.findIndex(
				(el) => el.getBoundingClientRect().bottom > reference
			);
			if (index === -1) index = 0;
		} else {
			index = -1;
			for (let i = markers.length - 1; i >= 0; i--) {
				const el = markers[i];
				if (el && el.getBoundingClientRect().top < reference) {
					index = i;
					break;
				}
			}
			if (index === -1) index = markers.length - 1;
		}
	}
	const target = markers[index];
	if (!target) return;
	lastReadingTarget.set(view, target);
	target.scrollIntoView({ block: 'center', inline: 'nearest' });
}

function readingScroller(root: HTMLElement): HTMLElement {
	if (root.classList.contains('markdown-preview-view')) return root;
	const preview = root.querySelector<HTMLElement>('.markdown-preview-view');
	if (preview) return preview;
	let el: HTMLElement | null = root.parentElement;
	const win = root.ownerDocument.defaultView;
	while (el) {
		const style = win?.getComputedStyle(el);
		if (style && /(auto|scroll)/.test(style.overflowY)) return el;
		el = el.parentElement;
	}
	return root;
}

function jumpToAdjacentMarker(
	plugin: MarkerHighlighterPlugin,
	direction: 1 | -1
): void {
	const view = plugin.getCurrentMarkdownView();
	if (!view) {
		new Notice(t('tree.noActiveNote'));
		return;
	}
	if (view.file && plugin.exclusionRuntime?.compiled.test(view.file.path).skipHighlight) {
		new Notice(t('tree.noMarkersInNote'));
		return;
	}
	if (view.getMode() === 'preview') {
		jumpInReadingView(view, direction);
		return;
	}
	const editor = view.editor;
	if (!editor) return;
	const items = flattenMarkerScan(
		collectMarkersFromText(editor.getValue(), plugin.runtime.compiled)
	);
	if (items.length === 0) {
		new Notice(t('tree.noMarkersInNote'));
		return;
	}
	const cursor = editor.getCursor('head');
	const target = findAdjacentMarker(
		items,
		{ line: cursor.line, ch: cursor.ch },
		direction
	);
	if (!target) return;
	plugin.revealInEditor(view, target.line, target.ch);
}

/** Register navigation, insert/wrap commands and the editor context menu. */
export function registerMarkerCommands(
	plugin: MarkerHighlighterPlugin
): void {
	plugin.addCommand({
		id: 'jump-to-next-marker',
		name: t('command.nextMarker'),
		callback: () => jumpToAdjacentMarker(plugin, 1),
	});
	plugin.addCommand({
		id: 'jump-to-previous-marker',
		name: t('command.previousMarker'),
		callback: () => jumpToAdjacentMarker(plugin, -1),
	});
	plugin.addCommand({
		id: 'insert-marker',
		name: t('command.insertMarker'),
		checkCallback: (checking) => {
			const editor = editableEditor(plugin);
			if (!editor) return false;
			if (!checking) openMarkerActionModal(plugin, editor, 'insert');
			return true;
		},
	});
	plugin.addCommand({
		id: 'wrap-selection-as-marker',
		name: t('command.wrapAsMarker'),
		checkCallback: (checking) => {
			const editor = editableEditor(plugin);
			if (!editor) return false;
			if (!checking) openMarkerActionModal(plugin, editor, 'wrap');
			return true;
		},
	});

	plugin.registerEvent(
		plugin.app.workspace.on('editor-menu', (menu, editor) => {
			menu.addItem((item) => {
				item
					.setTitle(t('menu.wrapAsMarker'))
					.setIcon('wrap-text')
					.setDisabled(!editor.somethingSelected())
					.onClick(() => openMarkerActionModal(plugin, editor, 'wrap'));
			});
			menu.addItem((item) => {
				item
					.setTitle(t('menu.insertMarker'))
					.setIcon('plus')
					.onClick(() => openMarkerActionModal(plugin, editor, 'insert'));
			});
		})
	);
}
