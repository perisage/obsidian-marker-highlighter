import {
	matcherHasPattern,
	matcherMatchesText,
	scanMatcherMatches,
} from '../core/keyword';
import {
	classifyReadingRegion,
	markerAllowsRegion,
	matcherUsesRegion,
} from '../core/regions';
import type { CompiledExclusions } from '../core/exclusions';
import type { CompiledMatcher, MarkerVisual } from '../core/types';

// Elements that are never note content. Rendered code blocks/inline code,
// math and frontmatter/Properties are handled by the shared region classifier
// (markers can opt into code; math and Properties are always skipped). Link
// text is note content and is decorated like the editor does.
const SKIP_SELECTOR = 'script, style, textarea, input, button, .cc-tag';

const BLOCK_TAGS = new Set([
	'P',
	'LI',
	'H1',
	'H2',
	'H3',
	'H4',
	'H5',
	'H6',
	'BLOCKQUOTE',
	'PRE',
	'TD',
	'TH',
	'DT',
	'DD',
	'FIGCAPTION',
]);

function findBlockElement(node: Text, root: HTMLElement): HTMLElement {
	let el: Element | null = node.parentElement;
	while (el) {
		if (BLOCK_TAGS.has(el.tagName) || el.classList.contains('callout-content')) {
			return el as HTMLElement;
		}
		if (el === root) break;
		el = el.parentElement;
	}
	return root;
}

// Returns the text between the start of the current rendered line and the
// given point, resetting at hard line breaks (`<br>`) and newlines. Used to
// keep "line start only" matching honest in Reading view, where a text node
// can start in the middle of a rendered block (e.g. after inline markup).
function textBeforePoint(block: HTMLElement, node: Text, offset: number): string {
	const doc = node.ownerDocument;
	const range = doc.createRange();
	range.setStart(block, 0);
	const length = node.nodeValue?.length ?? 0;
	range.setEnd(node, Math.max(0, Math.min(offset, length)));
	const fragment = range.cloneContents();
	let text = '';
	const visit = (current: Node): void => {
		if (current.nodeType === 3) {
			const value = current.nodeValue ?? '';
			const newline = value.lastIndexOf('\n');
			text = newline === -1 ? text + value : value.slice(newline + 1);
			return;
		}
		if (current.nodeName === 'BR') {
			text = '';
			return;
		}
		const children = current.childNodes;
		for (let i = 0; i < children.length; i++) {
			const child = children[i];
			if (child) visit(child);
		}
	};
	visit(fragment);
	return text;
}

function wrapTextNode(
	node: Text,
	compiled: CompiledMatcher,
	root: HTMLElement,
	visuals: Map<HTMLElement, MarkerVisual>
): void {
	const text = node.nodeValue;
	if (!text || !node.parentNode) return;
	const parentEl = node.parentElement;
	const region = classifyReadingRegion(parentEl);

	const frag = createFragment();
	let last = 0;
	let block: HTMLElement | null = null;

	for (const resolved of scanMatcherMatches(compiled, text)) {
		const item = resolved.entry.item;
		const visual = resolved.entry.visual;
		if (!markerAllowsRegion(item, region)) continue;

		if (item.matchMode === 'line-start') {
			if (!block) block = findBlockElement(node, root);
			if (textBeforePoint(block, node, resolved.rawIndex).trim() !== '') {
				continue;
			}
		}

		if (visual.scope !== 'keyword' || visual.indicator !== 'none') {
			if (!block) block = findBlockElement(node, root);
			const existing = visuals.get(block);
			if (
				!existing ||
				(existing.scope === 'keyword' && visual.scope !== 'keyword')
			) {
				visuals.set(block, visual);
			}
		}

		if (resolved.index > last) {
			frag.appendChild(
				node.ownerDocument.createTextNode(text.slice(last, resolved.index))
			);
		}
		const span = createSpan();
		span.className = `${visual.className} cc-reading-marker`;
		span.setAttribute('style', visual.inlineStyle);
		span.textContent = resolved.matched;
		frag.appendChild(span);
		last = resolved.end;
	}

	if (last === 0) return;
	if (last < text.length) {
		frag.appendChild(node.ownerDocument.createTextNode(text.slice(last)));
	}
	node.parentNode.replaceChild(frag, node);
}

function applyBlockVisual(block: HTMLElement, visual: MarkerVisual): void {
	const classes: string[] = [];
	if (visual.scope === 'line') classes.push('cc-reading-line');
	else if (visual.scope === 'paragraph') classes.push('cc-reading-paragraph');
	if (visual.indicator === 'marker') classes.push('cc-reading-indicator-marker');
	else if (visual.indicator === 'line') classes.push('cc-reading-indicator-line');
	if (classes.length === 0) return;

	for (const cls of classes) block.classList.add(cls);
	const style = visual.inlineStyle;
	const existing = block.getAttribute('style');
	block.setAttribute('style', existing ? `${existing};${style}` : style);
}

export function decorateReadingView(
	root: HTMLElement,
	compiled: CompiledMatcher,
	exclusions?: CompiledExclusions,
	sourcePath?: string | null
): void {
	if (!compiled || !matcherHasPattern(compiled)) return;
	if (exclusions && sourcePath && exclusions.test(sourcePath).skipHighlight) return;
	const doc = root.ownerDocument;
	const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
		acceptNode(node: Node): number {
			const text = (node as Text).nodeValue;
			if (!text || !matcherMatchesText(compiled, text)) {
				return NodeFilter.FILTER_REJECT;
			}
			const parent = (node as Text).parentElement;
			if (!parent || parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
			const region = classifyReadingRegion(parent);
			if (!matcherUsesRegion(compiled, region)) return NodeFilter.FILTER_REJECT;
			return NodeFilter.FILTER_ACCEPT;
		},
	});
	const nodes: Text[] = [];
	while (walker.nextNode()) nodes.push(walker.currentNode as Text);
	const visuals = new Map<HTMLElement, MarkerVisual>();
	nodes.forEach((node) => wrapTextNode(node, compiled, root, visuals));
	for (const [block, visual] of visuals) applyBlockVisual(block, visual);
}
