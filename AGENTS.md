# Obsidian community plugin

## Commands

Node.js 24.24.0 (`.node-version`, fnm), pnpm 12, esbuild, `obsidian` types.

```bash
pnpm install             # install dependencies
pnpm run dev             # rebuild main.js on change
pnpm run build           # type-check and production bundle
pnpm test                # Vitest unit tests
pnpm run lint            # ESLint + Obsidian CSS lint guard
pnpm run release:check   # full pre-release review gate
```

- Run `pnpm run build && pnpm test && pnpm run lint` before every commit; `pnpm run release:check` before every release (0 failed required).
- DOM-only behaviours follow `tests/manual-checklist.md`.

## Hard rules (project-specific)

- ❌ Never use npm/yarn — pnpm only (`packageManager` pinned; `pnpm-workspace.yaml` allows esbuild's build script).
- ❌ Never commit build artifacts (`main.js`, `node_modules/`). Release artifacts at plugin folder root.
- ❌ Never use `!important`; never use CSS features flagged by Obsidian CSS lint (`clip-path`, `:has()`, container queries, `multicolumn`/`column-gap`, `oklch()`, modern viewport units); never add `stylelint-disable` — fix the CSS. `color-mix()` is allowed.
- ❌ Never rely on `minAppVersion` to silence CSS lint. If Obsidian reports a CSS warning, add the feature to `scripts/check-css.mjs` **and** replace the usage.
- ✅ Run `pnpm run lint`: ESLint (`eslint-plugin-obsidianmd`) + `scripts/check-css.mjs` (project token rules) + `scripts/obsidian-css-lint.mjs` (official `stylelint-config-obsidianmd`, Electron 28 baseline).
- ✅ Before every release run `pnpm run release:check` — enforces the 7 Obsidian review categories; rules in `docs/release-checklist.md`. INFO (e.g. version already tagged) → bump first.
- ✅ Version bump: `package.json`, `manifest.json`, `versions.json`; tag must equal `manifest.json` version, **no leading `v`**; `release.yml` creates a draft Release; Publish is manual.
- ✅ Keep `manifest.json` id/name stable; `minAppVersion` accurate; `isDesktopOnly` accurate.
- ✅ Add user-facing UI text to both `src/i18n/en.ts` and `src/i18n/zh.ts` via `t()`; `zh` is typed so missing keys fail the build; add `search.*` alias when searchable.
- ✅ Use `this.registerEvent` / `registerDomEvent` / `registerInterval` / `registerEditorExtension` / `registerMarkdownPostProcessor`; clear hand-managed timers in `onunload`.
- ✅ Popout windows: resolve `ownerDocument` / `ownerDocument.defaultView` from the element — never global `document`/`window` for listeners or timers.
- ✅ Commands: stable IDs (never rename after release); settings: defaults + validation, persisted via `loadData`/`saveData`; settings writes are debounced (`DebouncedSaver`) and flushed on settings-tab close, `onunload`, and `quit` (direct flush — **never `tasks.addPromise`**, it shows the "Saving..." bar every exit).
- ✅ Mobile (`isDesktopOnly: false`): Pointer Events + keyboard alternatives (never HTML5 `draggable`), ≥44px targets, aria labels.
- ✅ Offline/privacy: no network, no telemetry, no external runtime, no auto-updater; read only needed vault files; never modify the user's vault — the user copies build artifacts manually.
- ✅ Non-destructive: highlights are display-only; edits go through editor transactions to keep the undo stack.
- ✅ Performance: lazy init, no vault-wide work in `onload`, debounce/throttle file events, yield to UI thread in long loops (`window.setTimeout(0)` slices).
- ✅ Settings pages may render in popouts; `MarkerSettingsController.dispose()` runs before every rerender / legacy render / hide.
- ✅ Compatibility: convert only fields from **released** schemas (1.14.x); no migration for unreleased shapes.

## Project map (details: `docs/architecture.md`)

- `src/main.ts` — lifecycle only; `src/core/` pure logic; `src/editor/` CodeMirror + Reading view; `src/settings/` settings tab; `src/view/` Marker Tree.
- `src/core/regions.ts` — single source of truth for Markdown regions (`text`, `frontmatter`, `codeBlock`, `inlineCode`, `comment`, `math`).
- `src/core/keyword.ts` — `buildMatcher()` (priority, `entry.visual`, `suppressWithBang`) and `scanMatcherMatches()` (shared scanner for editor, Reading view, Marker Tree, match tester, navigation).
- `src/core/exclusions.ts` — `{ target: 'folder' | 'file', pattern, mode }` rules; inline `!` suppression (`suppressWithBang`, default on) filters in the shared scanner.
- `src/core/vault-index.ts` + `src/view/vault-marker-indexer.ts` — on-demand incremental vault index; `VaultIndexManager` shared, released 30 min after last view.
- `src/settings/markers/` — `tab.ts` shell, `controller.ts`, `sections.ts`, `editor.ts`, `match-tester.ts`, `drag.ts`, `definitions.ts`, `exclusions.ts`, `search.ts`, `controls/`, `modals.ts`.
- `src/core/debounced-save.ts` — 250ms debounce, serialized flushes, failed write never blocks later writes.

## Docs pointers

- `docs/architecture.md` — project-specific architecture conventions (read before changing engines/views/settings).
- `docs/release-checklist.md` — 7-category release review rules & manual steps.
- `tests/manual-checklist.md` — reproducible manual verification checklist.
- `README.md` / `README.zh-CN.md` — user docs, must stay in sync.
- `ROADMAP.md` — remaining work (Chinese); update when items land.

## Agent do/don't

✅ Do: stable command IDs; defaults + validation in settings; idempotent init; `this.register*` cleanup; sync `README.md` / `README.zh-CN.md` when user-facing behaviour changes.

❌ Don't: network calls without a user-facing need; features needing cloud services without opt-in; store/transmit vault contents; obfuscated/dynamic code; `!important`.
