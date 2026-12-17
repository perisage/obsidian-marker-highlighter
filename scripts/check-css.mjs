import { readFileSync } from 'node:fs';

const css = readFileSync('styles.css', 'utf8');
// Blank out comments while preserving newlines so reported line numbers match.
const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, (comment) =>
	comment.replace(/[^\n]/g, ' ')
);
const offendingLines = [];
withoutComments.split('\n').forEach((line, index) => {
	if (/!\s*important\b/i.test(line)) offendingLines.push(index + 1);
});

if (offendingLines.length > 0) {
	console.error(
		`styles.css uses !important on line ${offendingLines.join(', line ')}. ` +
			'Raise selector specificity or use CSS variables instead; the Obsidian review bot rejects !important.'
	);
	process.exit(1);
}
