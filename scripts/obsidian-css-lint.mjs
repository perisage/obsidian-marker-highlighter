import stylelint from 'stylelint';

/**
 * Runs Obsidian's official Stylelint configuration (stylelint-config-obsidianmd)
 * against styles.css. The official config wraps
 * stylelint-no-unsupported-browser-features (doiuse), so "Unexpected browser
 * feature ... is only partially supported" warnings from the community review
 * bot are caught locally instead of after release.
 *
 * The bot evaluates against an older Obsidian/Electron than the official
 * config default (Electron 43); Browserslist only ships Electron >= 28 data,
 * so this script targets Electron 28 (Obsidian 1.5.8), the strictest available
 * baseline below this plugin's minimum Obsidian 1.6.5.
 */
const OBSIDIAN_CSS_TARGET = 'electron >= 28';
const OBSIDIAN_CSS_IGNORE = ['css-nesting', 'css-cascade-layers'];

export async function lintObsidianCss(files = ['styles.css']) {
	const result = await stylelint.lint({
		files,
		config: {
			extends: ['stylelint-config-obsidianmd'],
			rules: {
				// Match the Electron baseline used by the Obsidian review bot. The
				// official config defaults to Electron 43 (Obsidian 1.13.4).
				'plugin/no-unsupported-browser-features': [
					true,
					{
						severity: 'warning',
						browsers: [OBSIDIAN_CSS_TARGET],
						ignore: OBSIDIAN_CSS_IGNORE,
					},
				],
				// Style-only rules from stylelint-config-standard are disabled because
				// this project only treats compatibility rules as release blockers;
				// every Obsidian compatibility rule stays enabled.
				'declaration-block-single-line-max-declarations': null,
				'custom-property-pattern': null,
				'alpha-value-notation': null,
				'color-function-alias-notation': null,
				'color-function-notation': null,
				'color-hex-length': null,
				'declaration-block-no-redundant-longhand-properties': null,
				'media-feature-range-notation': null,
				'no-descending-specificity': null,
				'property-no-vendor-prefix': null,
				'rule-empty-line-before': null,
				'selector-class-pattern': null,
				'value-keyword-case': null,
			},
		},
	});
	const warnings = result.results.flatMap((file) =>
		file.warnings.map((warning) => ({
			source: file.source,
			line: warning.line,
			column: warning.column,
			rule: warning.rule,
			text: warning.text,
			severity: warning.severity,
		}))
	);
	return warnings;
}

const isMain =
	process.argv[1] &&
	new URL(import.meta.url).pathname ===
		new URL(`file://${process.argv[1]}`).pathname;

if (isMain) {
	const files = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
	lintObsidianCss(files.length ? files : ['styles.css'])
		.then((warnings) => {
			if (warnings.length > 0) {
				for (const warning of warnings) {
					console.error(
						`${warning.source}:${warning.line}:${warning.column} [css-lint/${warning.rule}] ${warning.text}`
					);
				}
				console.error(
					`Obsidian official Stylelint found ${warnings.length} issue${warnings.length === 1 ? '' : 's'} in styles.css. Resolve every item before committing or releasing.`
				);
				process.exit(1);
			}
		})
		.catch((error) => {
			console.error('Obsidian official Stylelint failed to run', error);
			process.exit(1);
		});
}
