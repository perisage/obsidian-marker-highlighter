import { resolveMatch } from '../core/keyword';
import {
	classifyReadingRegion,
	markerAllowsRegion,
	matcherUsesRegion,
} from '../core/regions';
import {
	buildInlineStyle,
	normalizeIndicator,
	normalizeScope,
	tagClasses,
} from '../core/style';
import type {
	CompiledMatcher,
	MarkerIndicator,
	MarkerItem,
	MarkerScope,
} from '../core/types';

// Elements that are never note content. Rendered code blocks/inline code are
// handled by the shared region classifier (markers can opt in); rendered
// frontmatter/Properties are always skipped.
const SKIP_SELECTOR =
	'script, style, textarea, input, button, a, .math, .MathJax, .cc-tag';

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

interface BlockVisual {
	item: MarkerItem;
	scope: MarkerScope;
	indicator: MarkerIndicator;
}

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
	visuals: Map<HTMLElement, BlockVisual>
): void {
	const text = node.nodeValue;
	if (!text || !compiled.test || !compiled.test.test(text)) return;
	const regexp = compiled.regexp;
	if (!regexp || !node.parentNode) return;
	const parentEl = node.parentElement;
	const region = classifyReadingRegion(parentEl);

	// Use a fresh global regex per text node so lastIndex never leaks.
	const flags = regexp.flags.includes('g') ? regexp.flags : `${regexp.flags}g`;
	const re = new RegExp(regexp.source, flags);
	const frag = createFragment();
	let last = 0;
	let block: HTMLElement | null = null;
	let m: RegExpExecArray | null;

	while ((m = re.exec(text)) !== null) {
		if (m[0] === '') {
			re.lastIndex++;
			continue;
		}
		const resolved = resolveMatch(compiled, m);
		if (!resolved) continue;
		const item = resolved.entry.item;
		if (!markerAllowsRegion(item, region)) continue;

		if (item.matchMode === 'line-start') {
			if (!block) block = findBlockElement(node, root);
			if (textBeforePoint(block, node, m.index).trim() !== '') continue;
		}

		const scope = normalizeScope(item.scope);
		const indicator = normalizeIndicator(item.indicator);
		if (scope !== 'keyword' || indicator !== 'none') {
			if (!block) block = findBlockElement(node, root);
			const existing = visuals.get(block);
			if (!existing || (existing.scope === 'keyword' && scope !== 'keyword')) {
				visuals.set(block, { item, scope, indicator });
			}
		}

		if (resolved.index > last) {
			frag.appendChild(node.ownerDocument.createTextNode(text.slice(last, resolved.index)));
		}
		const span = createSpan();
		span.className = tagClasses(item);
		span.setAttribute('style', buildInlineStyle(item));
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

function applyBlockVisual(block: HTMLElement, visual: BlockVisual): void {
	const classes: string[] = [];
	if (visual.scope === 'line') classes.push('cc-reading-line');
	else if (visual.scope === 'paragraph') classes.push('cc-reading-paragraph');
	if (visual.indicator === 'marker') classes.push('cc-reading-indicator-marker');
	else if (visual.indicator === 'line') classes.push('cc-reading-indicator-line');
	if (classes.length === 0) return;

	for (const cls of classes) block.classList.add(cls);
	const style = buildInlineStyle(visual.item);
	const existing = block.getAttribute('style');
	block.setAttribute('style', existing ? `${existing};${style}` : style);
}

export function decorateReadingView(
	root: HTMLElement,
	compiled: CompiledMatcher
): void {
	if (!compiled || !compiled.regexp || !compiled.test) return;
	const doc = root.ownerDocument;
	const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
		acceptNode(node: Node): number {
			const text = (node as Text).nodeValue;
			if (!text || !compiled.test || !compiled.test.test(text)) {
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
	const visuals = new Map<HTMLElement, BlockVisual>();
	nodes.forEach((node) => wrapTextNode(node, compiled, root, visuals));
	for (const [block, visual] of visuals) applyBlockVisual(block, visual);
}
