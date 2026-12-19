import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const scriptPath = fileURLToPath(new URL('../scripts/check-css.mjs', import.meta.url));

function runCssCheck(css: string) {
	return spawnSync(process.execPath, [scriptPath, '--stdin'], {
		input: css,
		encoding: 'utf8',
	});
}

describe('Obsidian CSS lint guard', () => {
	it('accepts compatible CSS with the visually-hidden pattern and color-mix', () => {
		const result = runCssCheck(`
			.marker-tree-sr-status {
				position: absolute;
				width: 1px;
				height: 1px;
				margin: -1px;
				padding: 0;
				overflow: hidden;
				white-space: nowrap;
				border: 0;
			}
			.cc-tag {
				background-color: color-mix(in srgb, var(--cc-bg) 22%, transparent);
			}
		`);
		expect(result.status).toBe(0);
	});

	it('rejects !important and reports its line', () => {
		const result = runCssCheck('.a {\n  color: var(--text-normal) !important;\n}\n');
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('<stdin>:2');
		expect(result.stderr).toContain('css-lint/no-important');
	});

	it('rejects clip-path and other features reported by Obsidian CSS lint', () => {
		const result = runCssCheck(`
			.a { clip-path: inset(50%); }
			.b:has(> .c) { color: red; }
			.d { container-type: inline-size; }
			.e { backdrop-filter: blur(4px); }
			.f { width: 100dvh; }
		`);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('css-lint/no-partial-property');
		expect(result.stderr).toContain('css-lint/no-partial-pseudo-class');
		expect(result.stderr).toContain('css-lint/no-modern-viewport-unit');
	});

	it('ignores forbidden tokens inside comments and strings', () => {
		const result = runCssCheck(`
			/* clip-path: inset(50%); !important */
			.a::after {
				content: "clip-path: inset(50%) !important";
			}
		`);
		expect(result.status).toBe(0);
	});
});

describe('Obsidian CSS lint multicolumn guard', () => {
	it('rejects column-gap and multicolumn properties', () => {
		for (const decl of [
			'a { column-gap: 6px; }',
			'a { columns: 2; }',
			'a { column-count: 2; }',
			'a { column-width: 100px; }',
			'a { column-rule: 1px solid red; }',
			'a { column-span: all; }',
			'a { column-fill: balance; }',
		]) {
			const result = runCssCheck(decl);
			expect(result.status).toBe(1);
			expect(result.stderr).toContain('css-lint/no-partial-property');
		}
	});

	it('accepts the gap shorthand used for grid and flex spacing', () => {
		const result = runCssCheck('a { display: grid; gap: 2px 6px; }');
		expect(result.status).toBe(0);
	});
});
