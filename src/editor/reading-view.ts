import { resolveEntry } from '../core/keyword';
import { buildInlineStyle, tagClasses } from '../core/style';
import type { CompiledMatcher } from '../core/types';

const SKIP_SELECTOR =
	'pre, code, script, style, textarea, input, button, a, .math, .MathJax, .frontmatter, .metadata-container, .cc-tag';

function wrapTextNode(node: Text, compiled: CompiledMatcher): void {
	const text = node.nodeValue;
	if (!text || !compiled.test || !compiled.test.test(text)) return;
	const regexp = compiled.regexp;
	if (!regexp || !node.parentNode) return;

	// Use a fresh global regex per text node so lastIndex never leaks.
	const re = new RegExp(
		regexp.source,
		regexp.flags.includes('g') ? regexp.flags : `${regexp.flags}g`
	);
	const frag = createFragment();
	let last = 0;
	let m: RegExpExecArray | null;

	while ((m = re.exec(text)) !== null) {
		const entry = resolveEntry(compiled, m);
		if (!entry) continue;
		if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
		const span = createSpan();
		span.className = tagClasses(entry.item);
		span.setAttribute('style', buildInlineStyle(entry.item));
		span.textContent = m[0];
		frag.appendChild(span);
		last = re.lastIndex;
	}

	if (last === 0) return;
	if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
	node.parentNode.replaceChild(frag, node);
}

export function decorateReadingView(root: HTMLElement, compiled: CompiledMatcher): void {
	if (!compiled || !compiled.regexp || !compiled.test) return;
	const doc = root.ownerDocument;
	const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
		acceptNode(node: Node): number {
			const text = (node as Text).nodeValue;
			if (!text || !compiled.test || !compiled.test.test(text)) {
				return NodeFilter.FILTER_REJECT;
			}
			const parent = node.parentElement;
			if (!parent || parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
			return NodeFilter.FILTER_ACCEPT;
		},
	});
	const nodes: Text[] = [];
	while (walker.nextNode()) nodes.push(walker.currentNode as Text);
	nodes.forEach((node) => wrapTextNode(node, compiled));
}
