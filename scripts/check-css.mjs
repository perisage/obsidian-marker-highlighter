import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Obsidian CSS Lint guard (fast static layer).
 *
 * The Obsidian review bot runs a CSS compatibility lint in addition to the
 * ESLint rules. Its warnings are release blockers (for example:
 * `Unexpected browser feature "css-clip-path" is only partially supported by
 * Obsidian 1.6.5`). This script enforces project-specific token rules
 * (!important, external resources, partial selectors/at-rules/functions) that
 * the official config does not cover; `scripts/obsidian-css-lint.mjs` runs the
 * official Obsidian Stylelint compatibility check against the same file.
 * Both are executed by `pnpm run lint` and `pnpm run release:check`.
 */

// Blank out comments and strings while preserving newlines so line numbers match.
function maskCommentsAndStrings(css) {
	const blank = (text) => text.replace(/[^\n]/g, ' ');
	return css.replace(
		/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
		(match) => blank(match)
	);
}

function lineNumberAt(source, index) {
	let line = 1;
	for (let i = 0; i < index; i++) {
		if (source.charCodeAt(i) === 10) line++;
	}
	return line;
}

const UNSUPPORTED_PROPERTIES = new Map([
	[
		'clip-path',
		'clip-path is flagged by Obsidian CSS lint as only partially supported. Visually hide content with the 1px absolute/overflow technique instead of clip-path.',
	],
	[
		'mask',
		'mask is partially supported in Obsidian CSS lint; avoid masks or verify the feature against the minimum Obsidian version before using it.',
	],
	[
		'mask-image',
		'mask-image is partially supported in Obsidian CSS lint; avoid masks or verify the feature against the minimum Obsidian version before using it.',
	],
	[
		'mask-mode',
		'mask-mode is partially supported in Obsidian CSS lint; avoid masks or verify the feature against the minimum Obsidian version before using it.',
	],
	[
		'mask-repeat',
		'mask-repeat is partially supported in Obsidian CSS lint; avoid masks or verify the feature against the minimum Obsidian version before using it.',
	],
	[
		'mask-position',
		'mask-position is partially supported in Obsidian CSS lint; avoid masks or verify the feature against the minimum Obsidian version before using it.',
	],
	[
		'mask-clip',
		'mask-clip is partially supported in Obsidian CSS lint; avoid masks or verify the feature against the minimum Obsidian version before using it.',
	],
	[
		'mask-origin',
		'mask-origin is partially supported in Obsidian CSS lint; avoid masks or verify the feature against the minimum Obsidian version before using it.',
	],
	[
		'mask-size',
		'mask-size is partially supported in Obsidian CSS lint; avoid masks or verify the feature against the minimum Obsidian version before using it.',
	],
	[
		'mask-composite',
		'mask-composite is partially supported in Obsidian CSS lint; avoid masks or verify the feature against the minimum Obsidian version before using it.',
	],
	[
		'backdrop-filter',
		'backdrop-filter needs vendor prefixes on older Obsidian mobile builds; avoid it or provide a verified fallback before shipping.',
	],
	[
		'-webkit-backdrop-filter',
		'backdrop-filter is compatibility-sensitive across Obsidian desktop and mobile builds; avoid it or verify it before shipping.',
	],
	[
		'container',
		'Container queries are newer than older Obsidian builds supported by minAppVersion; do not rely on them without verifying Obsidian CSS lint.',
	],
	[
		'container-type',
		'Container queries are newer than older Obsidian builds supported by minAppVersion; do not rely on them without verifying Obsidian CSS lint.',
	],
	[
		'container-name',
		'Container queries are newer than older Obsidian builds supported by minAppVersion; do not rely on them without verifying Obsidian CSS lint.',
	],
	[
		'field-sizing',
		'field-sizing is not supported across the Obsidian baseline; use explicit sizes instead.',
	],
	[
		'anchor-name',
		'CSS anchor positioning is not supported across the Obsidian baseline.',
	],
	[
		'position-anchor',
		'CSS anchor positioning is not supported across the Obsidian baseline.',
	],
	[
		'position-try',
		'CSS anchor positioning is not supported across the Obsidian baseline.',
	],
	[
		'position-try-fallbacks',
		'CSS anchor positioning is not supported across the Obsidian baseline.',
	],
	[
		'position-visibility',
		'CSS anchor positioning is not supported across the Obsidian baseline.',
	],
	[
		'interpolate-size',
		'interpolate-size is not supported across the Obsidian baseline.',
	],
	[
		'column-gap',
		'column-gap/row-gap and CSS multicolumn features are partially supported in Obsidian CSS lint (multicolumn on Obsidian 1.6.5). Use the shorthand gap instead.',
	],
	[
		'columns',
		'CSS multicolumn is only partially supported in Obsidian CSS lint; use flex/grid layout instead.',
	],
	[
		'column-count',
		'CSS multicolumn is only partially supported in Obsidian CSS lint; use flex/grid layout instead.',
	],
	[
		'column-width',
		'CSS multicolumn is only partially supported in Obsidian CSS lint; use flex/grid layout instead.',
	],
	[
		'column-rule',
		'CSS multicolumn is only partially supported in Obsidian CSS lint; use flex/grid layout instead.',
	],
	[
		'column-rule-color',
		'CSS multicolumn is only partially supported in Obsidian CSS lint; use flex/grid layout instead.',
	],
	[
		'column-rule-style',
		'CSS multicolumn is only partially supported in Obsidian CSS lint; use flex/grid layout instead.',
	],
	[
		'column-rule-width',
		'CSS multicolumn is only partially supported in Obsidian CSS lint; use flex/grid layout instead.',
	],
	[
		'column-span',
		'CSS multicolumn is only partially supported in Obsidian CSS lint; use flex/grid layout instead.',
	],
	[
		'column-fill',
		'CSS multicolumn is only partially supported in Obsidian CSS lint; use flex/grid layout instead.',
	],
	[
		'scrollbar-gutter',
		'scrollbar-gutter is not supported across every Obsidian mobile/desktop build; avoid relying on it.',
	],
	[
		'scroll-timeline',
		'Scroll-driven animations are not supported across the Obsidian baseline.',
	],
	[
		'scroll-timeline-name',
		'Scroll-driven animations are not supported across the Obsidian baseline.',
	],
	[
		'scroll-timeline-axis',
		'Scroll-driven animations are not supported across the Obsidian baseline.',
	],
	[
		'view-timeline',
		'Scroll-driven animations are not supported across the Obsidian baseline.',
	],
	[
		'view-timeline-name',
		'Scroll-driven animations are not supported across the Obsidian baseline.',
	],
	[
		'view-timeline-axis',
		'Scroll-driven animations are not supported across the Obsidian baseline.',
	],
	[
		'timeline-scope',
		'Scroll-driven animations are not supported across the Obsidian baseline.',
	],
	[
		'offset-path',
		'Motion path properties are not supported across the Obsidian baseline.',
	],
	[
		'offset-distance',
		'Motion path properties are not supported across the Obsidian baseline.',
	],
	[
		'offset-rotate',
		'Motion path properties are not supported across the Obsidian baseline.',
	],
	[
		'view-transition-name',
		'View transitions are not supported across the Obsidian baseline.',
	],
	[
		'view-transition-class',
		'View transitions are not supported across the Obsidian baseline.',
	],
]);

// Vendor-prefixed mask properties have the same compatibility caveat as mask.
const MASK_PREFIX_RE = /^-webkit-mask(?:-[a-z-]+)?$/;

const TOKEN_RULES = [
	{
		id: 'no-important',
		pattern: /!\s*important\b/gi,
		message:
			'!important is rejected by the Obsidian review bot. Raise selector specificity (for example scope with body or a more specific ancestor) or use CSS variables instead.',
	},
	{
		id: 'no-external-resource',
		pattern: /@import\b|url\(\s*['"]?https?:/gi,
		message:
			'External stylesheets/resources are not allowed. Keep styles local to styles.css.',
	},
	{
		id: 'no-partial-pseudo-class',
		pattern: /:has\s*\(|:(?:modal|popover-open)\b/gi,
		message:
			'This selector is compatibility-sensitive and commonly flagged by Obsidian CSS lint. Track state with a class instead of :has()/:modal.',
	},
	{
		id: 'no-partial-at-rule',
		pattern: /@(?:property|container|scope|starting-style|view-transition|position-try|layer)\b/gi,
		message:
			'This at-rule is not supported across the Obsidian baseline or is flagged by Obsidian CSS lint. Use plain selectors and CSS variables.',
	},
	{
		id: 'no-partial-function',
		pattern:
			/\b(?:oklch|oklab|lch|lab|color|light-dark|color-contrast|anchor|anchor-size|calc-size|sibling-index|sibling-count)\s*\(/gi,
		message:
			'This CSS function is not supported across the Obsidian baseline (or is only partially supported); use rgb()/hsl()/rgba()/hsla() or Obsidian variables.',
	},
	{
		id: 'no-relative-color',
		pattern: /\b(?:rgb|rgba|hsl|hsla)\s*\(\s*from\b/gi,
		message:
			'Relative color syntax is not supported across the Obsidian baseline; pass explicit color channels.',
	},
	{
		id: 'no-modern-viewport-unit',
		pattern: /(?:\d|\.\d+)(?:dvh|dvw|svh|svw|lvh|lvw|vi|vb|cqw|cqh|cqi|cqb|cqmin|cqmax)\b/gi,
		message:
			'Modern viewport/container units are compatibility-sensitive in Obsidian; use vh/vw/% instead.',
	},
	{
		id: 'no-unsupported-value',
		pattern: /\btext-wrap\s*:\s*(?:balance|pretty)\b|\bappearance\s*:\s*base-select\b|\bsubgrid\b/gi,
		message:
			'This property value is newer than the Obsidian baseline; avoid text-wrap: balance/pretty, appearance: base-select and subgrid.',
	},
];

export function lintCss(css) {
	const source = maskCommentsAndStrings(css);
	const violations = [];

	const add = (index, rule, message) => {
		violations.push({ line: lineNumberAt(source, index), rule, message });
	};

	for (const rule of TOKEN_RULES) {
		for (const match of source.matchAll(rule.pattern)) {
			add(match.index ?? 0, rule.id, rule.message);
		}
	}

	const declarationRe = /(?:^|[;{])\s*([a-zA-Z-]+)\s*:/g;
	for (const match of source.matchAll(declarationRe)) {
		const property = (match[1] ?? '').toLowerCase();
		if (!property) continue;
		const offset = match.index ?? 0;
		const propertyOffset = offset + match[0].lastIndexOf(match[1] ?? '');
		const unsupportedMessage = UNSUPPORTED_PROPERTIES.get(property);
		if (unsupportedMessage) {
			add(propertyOffset, 'no-partial-property', unsupportedMessage);
		} else if (MASK_PREFIX_RE.test(property)) {
			add(
				propertyOffset,
				'no-partial-property',
				'Mask properties are partially supported in Obsidian CSS lint; avoid masks or verify the feature against the minimum Obsidian version before using it.'
			);
		}
	}

	const seen = new Set();
	const deduped = violations
		.filter((violation) => {
			const key = `${violation.line}:${violation.rule}:${violation.message}`;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		})
		.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));

	return deduped;
}

export function formatViolations(violations, fileLabel = 'styles.css') {
	return violations.map(
		(violation) =>
			`${fileLabel}:${violation.line} [css-lint/${violation.rule}] ${violation.message}`
	);
}

function main() {
	const args = process.argv.slice(2);
	const useStdin = args.includes('--stdin');
	const explicitPath = args.find((arg) => !arg.startsWith('--'));
	const fileLabel = useStdin ? '<stdin>' : explicitPath ?? 'styles.css';
	const css = useStdin
		? readFileSync(0, 'utf8')
		: readFileSync(resolve(process.cwd(), fileLabel), 'utf8');
	const violations = lintCss(css);
	if (violations.length > 0) {
		for (const line of formatViolations(violations, fileLabel)) {
			console.error(line);
		}
		console.error(
			`Obsidian CSS lint failed (${violations.length} issue${violations.length === 1 ? '' : 's'}). ` +
				'Resolve every item before committing or releasing; the Obsidian review bot treats CSS lint warnings as release blockers.'
		);
		process.exit(1);
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main();
}
