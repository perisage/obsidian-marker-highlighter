import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const scriptPath = fileURLToPath(
	new URL('../scripts/obsidian-css-lint.mjs', import.meta.url)
);

let dir = '';

beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), 'obsidian-css-lint-'));
});

afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

function runLint(css: string) {
	const file = join(dir, 'case.css');
	writeFileSync(file, css);
	return spawnSync(process.execPath, [scriptPath, file], {
		encoding: 'utf8',
	});
}

describe('official Obsidian Stylelint compatibility check', () => {
	it('flags multicolumn properties including column-gap and columns', () => {
		const result = runLint(`
			.a {
				column-gap: 6px;
			}
			.b {
				columns: 2;
			}
			.c {
				break-inside: avoid;
			}
		`);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('no-unsupported-browser-features');
		expect(result.stderr).toContain('multicolumn');
	});

	it('flags clip-path, text-decoration and :has()', () => {
		const result = runLint(`
			.a {
				clip-path: inset(50%);
			}
			.b {
				text-decoration-color: #ff0000;
			}
			.c:has(> .d) {
				color: #fff;
			}
		`);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('css-clip-path');
		expect(result.stderr).toContain('text-decoration');
		expect(result.stderr).toContain('selector-pseudo-class-disallowed-list');
	});

	it('accepts supported layout properties such as gap, flex and grid', () => {
		const result = runLint(`
			.a {
				display: grid;
				grid-template-columns: minmax(0, 1fr) auto;
				gap: 2px 6px;
			}
			.b {
				display: flex;
				flex-direction: column;
			}
		`);
		expect(result.status).toBe(0);
	});
});
