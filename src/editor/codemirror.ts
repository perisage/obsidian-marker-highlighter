import { StateEffect } from '@codemirror/state';
import {
	Decoration,
	MatchDecorator,
	ViewPlugin,
	type DecorationSet,
	type EditorView,
	type ViewUpdate,
} from '@codemirror/view';
import { resolveEntry } from '../core/keyword';
import { buildInlineStyle, tagClasses } from '../core/style';
import type { CompiledMatcher, HighlightRuntime } from '../core/types';

// Used to force existing editor views to rebuild their decorations after a
// settings change (MatchDecorator is bound to a specific query when created).
export const refreshEffect = StateEffect.define<null>();

export function buildEditorExtension(runtime: HighlightRuntime) {
	return ViewPlugin.fromClass(
		class {
			compiled: CompiledMatcher;
			matcher: MatchDecorator | null = null;
			decorations: DecorationSet = Decoration.none;

			constructor(view: EditorView) {
				this.compiled = runtime.compiled;
				this.rebuild(view);
			}

			rebuild(view: EditorView) {
				this.compiled = runtime.compiled;
				const regexp = this.compiled.regexp;
				if (!regexp) {
					this.matcher = null;
					this.decorations = Decoration.none;
					return;
				}
				this.matcher = new MatchDecorator({
					regexp,
					decorate: (add, from, to, match) => {
						const entry = resolveEntry(this.compiled, match);
						if (!entry) return;
						add(
							from,
							to,
							Decoration.mark({
								class: tagClasses(entry.item),
								attributes: { style: buildInlineStyle(entry.item) },
							})
						);
					},
				});
				this.decorations = this.matcher.createDeco(view);
			}

			update(update: ViewUpdate) {
				const forced = update.transactions.some((tr) =>
					tr.effects.some((effect) => effect.is(refreshEffect))
				);
				if (forced || this.compiled !== runtime.compiled) {
					this.rebuild(update.view);
					return;
				}
				if (this.matcher) {
					this.decorations = this.matcher.updateDeco(update, this.decorations);
				}
			}
		},
		{ decorations: (v) => v.decorations }
	);
}
