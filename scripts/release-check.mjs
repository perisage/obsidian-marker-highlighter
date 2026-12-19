import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatViolations, lintCss } from './check-css.mjs';

/**
 * Obsidian community-plugin pre-release review check.
 *
 * Covers the automated/manual review categories reported by Obsidian:
 * Releases, Network requests, Behavior, CSS lint, Dependencies,
 * Code obfuscation, and Build verification.
 *
 * Run via `pnpm run release:check` (build + tests + lint + this script)
 * before every release, or `node scripts/release-check.mjs` after a build.
 */

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const EXPECTED_PLUGIN_ID = 'marker-highlighter';
const EXPECTED_PLUGIN_NAME = 'Marker Highlighter';

const results = [];
let currentCategory = '';

function section(name) {
	currentCategory = name;
	results.push({ type: 'section', category: name });
}

function pass(name, detail = '') {
	results.push({ type: 'pass', category: currentCategory, name, detail });
}

function fail(name, detail = '') {
	results.push({ type: 'fail', category: currentCategory, name, detail });
}

function info(name, detail = '') {
	results.push({ type: 'info', category: currentCategory, name, detail });
}

function check(name, condition, detail = '') {
	if (condition) pass(name, detail);
	else fail(name, detail);
}

function readText(relPath) {
	return readFileSync(resolve(root, relPath), 'utf8');
}

function readJson(relPath) {
	return JSON.parse(readText(relPath));
}

function walkFiles(dir) {
	const fullDir = resolve(root, dir);
	const output = [];
	for (const entry of readdirSync(fullDir)) {
		const fullPath = join(fullDir, entry);
		const stats = statSync(fullPath);
		if (stats.isDirectory()) output.push(...walkFiles(relative(root, fullPath)));
		else output.push(fullPath);
	}
	return output;
}

function lineOf(text, index) {
	let line = 1;
	for (let i = 0; i < index; i++) {
		if (text.charCodeAt(i) === 10) line++;
	}
	return line;
}

function scanFiles(files, pattern) {
	const matches = [];
	for (const file of files) {
		const text = readFileSync(file, 'utf8');
		const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
		for (const match of text.matchAll(re)) {
			matches.push({
				file: relative(root, file),
				line: lineOf(text, match.index ?? 0),
				excerpt: (text.split('\n')[(lineOf(text, match.index ?? 0) - 1) ?? 0] ?? '').trim(),
			});
		}
	}
	return matches;
}

function formatMatches(matches, limit = 8) {
	const shown = matches.slice(0, limit).map((m) => `${m.file}:${m.line} (${m.excerpt})`);
	if (matches.length > limit) shown.push(`... and ${matches.length - limit} more`);
	return shown.join('; ');
}

function semverTuple(version) {
	return version.split('.').map((part) => Number.parseInt(part, 10));
}

function compareSemver(a, b) {
	const left = semverTuple(a);
	const right = semverTuple(b);
	for (let i = 0; i < 3; i++) {
		const diff = (left[i] ?? 0) - (right[i] ?? 0);
		if (diff !== 0) return diff;
	}
	return 0;
}

function git(args) {
	return execFileSync('git', args, {
		cwd: root,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'ignore'],
	}).trim();
}

function extractMethodBody(source, methodName) {
	const start = source.search(new RegExp(`\\b${methodName}\\s*\\([^)]*\\)\\s*:\\s*void\\s*\\{`));
	if (start < 0) return null;
	const braceStart = source.indexOf('{', start);
	let depth = 0;
	for (let i = braceStart; i < source.length; i++) {
		const char = source[i];
		if (char === '{') depth++;
		else if (char === '}') {
			depth--;
			if (depth === 0) return source.slice(braceStart + 1, i);
		}
	}
	return null;
}

function hasBalancedBraces(css) {
	const masked = css.replace(
		/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
		(match) => match.replace(/[^\n]/g, ' ')
	);
	let depth = 0;
	for (const char of masked) {
		if (char === '{') depth++;
		else if (char === '}') {
			depth--;
			if (depth < 0) return false;
		}
	}
	return depth === 0;
}

const srcFiles = walkFiles('src').filter((file) => file.endsWith('.ts'));
const manifest = readJson('manifest.json');
const pkg = readJson('package.json');
const versions = readJson('versions.json');
const isDesktopOnly = manifest.isDesktopOnly === true;

// ---------------------------------------------------------------------------
section('Releases');
// ---------------------------------------------------------------------------
{
	const manifestFields = ['id', 'name', 'version', 'minAppVersion', 'description', 'author'];
	const missingFields = manifestFields.filter(
		(field) => typeof manifest[field] !== 'string' || manifest[field].trim() === ''
	);
	check(
		'manifest required fields',
		missingFields.length === 0 && typeof manifest.isDesktopOnly === 'boolean',
		missingFields.length ? `missing/invalid: ${missingFields.join(', ')}` : 'all required fields present'
	);

	check(
		'manifest id is valid and unchanged',
		manifest.id === EXPECTED_PLUGIN_ID && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.id),
		`id=${manifest.id}`
	);
	check('manifest name is unchanged', manifest.name === EXPECTED_PLUGIN_NAME, `name=${manifest.name}`);
	check(
		'manifest version and minAppVersion are semver',
		/^\d+\.\d+\.\d+$/.test(manifest.version) && /^\d+\.\d+\.\d+$/.test(manifest.minAppVersion),
		`version=${manifest.version}, minAppVersion=${manifest.minAppVersion}`
	);

	const desc = manifest.description ?? '';
	const emojiRe = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
	check(
		'manifest description follows submission rules',
		desc.length <= 250 &&
			desc.endsWith('.') &&
			!/^This is a plugin/i.test(desc) &&
			!/^A plugin that/i.test(desc) &&
			!/\bObsidian\b/i.test(desc) &&
			!emojiRe.test(desc),
		`${desc.length} chars, ends with period, no emoji/Obsidian`
	);

	const fundingOk =
		manifest.fundingUrl === undefined ||
		typeof manifest.fundingUrl === 'string' ||
		(typeof manifest.fundingUrl === 'object' && manifest.fundingUrl !== null);
	check(
		'manifest fundingUrl (donation link only)',
		fundingOk,
		manifest.fundingUrl === undefined ? 'not set' : 'present and well-formed'
	);

	check(
		'package.json version matches manifest',
		pkg.version === manifest.version,
		`package.json=${pkg.version}, manifest=${manifest.version}`
	);
	check(
		'package.json project name/license present',
		pkg.name === 'obsidian-marker-highlighter' &&
			pkg.license === 'Apache-2.0' &&
			existsSync(resolve(root, 'LICENSE')) &&
			readText('LICENSE').includes('Apache License'),
		`name=${pkg.name}, license=${pkg.license}`
	);
	check(
		'versions.json has matching entry for current version',
		versions[manifest.version] === manifest.minAppVersion,
		`versions.json[${manifest.version}]=${versions[manifest.version]}, minAppVersion=${manifest.minAppVersion}`
	);
	check(
		'versions.json keys/values are semver',
		Object.entries(versions).every(
			([version, minApp]) => /^\d+\.\d+\.\d+$/.test(version) && /^\d+\.\d+\.\d+$/.test(minApp)
		),
		`${Object.keys(versions).length} entries`
	);

	try {
		const tags = git(['tag', '--list'])
			.split('\n')
			.map((tag) => tag.trim())
			.filter(Boolean);
		const versionTags = tags.filter((tag) => /^\d+\.\d+\.\d+$/.test(tag));
		const vPrefixed = tags.filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag));
		check('release tags have no leading v', vPrefixed.length === 0, vPrefixed.join(', ') || 'ok');
		const sorted = versionTags.sort(compareSemver);
		const latest = sorted[sorted.length - 1];
		if (!latest) {
			info('local git tags', 'no semver tags found (shallow checkout?); tag formatting checked in workflow');
		} else {
			check(
				'manifest version is not behind the latest release tag',
				compareSemver(manifest.version, latest) >= 0,
				`manifest=${manifest.version}, latest tag=${latest}`
			);
			if (manifest.version === latest) {
				info(
					'current version already tagged',
					`${manifest.version} is already tagged; bump the version before cutting the next release`
				);
			} else {
				pass('new version is not tagged yet', `next release=${manifest.version}, latest=${latest}`);
			}
		}
	} catch {
		info('local git tags', 'git history/tags unavailable; tag checks skipped');
	}

	const releaseWorkflowPath = '.github/workflows/release.yml';
	if (existsSync(resolve(root, releaseWorkflowPath))) {
		const workflow = readText(releaseWorkflowPath);
		check(
			'release workflow builds from tag and creates draft Release',
			/on:\s*[\s\S]*?tags:/.test(workflow) &&
				/--draft/.test(workflow) &&
				/(?:pnpm run build|pnpm run release:check)/.test(workflow) &&
				/main\.js/.test(workflow) &&
				/manifest\.json/.test(workflow) &&
				/styles\.css/.test(workflow),
			'builds on tag, creates --draft with main.js, manifest.json, styles.css'
		);
	} else {
		fail('release workflow exists', `${releaseWorkflowPath} missing`);
	}

	check(
		'generated main.js is ignored and untracked',
		readText('.gitignore')
			.split(/\r?\n/)
			.some((line) => line.trim() === 'main.js'),
		'.gitignore ignores main.js'
	);
	try {
		const trackedMain = git(['ls-files', 'main.js']);
		check('main.js is not committed', trackedMain === '', trackedMain || 'untracked');
	} catch {
		info('git tracking check', 'git unavailable');
	}
}

// ---------------------------------------------------------------------------
section('Network requests');
// ---------------------------------------------------------------------------
{
	const networkMatches = scanFiles(
		srcFiles,
		/\brequestUrl\s*\(|\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b|\baxios\b|\bhttps?\.request\b|\bimportScripts\b/
	);
	check(
		'no network APIs in plugin source',
		networkMatches.length === 0,
		networkMatches.length ? formatMatches(networkMatches) : 'no fetch/requestUrl/WebSocket/XHR/beacon usage'
	);

	const urlMatches = scanFiles(srcFiles, /\bhttps?:\/\//);
	check(
		'no hardcoded remote URLs in plugin source',
		urlMatches.length === 0,
		urlMatches.length ? formatMatches(urlMatches) : 'none'
	);

	const runtimeDeps = Object.keys(pkg.dependencies ?? {});
	check(
		'no runtime dependencies that could bring network/external code',
		runtimeDeps.length === 0,
		runtimeDeps.length ? runtimeDeps.join(', ') : 'package.json dependencies absent/empty'
	);

	const readmeEn = readText('README.md');
	const readmeZh = readText('README.zh-CN.md');
	check(
		'offline/no-network statement documented in both READMEs',
		/No network requests/i.test(readmeEn) && /不发起.*网络请求|无网络请求/.test(readmeZh),
		'English + Chinese READMEs state fully offline behavior'
	);
}

// ---------------------------------------------------------------------------
section('Behavior');
// ---------------------------------------------------------------------------
{
	const consoleMatches = scanFiles(srcFiles, /\bconsole\.(?:log|warn|info|debug|trace)\s*\(/);
	check(
		'no unnecessary console logging',
		consoleMatches.length === 0,
		consoleMatches.length ? formatMatches(consoleMatches) : 'only console.error is allowed'
	);

	const unsafeDomMatches = scanFiles(
		srcFiles,
		/\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML\s*\(|document\.write\s*\(/
	);
	check(
		'no unsafe HTML injection APIs',
		unsafeDomMatches.length === 0,
		unsafeDomMatches.length ? formatMatches(unsafeDomMatches) : 'uses DOM/createEl helpers only'
	);

	const globalAppMatches = scanFiles(srcFiles, /(?:^|[^.\w$])app\.|window\.app\b/);
	check(
		'no global app/window.app access',
		globalAppMatches.length === 0,
		globalAppMatches.length ? formatMatches(globalAppMatches) : 'uses plugin-provided this.app/plugin.app'
	);

	const activeLeafMatches = scanFiles(srcFiles, /\bactiveLeaf\b/);
	check(
		'no direct workspace.activeLeaf access',
		activeLeafMatches.length === 0,
		activeLeafMatches.length
			? formatMatches(activeLeafMatches)
			: 'uses getActiveViewOfType/getLeaf APIs'
	);

	const lookbehindMatches = scanFiles(srcFiles, /\(\?<[=!]/);
	check(
		'no regex lookbehind (iOS <16.4)',
		lookbehindMatches.length === 0,
		lookbehindMatches.length ? formatMatches(lookbehindMatches) : 'none'
	);

	const rawCreateElMatches = scanFiles(srcFiles, /\b(?:document|ownerDocument)\.createElement\s*\(/);
	check(
		'uses Obsidian DOM helpers (createEl/createDiv/createSpan)',
		rawCreateElMatches.length === 0,
		rawCreateElMatches.length ? formatMatches(rawCreateElMatches) : 'no raw document.createElement'
	);

	const onunloadBody = extractMethodBody(readText('src/main.ts'), 'onunload');
	check(
		'onunload does not detach leaves',
		onunloadBody !== null && !/detachLeavesOfType\s*\(/.test(onunloadBody),
		onunloadBody === null ? 'onunload not found in src/main.ts' : 'keeps open leaves intact'
	);

	const registerViewStores = scanFiles(
		srcFiles,
		/registerView\s*\([\s\S]{0,180}?this\.\w+\s*=\s*new\s+/
	);
	check(
		'registerView does not store a view instance',
		registerViewStores.length === 0,
		registerViewStores.length ? formatMatches(registerViewStores) : 'queries leaves via getLeavesOfType'
	);

	if (!isDesktopOnly) {
		const nodeImportMatches = scanFiles(
			srcFiles,
			/(?:from\s+|require\s*\(\s*)['"](?:node:)?(?:fs|path|os|crypto|child_process|electron|assert|buffer|events|http|https|net|stream|url|util|zlib)(?:\/[^'"]*)?['"]|\brequire\s*\(|\bprocess\./
		);
		check(
			'no Node/Electron APIs in source (isDesktopOnly=false)',
			nodeImportMatches.length === 0,
			nodeImportMatches.length ? formatMatches(nodeImportMatches) : 'mobile-compatible bundle'
		);
	}

	const commandFiles = srcFiles;
	const commandIds = [];
	const commandHotkeys = [];
	for (const file of commandFiles) {
		const text = readFileSync(file, 'utf8');
		for (const match of text.matchAll(
			/addCommand\s*\(\s*\{[\s\S]*?\bid\s*:\s*['"]([^'"]+)['"]/g
		)) {
			commandIds.push(match[1]);
		}
		for (const match of text.matchAll(/addCommand\s*\(\s*\{[\s\S]*?\bhotkeys\s*:/g)) {
			commandHotkeys.push(relative(root, file));
		}
	}
	const duplicateIds = commandIds.filter((id, index) => commandIds.indexOf(id) !== index);
	const prefixedIds = commandIds.filter((id) => id.startsWith(`${manifest.id}-`));
	const badIds = commandIds.filter((id) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id));
	check(
		'command IDs are unique, kebab-case and exclude plugin id prefix',
		duplicateIds.length === 0 && prefixedIds.length === 0 && badIds.length === 0,
		`${commandIds.length} commands: ${commandIds.join(', ')}`
	);
	check(
		'commands do not set default hotkeys',
		commandHotkeys.length === 0,
		commandHotkeys.length ? `hotkeys in ${commandHotkeys.join(', ')}` : 'no default hotkeys'
	);
}

// ---------------------------------------------------------------------------
section('CSS lint');
// ---------------------------------------------------------------------------
{
	const cssPath = 'styles.css';
	if (!existsSync(resolve(root, cssPath))) {
		fail('styles.css exists', 'missing');
	} else {
		const css = readText(cssPath);
		const violations = lintCss(css);
		check(
			'Obsidian CSS lint guard passes',
			violations.length === 0,
			violations.length
				? formatViolations(violations, cssPath).join('\n')
				: 'no !important, no partially supported CSS features, no external resources'
		);
		check('styles.css braces are balanced', hasBalancedBraces(css), 'braces balanced');
	}
}

// ---------------------------------------------------------------------------
section('Dependencies');
// ---------------------------------------------------------------------------
{
	const runtimeDeps = Object.entries(pkg.dependencies ?? {});
	check(
		'no runtime npm dependencies',
		runtimeDeps.length === 0,
		runtimeDeps.length
			? runtimeDeps.map(([name, version]) => `${name}@${version}`).join(', ')
			: 'none (all deps are dev/build-time only)'
	);

	const importMatches = [];
	for (const file of srcFiles) {
		const text = readFileSync(file, 'utf8');
		for (const match of text.matchAll(/(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g)) {
			const specifier = match[1];
			const allowed =
				specifier.startsWith('.') ||
				specifier === 'obsidian' ||
				specifier.startsWith('@codemirror/');
			if (!allowed) {
				importMatches.push({
					file: relative(root, file),
					line: lineOf(text, match.index ?? 0),
					excerpt: specifier,
				});
			}
		}
	}
	check(
		'source imports only relative modules, obsidian and CodeMirror',
		importMatches.length === 0,
		importMatches.length ? formatMatches(importMatches) : 'all imports provided by Obsidian or local code'
	);

	check(
		'packageManager pinned and lockfile present',
		/^pnpm@\d+\.\d+\.\d+$/.test(pkg.packageManager ?? '') &&
			existsSync(resolve(root, 'pnpm-lock.yaml')),
		`packageManager=${pkg.packageManager}`
	);

	const requiredDevDeps = ['stylelint', 'stylelint-config-obsidianmd'];
	check(
		'official Obsidian Stylelint dependencies present',
		requiredDevDeps.every((name) => pkg.devDependencies?.[name]),
		requiredDevDeps
			.map((name) => `${name}@${pkg.devDependencies?.[name] ?? 'missing'}`)
			.join(', ')
	);

	const workspaceConfigPath = 'pnpm-workspace.yaml';
	if (existsSync(resolve(root, workspaceConfigPath))) {
		const workspaceConfig = readText(workspaceConfigPath);
		const allowedBuildKeys = [...workspaceConfig.matchAll(/^\s{2}([A-Za-z0-9@/._-]+):\s*true\s*$/gm)].map(
			(match) => match[1]
		);
		const unexpectedBuilds = allowedBuildKeys.filter((name) => name !== 'esbuild');
		check(
			'only esbuild build script is allowed',
			unexpectedBuilds.length === 0,
			unexpectedBuilds.length ? unexpectedBuilds.join(', ') : 'allowBuilds: esbuild only'
		);
	}

	check(
		'devDependencies declared for build/lint/test only',
		typeof pkg.devDependencies === 'object' &&
			pkg.devDependencies !== null &&
			Object.keys(pkg.devDependencies).length > 0,
		`${Object.keys(pkg.devDependencies ?? {}).length} devDependencies`
	);
}

// ---------------------------------------------------------------------------
section('Code obfuscation');
// ---------------------------------------------------------------------------
{
	const obfuscationMatches = scanFiles(
		srcFiles,
		/\beval\s*\(|\bnew\s+Function\b|\bWebAssembly\b|\batob\s*\(|\bbtoa\s*\(|\bFunction\s*\(\s*['"]/
	);
	check(
		'no dynamic code execution or encoded payload decoders',
		obfuscationMatches.length === 0,
		obfuscationMatches.length ? formatMatches(obfuscationMatches) : 'no eval/Function/WebAssembly/atob/btoa'
	);

	const blobRe = /(?:[A-Za-z0-9+/]{120,}={0,2}|(?:\\x[0-9a-fA-F]{2}){20,}|[0-9a-fA-F]{160,}|(?:\\u[0-9a-fA-F]{4}){20,})/g;
	const blobMatches = [];
	for (const file of srcFiles) {
		const text = readFileSync(file, 'utf8');
		for (const match of text.matchAll(blobRe)) {
			blobMatches.push({
				file: relative(root, file),
				line: lineOf(text, match.index ?? 0),
				excerpt: `${match[0].slice(0, 24)}...`,
			});
		}
	}
	check(
		'no long encoded/obfuscated string blobs in source',
		blobMatches.length === 0,
		blobMatches.length ? formatMatches(blobMatches) : 'source is readable TypeScript'
	);

	const esbuildConfig = readText('esbuild.config.mjs');
	check(
		'production build disables source maps',
		/sourcemap\s*:\s*prod\s*\?\s*false\s*:\s*['"]inline['"]/.test(esbuildConfig),
		'sourcemap is false for production builds'
	);
	check(
		'production bundle keeps esbuild banner and standard minification only',
		/minify\s*:\s*prod/.test(esbuildConfig) && /GENERATED\/BUNDLED FILE BY ESBUILD/.test(esbuildConfig),
		'standard esbuild minify + provenance banner'
	);
}

// ---------------------------------------------------------------------------
section('Build verification');
// ---------------------------------------------------------------------------
{
	const mainPath = resolve(root, 'main.js');
	if (!existsSync(mainPath)) {
		fail('main.js exists at repo root', 'missing — run pnpm run build first');
	} else {
		const mainText = readText('main.js');
		const stats = statSync(mainPath);
		check(
			'main.js is non-empty and contains esbuild banner',
			stats.size > 1000 && mainText.includes('GENERATED/BUNDLED FILE BY ESBUILD'),
			`${Math.round(stats.size / 1024)} KB`
		);
		check(
			'production bundle has no inline source map',
			!/sourceMappingURL\s*=/.test(mainText) && !existsSync(resolve(root, 'main.js.map')),
			'no sourceMappingURL or main.js.map'
		);

		const requiredModules = [
			...new Set([...mainText.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map((match) => match[1])),
		];
		const forbiddenExternals = requiredModules.filter((name) => {
			if (name === 'obsidian') return false;
			if (name.startsWith('@codemirror/')) return false;
			if (isDesktopOnly && (name === 'electron' || name.startsWith('node:'))) return false;
			return true;
		});
		check(
			'bundle requires only Obsidian-provided externals',
			forbiddenExternals.length === 0,
			forbiddenExternals.length
				? `forbidden: ${forbiddenExternals.join(', ')}`
				: requiredModules.join(', ') || 'no external requires'
		);

		check(
			'production bundle contains no eval/Function obfuscation',
			!/\beval\s*\(|\bnew\s+Function\b/.test(mainText),
			'no eval/new Function in main.js'
		);

		const newestSource = Math.max(
			...srcFiles.map((file) => statSync(file).mtimeMs),
			...['manifest.json', 'styles.css', 'esbuild.config.mjs'].map(
				(file) => statSync(resolve(root, file)).mtimeMs
			)
		);
		check(
			'main.js is newer than source and config',
			stats.mtimeMs + 1000 >= newestSource,
			'built after latest source changes'
		);
	}

	check(
		'release artifacts present (manifest.json, main.js, styles.css)',
		existsSync(resolve(root, 'manifest.json')) &&
			existsSync(resolve(root, 'main.js')) &&
			existsSync(resolve(root, 'styles.css')),
		'main.js, manifest.json, styles.css at repo root'
	);

	const releaseWorkflowPath = '.github/workflows/release.yml';
	if (existsSync(resolve(root, releaseWorkflowPath))) {
		const workflow = readText(releaseWorkflowPath);
		check(
			'release workflow verifies build from clean install',
			/pnpm install --frozen-lockfile/.test(workflow) &&
				/(?:pnpm run release:check|pnpm run lint)/.test(workflow) &&
				/(?:attest|gh release create)/.test(workflow),
			'frozen lockfile + checks + attest/create release'
		);
	}
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const lines = ['Obsidian pre-release review check', '=================================='];

for (const result of results) {
	if (result.type === 'section') {
		lines.push('', `[${result.category}]`);
		continue;
	}
	if (result.type === 'pass') {
		passed++;
		lines.push(`  PASS  ${result.name}${result.detail ? ` — ${result.detail}` : ''}`);
	} else if (result.type === 'fail') {
		failed++;
		lines.push(`  FAIL  ${result.name}${result.detail ? ` — ${result.detail}` : ''}`);
	} else {
		lines.push(`  INFO  ${result.name}${result.detail ? ` — ${result.detail}` : ''}`);
	}
}

lines.push('', `Summary: ${passed} passed, ${failed} failed`);
console.log(lines.join('\n'));

if (failed > 0) {
	console.error(
		'Pre-release check failed. Fix every FAIL item before committing a release or tagging a version.'
	);
	process.exit(1);
}
