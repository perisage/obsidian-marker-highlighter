# Obsidian community plugin

## Project overview

- Target: Obsidian Community Plugin (TypeScript → bundled JavaScript).
- Entry point: `src/main.ts` compiled to `main.js` and loaded by Obsidian.
- Required release artifacts: `main.js`, `manifest.json`, and optional `styles.css`.

## Environment & tooling

Node.js `24.24.0` (fnm-managed; pinned in `.node-version`), **pnpm 12** (`packageManager` pinned; `pnpm-workspace.yaml` allows esbuild's build script) and **esbuild**. Types come from the `obsidian` package.

```bash
pnpm install             # install dependencies
pnpm run dev             # rebuild main.js on change
pnpm run build           # type-check and production bundle
pnpm test                # Vitest unit tests
pnpm run lint            # ESLint + Obsidian CSS lint guard
pnpm run release:check   # full pre-release review gate
```

- `tests/interactions.test.ts` covers the pure interaction helpers (`order.ts`, `marker-draft.ts`, `ui-state.ts`).
- DOM-only behaviors (color popover placement, pointer/touch dragging, Marker Tree focus handling, navigation/insert/wrap dialogs, Reading view marker spans) follow `tests/manual-checklist.md`.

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
- **UI language (i18n):** all user-facing UI text lives in `src/i18n/en.ts` and `src/i18n/zh.ts` and is read via `t(key, params?)` from `src/i18n/index.ts`. `en` is the key source of truth; `zh` is typed `Record<MessageKey, string>` so missing keys fail the build. Add both languages together, plus a `search.*` alias when the copy is searchable.
- **License:** the plugin is licensed under **Apache-2.0** (keep `LICENSE` and `package.json`'s `license` field). The build/eslint/workflow scaffolding comes from the official Obsidian sample plugin (0BSD), which is compatible; do not replace the project LICENSE with 0BSD.
- **Do not commit `main.js`:** it is generated by esbuild and ignored by git. Releases are created from tags via `.github/workflows/release.yml`.
- **Settings data (`data.json`):** `items` (markers with unique `name`, `keywords` array, `preset`, `enabled`, `ignoredKeywordWarnings` lowercase keyword list, style/color/radius fields, `scope`, `matchMode`, `caseSensitive`, `indicator`, `matchRegions` array of opt-in regions `codeBlock`/`inlineCode`, default `[]`), `treeDismissed`, `treeMode` (`heading`/`type`), `treeTypeOrder`, `presetNoticeSignature`, `exclusions`, `suppressWithBang` (default `true`). Load with safe defaults/normalizers (`normalizeItem`, `normalizeExclusions`); `frontmatter`/comments are never highlightable.
- **Keyword matching:** keywords are matched literally (trimmed) as configured; presets include the trailing colon. Matching is case-insensitive by default; each marker's `caseSensitive` opts into exact letter-case matching (cleared when no keyword has cased letters via `keywordsHaveLetterCase`). `buildMatcher()` assigns every enabled keyword a unique priority (longer keywords first, then config order) and precomputes `entry.visual`; `scanMatcherMatches()` is the shared scanner (regex reuse, `lastIndex` reset, `!` inline suppression), used by editor/Reading view/Marker Tree/match tester/navigation.

- **Content regions (single source of truth):** `src/core/regions.ts` is the only place that decides which Markdown regions are highlightable (`analyzeMarkdownLines`/`analyzeMarkdownRegions`: `text`, `frontmatter`, `codeBlock`, plus `inlineCode`/`comment`/`math` spans). The editor's `RegionAnalysisCache` adds block-level incremental analysis on top of the shared `advanceLine()` state machine; unclosed frontmatter falls back to a full scan. Reading view link text is treated as text.
- **Tests:** pure core logic under `tests/` (`core.test.ts`, `interactions.test.ts`, `config-transfer.test.ts`, `match-tester.test.ts`, `marker-commands.test.ts`, `vault-index*.test.ts`, `vault-marker-indexer.test.ts`, `tree-model.test.ts`, `exclusions.test.ts`, `debounced-save.test.ts`, `editor-regions.test.ts`, `performance.test.ts`, `css-lint.test.ts`, `obsidian-css-lint.test.ts`, `i18n.test.ts`). Run `pnpm run release:check` before any release.

- **User docs:** `README.md` and `README.zh-CN.md` are short, user-facing introductions and must stay in sync (language links at the top of each). Do not put migration history or release-process notes in them; keep development details in this file.
- **Docs assets & example vault:** screenshots live in `docs/assets/` and are embedded in both READMEs (update captions in both languages if they change). `examples/` is the example Obsidian vault used for the screenshots and manual testing (Markdown notes only — no `.obsidian/`, `.DS_Store`).
- **Roadmap:** `ROADMAP.md` (in Chinese) tracks prioritized feature ideas, known improvements and the suggested implementation order. Update the relevant item's status when work lands, and move released behaviour into README/AGENTS as it becomes user-facing.
- **Marker Tree (`src/view/marker-tree-view.ts`):** the toolbar filter (`.marker-tree-filter-input`, clear `.marker-tree-filter-clear`, `Esc` clears) narrows the current note's markers by type name or keyword via pure `filterMarkerTree()`; query lives in the view only; while active it uses a temporary `filterExpansion`, cleared to restore prior expansion. Type rows expose toggle button, drag handle and **⋮** menu; reordering works with mouse/touch (Pointer Events, `touch-action: none`, threshold, edge auto-scroll, `Esc`/`pointercancel`/blur cancels) and keyboard (`Alt+↑/↓`) — never HTML5 `draggable`. `settings.treeTypeOrder` always stores the full order; move existing DOM nodes in place to keep scroll/focus; defer refreshes during a drag (`_pendingRefresh`).
- **Marker Tree incremental rendering & state (`src/core/tree-model.ts`, `src/core/tree-diff.ts`, `src/view/marker-tree-renderer.ts`, `src/core/ui-state.ts`):** `buildNoteTreeModel()`/`buildVaultTreeModel()` produce keyed view models; `MarkerTreeRenderer` reconciles with `planKeyedUpdate()` (remove/create/update/reuse), reuses unchanged DOM nodes, preserves scroll and focused `[data-focus-key]`, keeps `.is-current` highlight, and keeps type-group nodes in place for `applyTypeOrder()`. `MarkerTreeExpansionStore` keeps per-note expansion in memory with LRU cap (`DEFAULT_EXPANSION_STORE_LIMIT = 100`, never persisted); `renderNoteTree()` caches the last note scan (`_lastScan`) by path/text/matcher identity.

- **Vault scope (`src/core/vault-index.ts`, `src/core/vault-index-lifecycle.ts`, `src/view/vault-marker-indexer.ts`, `src/view/vault-index-manager.ts`):** `VaultIndexManager` is a plugin-owned shared service created on first Vault scope use; `VaultMarkerIndexer` scans on demand, yields via `window.setTimeout(0)` slices, snapshots open `MarkdownView.getViewData()` once per read pass, reads remaining notes via `vault.cachedRead()`, and tags via `getAllTags()`. Cache is `{ path, compiled, scan, tags }` per path. Cold pass (first use / matcher change / `refresh(true)` / structural change mid-pass) runs `planVaultRescan()`; hot path (`flushDirty()` after content events) resolves only changed paths with `getAbstractFileByPath()`, rescans the note, compares via `vaultScansEqual()` and notifies only on real marker changes. `metadataCache` changes sync tags only; delete/rename update the cache without rescanning. Excluded-from-statistics paths are never cached; exclusion-rule changes reconcile incrementally. Vault scan progress only coalesces the count text (60ms) and renders the list once on finish. `filterVaultEntries()` ANDs query/type/folder/tag; `collectVaultFacets()` derives options; results are path-sorted, grouped by file and paged (`VAULT_PAGE_FILES = 25`, **Show more**). `VaultScanCache` keeps path order incrementally, normalizes tags once, and returns a read-only snapshot; view memoizes facets/allTotal per snapshot+matcher; indexer is released 30 min after the last view closes.
- **In-note navigation, insert & wrap (`src/core/marker-commands.ts`, `src/editor/marker-commands.ts`, `src/editor/marker-action-modal.ts`):** commands from `registerMarkerCommands()`: `jump-to-next-marker`, `jump-to-previous-marker`, `insert-marker`, `wrap-selection-as-marker` (command palette + context menu); honours exclusions and regions via `collectMarkersFromText`; edits use range replacements to preserve the native undo stack.

- **Settings persistence & refresh granularity (`src/core/debounced-save.ts`, `src/main.ts`, `src/settings/markers/controller.ts`, `src/view/marker-tree-view.ts`):** `DebouncedSaver` (250ms, serialized flushes, immune to a failed write) persists settings; `flush()` without pending changes is a no-op; flushed on settings-tab close (`hide()`), plugin `onunload()` and workspace `quit` (a best-effort direct flush — never `tasks.addPromise`, which would show the "Saving..." bar every exit). `scheduleRefresh()` rebuilds the matcher and refreshes the three views; pure tree prefs (`treeMode`, `treeTypeOrder`, `treeDismissed`) only save and refresh the tree locally.
- **Settings UI conventions:** all visible strings go through `t()`. English button labels use Title Case (`Add Marker`, `Reset to Defaults`, `Edit Presets`, `Export Config`, `Import Config`, `Copy JSON`, `Download File`, `Add Colon`, `Custom Color…`); other copy uses sentence case. Section action buttons stay in their section header. Settings are split under `src/settings/` (`tab.ts` shell, `markers/controller.ts`, `sections.ts`, `editor.ts`, `match-tester.ts`, `drag.ts`, `definitions.ts`, `exclusions.ts`, `search.ts`, `controls/`, `modals.ts`). Settings pages may render in a popout: listeners/timers target the element's `ownerDocument`/`defaultView`, never global `document`/`window`; `MarkerSettingsController.dispose()` runs before rerender/legacy/hide.

- Exclusion rules live in `settings.exclusions.rules` (`src/core/exclusions.ts`, each rule `{ target: 'folder' | 'file', pattern, mode }`): folder rules match vault-relative folder paths plus descendants and regex-match each ancestor folder; file rules regex-match `path`, `name` and `basename` (with a `*` glob fallback for patterns like `arxiv_papers_*_(html|rss)`). The compiled runtime (`plugin.exclusionRuntime`, rebuilt in `refreshHighlights()`) is checked by the editor extension (path resolved via `findMarkdownPathForEditor`), Reading view post-processor (`ctx.sourcePath`), marker navigation commands, and Marker Tree Note scope (`excludedNote` empty state); the vault indexer skips statistics-excluded paths (never caches them), reconciles incrementally when the rules change and handles renames crossing the exclusion boundary. Settings pages may render inside a popout window: component-level listeners and timers must target the element's `ownerDocument` / `ownerDocument.defaultView` (see `resolveOwnerWindow` / `collectPopoverListenDocuments` in `src/core/ui-state.ts`), never the global `document`/`window`; `MarkerSettingsController.dispose()` (called before every rerender, on `renderLegacy()`, and in `hide()`) clears the tracked focus timer, cancels an active custom-card drag, closes the color popover and runs page disposers registered through `addPageDisposer()` (e.g. `NumberStepperController.dispose()`).
- **Destructive actions:** deleting a marker (custom, preset or unsaved draft) opens `ConfirmModal` first, then shows a themed 5-second `Notice` with an Undo button (`showUndoNotice` in `src/settings/modals.ts`, cancel focused by default); Reset to Defaults also uses `ConfirmModal` with `details` rows built from `previewBuiltinPresetReset()` (`src/core/presets.ts`) listing overwritten/removed presets, restored presets, keywords dropped due to custom markers, skipped presets and kept custom markers; `resetBuiltinPresets()` and the preview share `planBuiltinPresetReset()` so the shown impact always matches the applied result. The Notice element gets the `cc-notice` class so its background follows the active light/dark theme.
- **Configuration import / export (`src/core/config-transfer.ts`):** `serializeConfig()` writes `{ format: 'marker-highlighter-config', version: 1, exportedAt, customMarkers, presets }`; `parseConfigExport()` validates; `planConfigImport()` previews added/overwritten/removed entries and handles duplicate names/keywords.
- **Compatibility policy:** only released tags (`1.14.2` and earlier) need data compatibility. Keep the minimal legacy field conversion in `normalizeItem` (`keyword` → `keywords`, `ignoreKeywordWarning` → `ignoredKeywordWarnings`, derive missing `name`); do not add automatic preset-list migration, preset seed versions, or legacy `treeTypeOrder` key mapping. Users switch to updated presets with `Reset to Defaults`. Do not add migration or normalization shims for intermediate values introduced in uncommitted, unreleased work; rename or remove them freely until a release ships.
- **Vault safety:** plugin development here must not modify the user's Obsidian vault; the user copies build artifacts manually after verification.
