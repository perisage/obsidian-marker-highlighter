# Obsidian community plugin

## Project overview

- Target: Obsidian Community Plugin (TypeScript → bundled JavaScript).
- Entry point: `src/main.ts` compiled to `main.js` and loaded by Obsidian.
- Required release artifacts: `main.js`, `manifest.json`, and optional `styles.css`.

## Environment & tooling

- Node.js: `24.24.0` (pinned in `.node-version`). Use the fnm-managed Node 24 — do not use the system or Homebrew Node. With fnm's `--use-on-cd` the version switches automatically in this directory.
- **Package manager: pnpm 12** (this project intentionally uses pnpm instead of the template's npm; `packageManager` is pinned in `package.json`, and `pnpm-workspace.yaml` allows esbuild's build script).
- **Bundler: esbuild** (`esbuild.config.mjs` and build scripts depend on it).
- Types: `obsidian` type definitions.

### Install

```bash
pnpm install
```

### Dev (watch)

```bash
pnpm run dev
```

### Production build

```bash
pnpm run build
```

### Tests

```bash
pnpm test
```

- Run `pnpm run build && pnpm test && pnpm run lint` before every commit.
- `tests/interactions.test.ts` covers the pure interaction helpers in `src/core/order.ts` (drag drop index, drag order assembly, delete/undo restore), `src/core/marker-draft.ts` (keyword input, chips, colon fix, save normalization) and `src/core/ui-state.ts` (section/tree collapse state, popover dismissal guards).
- DOM-only behaviors (color popover placement, pointer/touch dragging, Marker Tree focus handling, navigation/insert/wrap dialogs and Reading view marker spans) follow the reproducible checklist in `tests/manual-checklist.md`.

## Linting & pre-release review gate

- ESLint is preconfigured with `eslint-plugin-obsidianmd` for Obsidian-specific rules.
- `scripts/check-css.mjs` is the Obsidian CSS Lint guard. It rejects `!important`, external resources, and CSS properties/at-rules/selectors/functions/units that Obsidian CSS lint reports as unsupported or only partially supported (including `clip-path`, `mask*`, `backdrop-filter`, container queries, `@property`/`@layer`/newer at-rules, `:has()`, `oklch()`/`light-dark()`/relative colors, `dvh`/`svh`/`cqw` units, anchor positioning, scroll-driven timelines, `subgrid`, `text-wrap: balance/pretty`, etc.). `color-mix()` is allowed. Comments and strings are ignored while line numbers are preserved.
- **Never rely on `minAppVersion` to silence CSS lint**: the Obsidian review bot still warns about partially supported features (for example `Unexpected browser feature "css-clip-path" is only partially supported by Obsidian 1.6.5`). If Obsidian reports any CSS lint warning, first add that feature to `scripts/check-css.mjs`, then replace the CSS usage (for example visually hide with `position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; white-space: nowrap; border: 0;` instead of `clip-path`). Do not weaken or bypass the guard.
- `styles.css` must never use `!important`; theme-aware controls must use Obsidian variables (`--text-on-accent`, `--shadow-s`/`--shadow-l`, `--background-modifier-border` with `color-mix()`) instead of hardcoded `#fff` or black `rgba()` shadows/inner strokes (the user-configurable `--cc-bg`/`--cc-fg` defaults and the intended rainbow `conic-gradient` are exempt); override styles by raising selector specificity (for example scope with `body .notice.cc-notice` or a more specific ancestor) or by using Obsidian CSS variables.
- Run `pnpm run lint` to run ESLint, `scripts/check-css.mjs` (project token rules: `!important`, external resources, partial selectors/at-rules/functions) and `scripts/obsidian-css-lint.mjs`, which runs Obsidian's official Stylelint config (`stylelint-config-obsidianmd` + `stylelint-no-unsupported-browser-features` targeting the Electron 28 baseline) so plugin/theme review CSS compatibility warnings such as `multicolumn`, `text-decoration`, `css-clip-path`, `color-named`, `:has()` and `property-disallowed-list` are caught locally. Do not add stylelint disables; fix the CSS.
- **Before every release run `pnpm run release:check`** (build + tests + lint + `scripts/release-check.mjs`). It enforces the Obsidian review categories: Releases, Network requests, Behavior, CSS lint, Dependencies, Code obfuscation, and Build verification. The complete rules and manual steps live in `docs/release-checklist.md`; a release/tag must not be created while any item fails (INFO items such as an already-tagged version require bumping the version first).
- GitHub Actions runs `pnpm run release:check` on every branch (`lint.yml`) and before creating the draft Release (`release.yml`).

## File & folder conventions

- **Organize code into multiple files**: Split functionality across separate modules rather than putting everything in `main.ts`.
- Source lives in `src/`. Keep `main.ts` small and focused on plugin lifecycle (loading, unloading, registering commands).
- **Project file structure**:
    ```
    src/
      main.ts                 # Plugin entry point, lifecycle management
      core/                   # pure logic: types, constants, keyword matching,
                              # Markdown regions, style, preset defaults,
                              # marker collection, grouping
      editor/                 # CodeMirror extension and reading-view post-processor
      settings/               # settings tab, number stepper, color popover
      view/                   # Marker Tree ItemView
    tests/                    # Vitest unit tests for core logic
    styles.css                # all plugin styles (single root CSS file)
    ```
- **Do not commit build artifacts**: Never commit `node_modules/`, `main.js`, or other generated files to version control.
- Keep the plugin small. Avoid large dependencies. Prefer browser-compatible packages.
- Generated output should be placed at the plugin root or `dist/` depending on your build setup. Release artifacts must end up at the top level of the plugin folder in the vault (`main.js`, `manifest.json`, `styles.css`).

## Manifest rules (`manifest.json`)

- Must include (non-exhaustive):
    - `id` (plugin ID; for local dev it should match the folder name)
    - `name`
    - `version` (Semantic Versioning `x.y.z`)
    - `minAppVersion`
    - `description`
    - `isDesktopOnly` (boolean)
    - Optional: `author`, `authorUrl`, `fundingUrl` (string or map)
- Never change `id` after release. Treat it as stable API.
- Keep `minAppVersion` accurate when using newer APIs.
- Canonical requirements are coded here: https://github.com/obsidianmd/obsidian-releases/blob/master/.github/workflows/validate-plugin-entry.yml

## Testing

- Manual install for testing: copy `main.js`, `manifest.json`, `styles.css` (if any) to:
    ```
    <Vault>/.obsidian/plugins/<plugin-id>/
    ```
- Reload Obsidian and enable the plugin in **Settings → Community plugins**.

## Commands & settings

- Any user-facing commands should be added via `this.addCommand(...)`.
- If the plugin has configuration, provide a settings tab and sensible defaults.
- Persist settings using `this.loadData()` / `this.saveData()`.
- Use stable command IDs; avoid renaming once released.

## Versioning & releases

- Bump `version` in `manifest.json` (SemVer), `package.json`, and update `versions.json` to map plugin version → minimum app version.
- **Mandatory gate:** run `pnpm run release:check` after bumping versions and before committing a release/tag; every check must pass (see `docs/release-checklist.md` for all Obsidian review categories and manual steps). No tag or Release while any FAIL exists.
- Create a GitHub release whose tag exactly matches `manifest.json`'s `version`. Do not use a leading `v`.
- Attach `manifest.json`, `main.js`, and `styles.css` (if present) to the release as individual assets; `release.yml` creates a draft Release for manual Publish.
- After the initial release, follow the process to add/update your plugin in the community catalog as required.

## Security, privacy, and compliance

Follow Obsidian's **Developer Policies** and **Plugin Guidelines**. In particular:

- Default to local/offline operation. Only make network requests when essential to the feature.
- No hidden telemetry. If you collect optional analytics or call third-party services, require explicit opt-in and document clearly in `README.md` and in settings.
- Never execute remote code, fetch and eval scripts, or auto-update plugin code outside of normal releases.
- Minimize scope: read/write only what's necessary inside the vault. Do not access files outside the vault.
- Clearly disclose any external services used, data sent, and risks.
- Respect user privacy. Do not collect vault contents, filenames, or personal information unless absolutely necessary and explicitly consented.
- Avoid deceptive patterns, ads, or spammy notifications.
- Register and clean up all DOM, app, and interval listeners using the provided `register*` helpers so the plugin unloads safely.

## UX & copy guidelines (for UI text, commands, settings)

- Prefer sentence case for headings, buttons, and titles.
- Use clear, action-oriented imperatives in step-by-step copy.
- Use **bold** to indicate literal UI labels. Prefer "select" for interactions.
- Use arrow notation for navigation: **Settings → Community plugins**.
- Keep in-app strings short, consistent, and free of jargon.

## Performance

- Keep startup light. Defer heavy work until needed.
- Avoid long-running tasks during `onload`; use lazy initialization.
- Batch disk access and avoid excessive vault scans.
- Debounce/throttle expensive operations in response to file system events.

## Coding conventions

- TypeScript with `"strict": true` preferred.
- **Keep `main.ts` minimal**: Focus only on plugin lifecycle (onload, onunload, addCommand calls). Delegate all feature logic to separate modules.
- **Split large files**: If any file exceeds ~200-300 lines, consider breaking it into smaller, focused modules.
- **Use clear module boundaries**: Each file should have a single, well-defined responsibility.
- Bundle everything into `main.js` (no unbundled runtime deps).
- Avoid Node/Electron APIs if you want mobile compatibility; set `isDesktopOnly` accordingly.
- Prefer `async/await` over promise chains; handle errors gracefully.

## Mobile

- Where feasible, test on iOS and Android.
- Don't assume desktop-only behavior unless `isDesktopOnly` is `true`.
- Avoid large in-memory structures; be mindful of memory and storage constraints.

## Agent do/don't

**Do**

- Add commands with stable IDs (don't rename once released).
- Provide defaults and validation in settings.
- Write idempotent code paths so reload/unload doesn't leak listeners or intervals.
- Use `this.register*` helpers for everything that needs cleanup.

**Don't**

- Introduce network calls without an obvious user-facing reason and documentation.
- Ship features that require cloud services without clear disclosure and explicit opt-in.
- Store or transmit vault contents unless essential and consented.

## Common tasks

### Organize code across multiple files

**main.ts** (minimal, lifecycle only):

```ts
import { Plugin } from 'obsidian';
import { MySettings, DEFAULT_SETTINGS } from './settings';
import { registerCommands } from './commands';

export default class MyPlugin extends Plugin {
	settings!: MySettings;

	async onload() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<MySettings>,
		);
		registerCommands(this);
	}
}
```

**settings.ts**:

```ts
export interface MySettings {
	enabled: boolean;
	apiKey: string;
}

export const DEFAULT_SETTINGS: MySettings = {
	enabled: true,
	apiKey: '',
};
```

**commands/index.ts**:

```ts
import { Plugin } from 'obsidian';
import { doSomething } from './my-command';

export function registerCommands(plugin: Plugin) {
	plugin.addCommand({
		id: 'do-something',
		name: 'Do something',
		callback: () => doSomething(plugin),
	});
}
```

### Add a command

```ts
this.addCommand({
	id: 'your-command-id',
	name: 'Do the thing',
	callback: () => this.doTheThing(),
});
```

### Persist settings

```ts
interface MySettings { enabled: boolean }
const DEFAULT_SETTINGS: MySettings = { enabled: true };

async onload() {
  this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<MySettings>);
  await this.saveData(this.settings);
}
```

### Register listeners safely

```ts
this.registerEvent(
	this.app.workspace.on('file-open', (f) => {
		/* ... */
	}),
);
this.registerDomEvent(activeWindow, 'resize', () => {
	/* ... */
});
this.registerInterval(
	window.setInterval(() => {
		/* ... */
	}, 1000),
);
```

## Troubleshooting

- Plugin doesn't load after build: ensure `main.js` and `manifest.json` are at the top level of the plugin folder under `<Vault>/.obsidian/plugins/<plugin-id>/`.
- Build issues: if `main.js` is missing, run `pnpm run build` or `pnpm run dev` to compile your TypeScript source code.
- Commands not appearing: verify `addCommand` runs after `onload` and IDs are unique.
- Settings not persisting: ensure `loadData`/`saveData` are awaited and you re-render the UI after changes.
- Mobile-only issues: confirm you're not using desktop-only APIs; check `isDesktopOnly` and adjust.

## References

- Obsidian sample plugin: https://github.com/obsidianmd/obsidian-sample-plugin
- API documentation: https://docs.obsidian.md
- Developer policies: https://docs.obsidian.md/Developer+policies
- Submission requirements for plugins: https://docs.obsidian.md/Plugins/Releasing/Submission+requirements+for+plugins
- Plugin guidelines: https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines
- Style guide: https://help.obsidian.md/style-guide
- Pre-release checklist (repo): `docs/release-checklist.md`

## Project-specific conventions (Marker Highlighter)

- **Plugin identity:** repository and dev directory are `obsidian-marker-highlighter`; `manifest.json` uses id `marker-highlighter` and name `Marker Highlighter`. Keep `package.json` name/description, README paths, internal view type (`marker-highlighter-tree`), the "Marker Tree" sidebar/command names, UI copy (settings refer to each entry as a "marker", never "highlighter") and CSS classes (`.marker-tree-*`) in sync. The view/ribbon icon uses the built-in Lucide `highlighter` icon (`MARKER_TREE_ICON`). "TODO:" remains only a built-in keyword example.
- **UI language (i18n):** all user-facing UI text lives in `src/i18n/en.ts` and `src/i18n/zh.ts` and is read through `t(key, params?)` from `src/i18n/index.ts`. `en` is the key source of truth; `zh` is typed as `Record<MessageKey, string>` so missing keys fail typecheck, and a test asserts matching keys and `{placeholder}` sets. Locale comes from Obsidian `getLanguage()` (guarded by `requireApiVersion('1.8.7')`; older builds fall back to `navigator.language`), mapping `zh*` to Chinese and anything else to English. Never hardcode UI strings in components; marker names/keywords and preset keywords are data and are not translated. English UI copy uses sentence case. The settings page, Marker Tree, notices and commands may be translated, but existing English README labels stay in English as documentation references.

- **License:** the plugin is licensed under **Apache-2.0** (keep `LICENSE` and `package.json`'s `license` field). The build/eslint/workflow scaffolding comes from the official Obsidian sample plugin (0BSD), which is compatible; do not replace the project LICENSE with 0BSD.
- **Do not commit `main.js`:** it is generated by esbuild and ignored by git. Releases are created from tags via `.github/workflows/release.yml`.
- **Settings data (`data.json`):** `items` (markers with unique `name`, `keywords` array, `preset`, `enabled`, `ignoredKeywordWarnings` lowercase keyword list, style/color/radius fields, `scope`, `matchMode`, `caseSensitive` (boolean, default `false`), `indicator`, `matchRegions` array of opt-in regions `codeBlock` / `inlineCode`, default `[]`; frontmatter and comments are never highlightable), `treeDismissed`, `treeMode` (`heading`/`type`), `treeTypeOrder` (marker-name keys), `presetNoticeSignature` (fingerprint of the bundled default preset set acknowledged for the one-time preset update notice; recorded on load when saved presets match the defaults, and when the notice is dismissed or Reset to Defaults is applied, so user edits never trigger the notice; a future default change yields a new fingerprint). No preset seed version is stored. There are 11 built-in presets in canonical order: `TASK` (`TODO:`, `TBD:`, `TASK:`), `WIP` (`WIP:`, `PROGRESS:`, `DEBUG:`), `FIXME` (`FIXME:`), `HACK` (`HACK:`, `XXX:`), `BUG` (`BUG:`), `REVIEW` (`REVIEW:`), `TEST` (`TEST:`), `NOTE` (`NOTE:`, `INFO:`, `TIP:`), `QUESTION` (`Q&A:`, `QUESTION:`), `WARN` (`WARN:`, `WARNING:`, `CAUTION:`), `DEPRECATED` (`DEPRECATED:`). Compatibility is deliberately minimal (only the released 1.14.x schema): `normalizeItem` converts a single legacy `keyword` into `keywords: [keyword]`, boolean `ignoreKeywordWarning` into `ignoredKeywordWarnings`, keeps the saved `preset` flag, and derives a missing `name` by stripping trailing colons from the keyword (e.g. `FIXME:` → `FIXME`); `ensureUniqueMarkerNames` adds ` (2)` suffixes for duplicates on load. Do not reintroduce automatic preset-list migration, preset seed versions, legacy preset keyword sets, or legacy `treeTypeOrder` key mapping: saved presets are left as-is and users apply the current list with `Reset to Defaults` (`resetBuiltinPresets` keeps custom markers, filters out custom-owned keywords, and skips a preset whose keywords are all owned by custom markers).
- **Keyword matching:** keywords are matched literally (trimmed) as configured; presets include the trailing colon. Matching is case-insensitive by default; each marker's `caseSensitive` boolean (default `false`) opts into exact letter-case matching. Case sensitivity only makes sense when keywords contain characters with upper/lower forms: use `keywordHasLetterCase()` / `keywordsHaveLetterCase()` in `src/core/markers.ts`, and `normalizeItem()` clears `caseSensitive` when no keyword has cased letters (so Chinese-only keywords never store a meaningless flag). `buildMatcher()` assigns every enabled unique keyword a 1-based `priority` (longer keywords first, then config order) and compiles case-insensitive and case-sensitive keywords into separate regex streams (`regexp`/`test` with `gim`/`im`, `caseRegexp`/`caseTest` with `gm`/`m`; `entries` lists all entries, `regexpEntries`/`caseEntries` map each stream's capture groups). `buildMatcher()` precomputes `entry.visual` via `buildMarkerVisual()` (normalized `scope`/`indicator`, `className`, `inlineStyle`) once per normalized marker and shares it across its keyword entries; the editor, Reading view and Marker Tree read `resolved.entry.visual` instead of re-normalizing or rebuilding style strings. `scanMatcherMatches()` in `src/core/keyword.ts` scans both streams by reusing the compiled global `regexp`/`caseRegexp` directly (setting `lastIndex = 0` before scanning and resetting it in `finally`; only a stream missing `g` falls back to a cloned regex) and resolves overlaps by priority/longest match; `matcherMatchesText()` and `matcherHasPattern()` check both streams (used for TreeWalker/viewport prechecks and pattern availability, never as a duplicate precheck before `scanMatcherMatches()`). `collectMarkersFromText()` checks `matcherHasPattern()` once before the line loop and returns an empty scan without reading lines when no pattern is active; the editor, Reading view, collector and match tester scan each line once. The match tester precompiles per-entry shadow regexes before the line loop and resets `lastIndex` per line. The CodeMirror extension, Reading view, Marker Tree collector and the settings match tester must all use these shared helpers instead of reading only `compiled.regexp` or writing their own regex loop, so case-sensitive keywords behave identically everywhere. Default `matchMode: 'word'` applies ASCII word boundaries only on edges that are ASCII word characters. Optional modes: `contains` (literal substring, no boundaries), `line-start` (keyword must begin the line after optional spaces/tabs, right-hand boundary still applies). `scope` defaults to `keyword`; optional `line`, `paragraph` add a translucent tint derived from the marker color while keeping the keyword tag. `indicator` defaults to `none`; optional `marker` (short accent bar at the matched line start, one text row tall) / `line` (continuous thin left border, extended across a paragraph scope) draw a left indicator. Legacy `data.json` items normalize to these defaults. Avoid lookbehind regular expressions (iOS < 16.4).
- **Content regions (single source of truth):** `src/core/regions.ts` is the only place that decides which Markdown regions are highlightable. `analyzeMarkdownLines` / `analyzeMarkdownRegions` classify lines as `text`, `frontmatter`, `codeBlock`, or `text` lines with `inlineCode`/`comment`/`math` spans (HTML `<!-- -->` and Obsidian `%%` comments, both may span lines; fenced blocks support `` ` ``/`~`, matching length, backtick info strings containing backticks are not fences, and blockquote-prefixed fences are tracked at their `>` depth so ending the quote closes an unclosed fence; four-column indented code blocks are recognized relative to the current list item content column and never interrupt a paragraph, with tab stops expanded to 4; inline `$...$` and display `$$...$$` math, which may span lines, follow non-whitespace/not-followed-by-digit heuristics). `regionAt`, `markerAllowsRegion`, `isMatchHighlightable`, `matcherUsesRegion` and `classifyReadingRegion` (DOM mapping for Reading view) must be used by all three views — never add view-specific skip logic. Markers skip every non-text region by default (`matchRegions: []`); `codeBlock` and `inlineCode` can be opted into per marker via the **Also match inside** checkboxes. Frontmatter (YAML metadata, rendered by Obsidian as Properties in `.metadata-container` / `.frontmatter`), comments and math (rendered by MathJax; Reading view classifies `.math`, `.math-block`, `.math-inline`, `.MathJax` and `MJX-CONTAINER` as `math`) are always rejected and must not be exposed as opt-in regions — highlighting inside Properties breaks Obsidian's own property rendering. Reading view's `SKIP_SELECTOR` only skips non-content chrome (`script`, `style`, textarea/input/button, plugin's own `.cc-tag` spans); link text is body text and is decorated like in the editor. Regions are analyzed by a single-line state machine (`advanceLine()`) shared by `analyzeMarkdownLines()` and `RegionAnalysisCache`: the cache stores blocks of up to `REGION_BLOCK_LINES` (64) lines with their entering state, rescans from the affected block on edits, and reuses later cached blocks once the running state matches their cached start state (state propagation through fences/comments/math/quotes/lists rescans until convergence; unclosed frontmatter falls back to the full non-frontmatter result and disables incremental mode until fixed). The CodeMirror plugin maps `ChangeSet` ranges to old/new line ranges (`resolveChangedLineRange()` in `src/editor/change-range.ts`), updates the cache incrementally on `docChanged`, and reuses it on viewport changes and settings refreshes; paragraph scopes never expand across base-region boundaries.
- **Tests:** pure core logic is covered by Vitest under `tests/` (`core.test.ts`, `interactions.test.ts`, `config-transfer.test.ts`, `match-tester.test.ts` for case sensitivity, match tester hits/shadows/conflicts and config round-trip, `marker-commands.test.ts` for marker navigation/insertion/wrapping edit planning and selection mapping, `vault-index.test.ts` for vault filtering/facets/cache ordering/snapshot reuse/rescan planning and shared region rules, `vault-marker-indexer.test.ts` for the reconciled-cache dirty fast path (no vault enumeration on edits/new notes/deletes/renames, matcher changes and forced refresh still reconcile, cancellation and in-flight structure races), `core.test.ts` covers quoted fences, indented code blocks, math and Reading-view region classification plus incremental region cache parity/state propagation/frontmatter fallback, `editor-regions.test.ts` for CodeMirror ChangeSet-to-line-range mapping, `tree-model.test.ts` for keyed diff planning, per-path expansion store, note/vault view models and pagination, `performance.test.ts` for long-note repeated scan, per-line scan, long-note incremental region analysis, 300-note vault and 3000-note cache snapshot baselines, `css-lint.test.ts` for the Obsidian CSS lint guard, plus `i18n.test.ts`). Run `pnpm test` together with `pnpm run build` and `pnpm run lint` before finishing changes; run `pnpm run release:check` before any release.
- **User docs:** `README.md` and `README.zh-CN.md` are short, user-facing introductions and must stay in sync (language links at the top of each). Do not put migration history or release-process notes in them; keep development details in this file.
- **Docs assets and example vault:** README screenshots live in `docs/assets/` (`marker-light.png`, `marker-dark.png`, `marker-tree-note-by-heading.png`, `marker-tree-note-by-type.png`, `marker-tree-vault.png`, `marker-config.png`) and are embedded in both READMEs; update captions in both languages if screenshots change. The light and dark images are full-window screenshots showing both the editor and the Marker Tree sidebar, the Marker Tree images keep part of the editor on the left and the full sidebar to the window edge, and the config image is the uncropped settings window; the Marker Tree and config images use an HTML `img` width of 520 so they are not shown full width. The Installation section lists installing from Community plugins first, with manual installation from GitHub Releases as a fallback. `examples/` itself is the example Obsidian vault used for the screenshots and manual testing (Markdown notes only — keep `.obsidian/`, `.DS_Store` and other non-note files out of it); it covers all built-in markers, multiple top-level and nested folders, tags, a long note and content-region edge cases, and must keep working when presets change.
- **Roadmap:** `ROADMAP.md` (in Chinese) tracks prioritized feature ideas, known improvements and the suggested implementation order. Update the relevant item's status when work lands, and move released behaviour into README/AGENTS as it becomes user-facing.
- **Marker Tree (`src/view/marker-tree-view.ts`):** the toolbar filter input (`.marker-tree-filter-input`, clear `.marker-tree-filter-clear`, `Esc` also clears) narrows the current note's markers by marker type name or any keyword through the pure `filterMarkerTree()` in `src/core/tree-filter.ts`; the query lives only in the view (never persisted, never writes `settings.items` or `treeTypeOrder`), shows `matched/total` in the header count, drops groups with no matches, and shows `tree.filterNoMatches` when nothing matches. While a filter is active the view uses a temporary `filterExpansion = new MarkerTreeExpansionState(true)` so matching headings start expanded and collapse/expand choices during filtering stay separate from normal expansion; clearing the filter restores the full list with the user's prior expansion state, and realtime refreshes rescan then reapply the filter. Type-mode rows are split into a focusable toggle button (`.marker-tree-type-toggle`, `aria-expanded`), a `grip-vertical` drag handle (`.marker-tree-drag-handle`) and a **⋮** reorder menu button (`.marker-tree-type-more`). Reordering must work with mouse, touch (Pointer Events on the handle, `touch-action: none`, threshold before drag starts, edge auto-scroll, `Esc`/`pointercancel`/blur cancels) and keyboard/menu (`Alt+↑`/`Alt+↓`, Menu items Move up / Move down / Move to top / Move to bottom) — never rely on HTML5 `draggable`/`dragstart` because the plugin is `isDesktopOnly: false`. `settings.treeTypeOrder` always stores the full order (including types absent from the current note): use `mergeTypeOrder` when rendering and `reorderVisibleTypeKeys` to apply a visible reorder, moving only the existing group DOM nodes (`.marker-tree-type-group`) in place so scroll position and focus survive. Refresh requests during an active drag are deferred (`_pendingRefresh`) instead of rebuilding the list.
- **Marker Tree incremental rendering & state (`src/core/tree-model.ts`, `src/core/tree-diff.ts`, `src/view/marker-tree-renderer.ts`, `src/core/ui-state.ts`):** `buildNoteTreeModel()` / `buildVaultTreeModel()` are pure and produce keyed `MarkerTreeViewModel` nodes (`root`, `heading`/`type`/`vault-file` groups, items with stable keys and content signatures). `MarkerTreeRenderer` reconciles each container with `planKeyedUpdate()` (`remove`/`create`/`update`/`reuse` + desired order), reusing DOM nodes when key and signature are unchanged and moving nodes only when order differs; it captures `listEl.scrollTop` and the focused `[data-focus-key]` element before rendering and restores both afterwards, keeps the clicked item highlighted via `.is-current` (`activeItemKey`), and maintains `getTypeGroupEls()` / `getTypeGroupsContainer()` so the existing `applyTypeOrder()` drag/menu reorder keeps moving the rendered nodes in place. `MarkerTreeExpansionStore` keeps a separate `MarkerTreeExpansionState` per note path in memory with an LRU cap (`DEFAULT_EXPANSION_STORE_LIMIT = 100`; root/headings/collapsed types survive note switches, least-recently-used notes are evicted; never written to `data.json`); filtered note views still use a temporary `filterExpansion = new MarkerTreeExpansionState(true)` (headings expanded by default). Vault file groups default expanded via `new MarkerTreeExpansionState(true)` keyed by file path with a temporary `vaultFilterExpansion` while filters are active. `renderNoteTree()` caches the last note scan (`_lastScan`) by path, text and matcher identity so toggles/filters do not rescan 5000-line notes.
- **Vault scope (`src/core/vault-index.ts`, `src/core/vault-index-lifecycle.ts`, `src/view/vault-marker-indexer.ts`, `src/view/vault-index-manager.ts`):** the sidebar's `Note / Vault` scope switch (`.marker-tree-scope-switch`) opens the vault-wide index; note scope keeps the heading/type group toggle, while vault scope hides that toggle, shows the type/folder/tag selects (`.marker-tree-vault-filters`, `.marker-tree-vault-select`) and searches with `tree.vaultFilterPlaceholder`. `VaultIndexManager` is a plugin-owned shared service (`plugin.vaultIndexes`): nothing is allocated at plugin load or while only Note scope is used; the first view entering Vault scope creates `VaultMarkerIndexer` (`ensureIndexer()`), which is then shared by every Marker Tree view with progress broadcast through `subscribeProgress()` (late subscribers receive the current scan state). The indexer survives view closes and keeps its cache dirty from plugin-level vault/metadata/editor listeners; after the last Marker Tree view detaches (`detachView()`), an in-flight scan is cancelled and `VaultIndexLifecycle` (pure, in `src/core/vault-index-lifecycle.ts`) releases the indexer, clears its cache, and unregisters its listeners after `VAULT_INDEX_IDLE_TIMEOUT_MS` = 30 minutes unless a view attaches again sooner; switching to Note releases that view's scan request (`releaseVault()`) without disposing the cache while another view is open, and plugin `onunload()` disposes immediately. `VaultMarkerIndexer` scans on demand (never at plugin load or while closed; note scope does no vault reads), snapshots open `MarkdownView.getViewData()` buffers once per read pass (lazily on the first actual file read; first string view per path wins) so unsaved edits match note scope without enumerating leaves per file, reads remaining notes through `vault.cachedRead()`, collects tags with `getAllTags(metadataCache.getFileCache(file))` normalized without `#`, and yields to the UI thread via `window.setTimeout(0)` after ~8ms slices, reporting `onProgress(done,total,finished)`. `VaultScanCache` stores `{ path, compiled, scan, tags }` per path. Work is split into a cold reconciliation pass and a hot dirty-path pass. The cold pass runs only on first use, after a matcher change (`runtime.compiled`), `refresh(true)`, `clear()`, or when a structural event changes `structureRevision` while a reconciliation snapshot is in flight: it calls `getMarkdownFiles()`, sorts vault paths, runs `planVaultRescan()`, removes vanished entries, scans missing or matcher-stale notes in time slices with `onProgress`, revalidates queued dirty cached entries through `revalidatePaths()`, and marks the cache complete with `reconciledCompiled = compiled`. Once reconciled, `ensureIndexed()` never enumerates or sorts the vault: queued content paths (`editor-change`, vault `modify`/`create`, debounced 250ms through the manager only while a view is in Vault scope; no timer when closed/Note) go through `flushDirty()`, which resolves each path with `vault.getAbstractFileByPath()` instead of `getMarkdownFiles()`, drops vanished entries, scans newly created notes silently, and otherwise reads and rescans a cached edited note alone; results are compared with `vaultScansEqual()` (markers, headings, line/column positions, summary text) and the cache is replaced plus `onDataChanged()` emitted only when the marker result actually differs. Unrelated edits leave the cache and view untouched and never show progress; fast-path dirty flushes report no scanning progress. `metadataCache` events never rescan markers: `changed` calls `syncTagsForPath()` and `resolved` calls `syncPendingTags()` (only notes scanned before their metadata existed), updating tags in place via `VaultScanCache.updateTags()` and notifying only when a marker-bearing note's visible tags changed. Vault `delete` removes the entry without rescanning and notifies only when it had markers; `rename` moves the cached entry (and queued dirty/pending tag state, including an in-flight revalidation whose old path is renamed mid-read) to the new path without rescanning; `onFileCreated`/`removePath` keep `vaultFileCount` current, and structural events apply incrementally while idle (a structural change during a cold pass discards that snapshot and retries reconciliation). Views subscribe to `subscribeDataChange()` and re-render only on real cache changes; `active-leaf-change`/`file-open` and content events no longer trigger a vault render by themselves. Leaving vault scope calls `cancel()` without dropping dirty paths; cancelling before a cold pass completes leaves `reconciledCompiled` unset so the next call resumes through the cold planner without rescanning already-cached notes; the refresh button calls `refresh(true)` to clear and rescan. `filterVaultEntries()` combines criteria with AND (query matches marker fields, the cleaned `summary` and file path/basename; `typeKey` is `markerTypeKey()`; `folder` matches that folder and all of its descendants (empty/null means all folders); `tag` matches normalized tags); `collectVaultFacets()` derives type, tag and top-level folder options from cached notes that contain markers (nested folders collapse to their first path segment; tags come from `getAllTags(metadataCache.getFileCache(file))` normalized without `#`); the folder/tag selects hide while they have no options, and the folder filter matches the chosen first-level folder plus all descendants; results are sorted by path, grouped by file, and paged with `VAULT_PAGE_FILES = 25` + **Show more** (`tree.showMore`). Clicking a vault item reuses an open `MarkdownView` leaf for that path or opens the file via `getLeaf(false).openFile()`, then calls `plugin.revealInEditor()` (which clamps line/ch to editor bounds). Vault scan progress never rebuilds the list every tick: `handleVaultProgress()` only coalesces the count text (`tree.scanning`) through a 60ms status timer (ignoring events outside Vault scope), and `renderVaultFromCache()` runs once on `finished` (when `total > 0`) or on explicit user actions / data changes. `VaultScanCache` keeps entries ordered by path incrementally (binary-search insert/replace/remove), normalizes tags once when entries enter the cache (`canonicalEntry()`), and returns a cached read-only snapshot (`sortedEntries()`) that is invalidated only on cache mutation; `filterVaultEntries()` and `collectVaultFacets()` therefore never re-sort or re-normalize cached entries. The view memoizes `facets` and `allTotal` per entries snapshot + compiled matcher, resets vault scan state when switching scopes / closing, and the manager clears stored progress on cancel/clear/detach so a later subscriber never replays stale scanning state. Scope, filters, page size, expansion and cache are all in-memory; no settings schema or `data.json` changes were added.
- **In-note navigation, insert & wrap (`src/core/marker-commands.ts`, `src/editor/marker-commands.ts`, `src/editor/marker-action-modal.ts`):** commands registered in `registerMarkerCommands()` (called from `onload`): `jump-to-next-marker`, `jump-to-previous-marker`, `insert-marker`, `wrap-selection-as-marker`; no default hotkeys (users bind their own). Navigation scans the current editor value with `collectMarkersFromText()` + `flattenMarkerScan()` and picks the strictly next/previous occurrence via `findAdjacentMarker()` (wraps around; `view.getMode() === 'preview'` uses the rendered `.cc-reading-marker` spans added by `decorateReadingView()`, skipping `.markdown-embed`, and remembers the last target per `MarkdownView` in a `WeakMap`). Every edit is computed as plain text range edits in `src/core/marker-commands.ts` (`planMarkerInsertion` / `planMarkerWrap` / `buildMarkerInsertion` / `buildMarkerWrap`), applied with `editor.replaceRange()` from the caret offset descending (native undo works; no `setValue`) and followed by `editor.setSelections()` with mapped anchor/head positions (`setValue` would reset history — never use it). Insert adds a trailing space unless the caret already sits before whitespace/tab, which is reused; wrap prefixes `TODO: ` (omitting the added space before selected whitespace) and keeps the wrapped content selected with the original direction, including multi-cursor and multi-line selections. The modal lists configured enabled keywords from `runtime.compiled.entries` with color swatches plus a free-text keyword input (Enter submits, inline `.cc-modal-error` on empty); selecting single-line text prefills the insert keyword. The `editor-menu` event adds `.setTitle(t('menu.wrapAsMarker'))` **Wrap as marker…** (disabled with no selection) and **Insert marker…** (separate from the longer command names). Commands that need an editor are unavailable in Reading view; navigation works in all modes.
- **Settings persistence & refresh granularity (`src/core/debounced-save.ts`, `src/main.ts`, `src/settings/markers/controller.ts`, `src/view/marker-tree-view.ts`):** `DebouncedSaver` (250ms, unit-tested in `tests/debounced-save.test.ts`) coalesces setting writes and serializes flushes in call order; a failed write never blocks later writes, and `flush()` without pending changes (or `force`) does not write. Marker configuration changes (`items`, preset reset/import/edit/delete/reorder) go through `plugin.scheduleRefresh()`, which schedules both the debounced save and the 150ms highlight refresh (`refreshHighlights()` rebuilds the matcher, refreshes Marker Tree views, dispatches editor `refreshEffect` and rerenders Reading views without saving). Pure tree view preferences (`treeMode`, `treeTypeOrder`, `treeDismissed`) only call `plugin.scheduleSettingsSave()` and refresh the local tree as needed; they never rebuild the matcher or refresh highlights. `loadSettings()` legacy-schema migrations still write immediately via `flushSettingsSave(true)`. Pending settings are flushed on `MarkerSettingsController.hide()` (settings tab closed), plugin `onunload()`, and workspace `quit` via a direct best-effort `flushSettingsSave()` call that is NOT handed to Obsidian's `Tasks` (`tasks.addPromise` would make every exit wait and show the "Saving..." bar); failures are logged instead of leaving unhandled rejections.
- **Settings UI conventions:** All visible strings go through `t()`. English button labels use Title Case for content words (`Add Marker`, `Reset to Defaults`, `Edit Presets`, `Export Config`, `Import Config`, `Copy JSON`, `Download File`, `Add Colon`, `Custom Color…`); other settings copy uses sentence case. Settings sections keep their action buttons (`Add Marker` in Custom markers, `Reset to Defaults`/`Edit Presets` in Built-in presets) inside the section header rather than in a separate actions group. Settings code is split under `src/settings/`: `tab.ts` is a thin `PluginSettingTab` shell; `markers/controller.ts` owns state and actions (drafts, collapse state, undo/reset, legacy rendering); `markers/sections.ts` renders section shells and the legacy page; `markers/editor.ts` renders a marker card; `markers/drag.ts` handles pointer and touch card reordering; `markers/definitions.ts` builds Obsidian 1.13+ declarative definitions (header, section headers with their action buttons, one searchable `render` definition per marker); `search.ts` builds bilingual search aliases; `controls/` holds the color popover and number stepper; `modals.ts` holds `ConfirmModal` and `showUndoNotice`. All markers are edited through draft state: new custom markers open in edit mode at the top of the list, saved custom cards are read-only until Edit is clicked, and built-in presets require Edit Presets to unlock their per-card Edit buttons. Changes are only persisted on Save. Saved custom marker cards have a `grip-vertical` drag handle (`.cc-card-drag-handle`) and can be reordered via drag and drop; `moveCustomMarker` in `src/core/order.ts` reshuffles only custom slots in `settings.items` while leaving preset slots untouched. The enable switch sits between Edit and delete and always applies immediately when the card is read-only (while editing it changes the draft until Save). Marker names and keywords are edited inline: names must be non-empty and unique across all markers; keywords are chips with add/remove controls and must be non-empty, unique within the marker, and unique across all markers (presets included); per-keyword missing-symbol warnings can be dismissed into `ignoredKeywordWarnings`. Renaming a marker updates `treeTypeOrder` via `replaceTreeTypeKey`. See `validateMarkerName`, `validateMarkerKeywords`, and `validateMarkerKeyword` in `src/core/keyword.ts`. On Obsidian 1.13+ the tab returns declarative `getSettingDefinitions()` (search indexes each action and marker; `update()` refreshes definitions after state changes); on 1.7.2–1.12 it falls back to imperative `display()` rendering with the same components. When saved presets differ from the bundled defaults (`presetsDifferFromDefaults()` / `shouldShowPresetUpdateNotice()` in `src/core/presets.ts`), `renderHeaderContent()` shows a dismissible one-time `.cc-preset-notice` with Reset to Defaults and Dismiss actions; dismissing stores `defaultPresetSignature()` in `settings.presetNoticeSignature` and never modifies markers. `requireApiVersion()` must guard newer APIs (`getLanguage` 1.8.7+, `SettingTab.update` 1.13+) because `minAppVersion` is 1.7.2. `renderHeaderContent()` also renders the Export Config / Import Config toolbar buttons (`.cc-settings-tools`); the overview definition search aliases include export/import terms. Marker cards render the **Case sensitive** checkbox beside the Match rule label (`.cc-field-label-row`; `.cc-case-option` is hidden via `.is-hidden` whenever `keywordsHaveLetterCase(keywords)` is false, e.g. Chinese-only keywords, and keyword add/remove/colon updates sync it live, clearing the draft's `caseSensitive` while hidden). It is bound to the draft's `caseSensitive` and disabled with the rest of the grid when the marker is off or locked. The label row keeps the three second-row selects vertically aligned, and the **Also match inside** field puts its label and checkboxes on one compact line (`.cc-regions-field` row layout). The settings page includes a **Match tester** panel (`markers/match-tester.ts`; rendered by the `match-tester` declarative definition after the overview and after the header in the legacy fallback): its textarea is bound to `controller.matchTesterText` (kept across rerenders while results update locally on every keystroke), and results come from `testMatcher()` in `src/core/match-tester.ts` — hits with line/column, marker, keyword and 1-based priority, region-filtered like the editor, plus duplicate-keyword conflicts (`collectKeywordConflicts()`) and lower-priority overlapping matches shadowed by a higher-priority keyword. `controller.scheduleRefresh()` calls `refreshMatchTester()` so read-only enable toggles refresh the preview in place; the tester never writes settings. Exclusion rules live in `settings.exclusions.rules` (`src/core/exclusions.ts`, each rule `{ target: 'folder' | 'file', pattern, mode }`): folder rules match vault-relative folder paths plus descendants and regex-match each ancestor folder; file rules regex-match `path`, `name` and `basename` (with a `*` glob fallback for patterns like `arxiv_papers_*_(html|rss)`). The compiled runtime (`plugin.exclusionRuntime`, rebuilt in `refreshHighlights()`) is checked by the editor extension (path resolved via `findMarkdownPathForEditor`), Reading view post-processor (`ctx.sourcePath`), marker navigation commands, and Marker Tree Note scope (`excludedNote` empty state); the vault indexer skips statistics-excluded paths (never caches them), reconciles incrementally when the rules change and handles renames crossing the exclusion boundary. Settings pages may render inside a popout window: component-level listeners and timers must target the element's `ownerDocument` / `ownerDocument.defaultView` (see `resolveOwnerWindow` / `collectPopoverListenDocuments` in `src/core/ui-state.ts`), never the global `document`/`window`; `MarkerSettingsController.dispose()` (called before every rerender, on `renderLegacy()`, and in `hide()`) clears the tracked focus timer, cancels an active custom-card drag, closes the color popover and runs page disposers registered through `addPageDisposer()` (e.g. `NumberStepperController.dispose()`).
- **Destructive actions:** deleting a marker (custom, preset or unsaved draft) opens `ConfirmModal` first, then shows a themed 5-second `Notice` with an Undo button (`showUndoNotice` in `src/settings/modals.ts`, cancel focused by default); Reset to Defaults also uses `ConfirmModal` with `details` rows built from `previewBuiltinPresetReset()` (`src/core/presets.ts`) listing overwritten/removed presets, restored presets, keywords dropped due to custom markers, skipped presets and kept custom markers; `resetBuiltinPresets()` and the preview share `planBuiltinPresetReset()` so the shown impact always matches the applied result. The Notice element gets the `cc-notice` class so its background follows the active light/dark theme.
- **Configuration import / export (`src/core/config-transfer.ts`):** `serializeConfig()` writes `{ format: 'marker-highlighter-config', version: 1, exportedAt, customMarkers, presets }` using normalized `MarkerItem` entries (including `caseSensitive`, which `configSignature()` compares so changing it shows up as an overwritten marker) (`preset: false` in `customMarkers`, `preset: true` in `presets`). `parseConfigExport()` validates JSON, format, version and entries, returns `{ ok: false, reason }` (`json` / `format` / `version` / `entries`) instead of throwing, and fills defaults for omitted optional style fields; invalid files never modify settings. Only `CONFIG_VERSION` 1 is accepted (unsupported versions report the found version); bump the constant for breaking format changes. `planConfigImport()` resolves conflicts and computes the preview in one pass so the confirmation cannot drift from the applied result: custom markers claim keywords before presets, earlier markers win case-insensitively, later conflicting keywords are dropped and a marker left with no keywords is skipped (its ignored-warning entries are pruned); duplicate marker names get ` (2)`, ` (3)` suffixes in resulting order (presets then custom markers). The imported list replaces all current markers, and the preview reports added / overwritten (field-by-field signature differs) / removed markers, renames, dropped keywords, skipped markers and custom/preset order changes; identical imports show a Notice and open no modal. `ExportConfigModal` (in `src/settings/modals.ts`) offers Copy JSON (clipboard with manual-copy fallback) and Download File (`marker-highlighter-config-YYYY-MM-DD.json`). `ImportConfigModal` accepts pasted JSON or a picked file (`.cc-import-input`, which fills the textarea and submits immediately); validation errors render inline via `.cc-modal-error` without closing the dialog, while a valid import with changes closes it and opens the `ConfirmModal`. Importing requires confirmation, then clears drafts and pending draft, locks presets again, stores `defaultPresetSignature()` in `presetNoticeSignature` (so an old saved preset set never triggers the preset-update notice after import), schedules a refresh and rerenders. No released export format predates version 1, so do not add earlier-version compatibility shims.
- **Compatibility policy:** only released tags (`1.14.2` and earlier) need data compatibility. Keep the minimal legacy field conversion in `normalizeItem` (`keyword` → `keywords`, `ignoreKeywordWarning` → `ignoredKeywordWarnings`, derive missing `name`); do not add automatic preset-list migration, preset seed versions, or legacy `treeTypeOrder` key mapping. Users switch to updated presets with `Reset to Defaults`. Do not add migration or normalization shims for intermediate values introduced in uncommitted, unreleased work; rename or remove them freely until a release ships.
- **Vault safety:** plugin development here must not modify the user's Obsidian vault; the user copies build artifacts manually after verification.
