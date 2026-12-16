# Marker Highlighter

An Obsidian plugin that highlights marker keywords such as `TODO:`, `FIXME:`, `WIP:`, `BUG:`, `Q&A:`, `NOTE:`, `REVIEW:`, `DEPRECATED:`, `PROGRESS:`, `WARN:`, `TEST:` (and any custom markers you add) with colored backgrounds, borders and style presets — **without changing the text of your notes**. All highlighting is purely a rendering decoration.

## Features

- **Keyword highlighting** in both Live Preview / Source mode and Reading view, without altering note content.
- **Configurable per marker:**
  - **Keyword** — matched **literally and case-insensitively** exactly as configured, with ASCII word-boundary protection on each edge that is a word character. Presets include the trailing colon in their keyword, so `TODO:` matches `TODO:`, `todo:`, `Todo:` (and not plain `todo`, `MYTODO:` or `TODO_LIST`); a full-width `TODO：` only matches if you configure a keyword ending with `：`. A custom keyword without a trailing colon or symbol (e.g. `TODO`) matches the standalone text `TODO` as configured — no colon is silently appended or implied. All case variants share the same marker color/style and group together in Marker Tree; marker items show the configured keyword so same-type badges keep a uniform size (hover shows the full original line).
  - **Style preset** — `Realistic` (soft glow, asymmetric corners), `Rounded`, `Pill`, `Square`.
  - **Corner radius** — editable in `px` for `Rounded` and `Pill`; disabled (fixed shape) for `Realistic` and `Square`.
  - **Background color** — color swatch that opens a popover with 40 built-in preset colors, shown as compact squares (8 per row) covering pastels, vivid hues and deep tones, plus a custom color picker.
  - **Border color & width** — 0–8 `px`; `0` hides the border.
  - **Numeric fields (corner radius, border width)** — type a value directly, or use the inline up/down stepper buttons: click or tap for ±1 px, press and hold to repeat quickly (repeat stops at the min/max limit and the button at a limit is disabled).
  - **Enable / disable switch** and **delete** per marker.
- **Settings panel** split into two clearly separated, **collapsible** sections (click a section header or its chevron to collapse or expand it):
  - **Custom markers** (top) — your own markers, always editable. The **Add marker** button is in this section's header; clicking it expands the section if needed, adds a new card directly below the header, scrolls the card into view and focuses its keyword field so the new marker is immediately visible for editing. If a keyword ends with a letter/number instead of a colon or other symbol, the card shows a warning that it will match that bare text in prose; the warning disappears as soon as a trailing `:` (or any other symbol, e.g. `!`) is added. Click **Add colon** to append `:`, or **Ignore** to keep the keyword as-is intentionally (the acknowledgement is saved per marker and reset if the keyword is edited again). Presets and custom entries never mix, even if a custom keyword reuses a preset name.
  - **Built-in presets** (below) — the eleven built-in markers. They are **locked by default**: each preset's enable/disable switch always works, but keyword, style, colors, border, radius and delete are disabled until you click **Edit presets** in the section header. Click **Done** (or close/reopen the settings) to lock them again. All presets are enabled by default. **Reset to defaults** in the header restores all eleven presets.
- **Marker Tree sidebar view** — a right-sidebar tab with the highlighter icon that lists every marker in the current note for all enabled built-in and custom markers:
  - **Two grouping modes**, switched from the toolbar (outline/tree icon = group by heading; highlighter icon = group by marker type):
    - **By heading** (default) — markers are grouped by their nearest Markdown heading and each heading starts collapsed; click a heading to expand or collapse its markers.
    - **By type** — markers are grouped by marker type (built-in and custom, enabled types present in the note only). Type groups are expanded by default and clicking a type header collapses it. Types are ordered alphabetically by default (e.g. `FIXME`, `Test`, `TODO`, `WIP`); drag a type row (grip handle on the right) to move it before or after another type. The custom order is saved in `data.json` and restored across notes and sessions.
  - Each marker row shows a compact colored keyword badge (using that marker's background, border and style) followed by a one-line, ellipsis-truncated summary of the original text after the keyword (inline Markdown markers are stripped; hover shows the full remainder).
  - Clicking a marker jumps to that line in the editor.
  - Fenced code blocks and YAML frontmatter are ignored so code examples do not appear as markers.
  - The view updates live as you switch notes or edit. It opens automatically whenever the plugin loads and the tab is missing (first enable, plugin reload/update, re-enable) unless you closed the tab yourself; reopen it from the ribbon icon or the `Open marker tree` command.
- **Built-in presets:**

  | Keyword | Meaning | Background | Border | Style |
  |---|---|---|---|---|
  | `TODO:` | Default task (kept identical to the realistic `<mark>` look) | `#b1ffff` cyan | none | Realistic |
  | `FIXME:` | Known defect to fix | `#fdbfff` pink | `#b357b0` 1px | Realistic |
  | `WIP:` | Work in progress (status capsule, light text) | `#c93b3b` deep red | `#8f2424` 1px | Pill |
  | `BUG:` | Defect / hard alert | `#ffb3b3` rose | `#c53030` 1.5px | Square |
  | `Q&A:` | Question & answer | `#d9c8ff` violet | `#7658c9` 1px | Pill |
  | `NOTE:` | Neutral informational remark | `#bcd9ff` blue | `#4f86c6` 1px | Rounded (6px) |
  | `REVIEW:` | Needs further review | `#ffe58a` amber | `#c79a1f` 1.5px | Rounded (8px) |
  | `DEPRECATED:` | Archived / superseded (light text) | `#6b6b6b` grey | `#4a4a4a` 1px | Square |
  | `PROGRESS:` | Ongoing progress | `#9be7d8` teal | `#1f9d87` 1px | Pill |
  | `WARN:` | Warning / caution | `#ffd0a6` orange | `#d97706` 1.5px | Realistic |
  | `TEST:` | Test-related content / test cases | `#e0f78f` lime | `#8ba31e` 1px | Pill |

  Existing installations receive the newly added presets once (only keywords not already configured are appended, so custom markers and user edits are preserved). Untouched `FIXME:` / `WIP:` items from older versions are upgraded to the refined styles, while customised items are left alone. The retired `PERISAGE:` preset is removed from existing installations during this migration (a custom marker with the same keyword is kept). `Reset to defaults` restores all eleven presets.

## Installation

1. Download `manifest.json`, `main.js` and `styles.css` from the latest GitHub release.
2. Place them in your vault:
   ```
   <your-vault>/.obsidian/plugins/marker-highlighter/
   ```
3. In Obsidian open **Settings → Community plugins**, reload plugins if needed, and enable **Marker Highlighter**.
4. Open the plugin settings to manage markers.

> The stylesheet filename must be `styles.css` (plural) — Obsidian only loads that exact name.

## Usage

- Keywords are highlighted automatically as you type or read. Because decorations are applied at render time, toggling the plugin off removes all highlighting immediately and your notes stay untouched.
- Colors are chosen automatically for readable text contrast based on the background color.
- Multiple markers are supported; if one keyword is a prefix of another, the longer keyword wins.
- **Marker Tree** lives in the right sidebar. Use the toolbar toggle to switch between grouping by heading and grouping by marker type. In either mode, click a group row to expand/collapse it and click any marker to move the cursor there; in the type mode, drag a type row to reorder the groups. If you close the tab, use the ribbon icon (the highlighter icon) or the `Open marker tree` command to reopen it.

## Development

This plugin follows the [Obsidian sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin) project structure: TypeScript sources in `src/` are type-checked and bundled by esbuild into `main.js` (generated, not committed).

- **Node.js:** pinned via `.node-version` to `24.24.0`; use the fnm-managed Node 24 (not system/Homebrew Node).
- **Package manager:** pnpm 12 (`packageManager` is pinned in `package.json`).
- **Commands:**

  ```bash
  pnpm install         # install dependencies
  pnpm run dev         # esbuild watch mode (rebuilds main.js on change)
  pnpm run build       # tsc type-check + production bundle
  pnpm run lint        # ESLint with eslint-plugin-obsidianmd
  pnpm test            # Vitest unit tests for the core logic
  ```

- **Local testing:** after `pnpm run build`, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/marker-highlighter/`, then fully reload Obsidian (or toggle the plugin off/on).
- **Releases:** push a tag matching `manifest.json`'s `version` (no leading `v`); the GitHub Actions workflow builds the plugin and creates a draft release with `main.js`, `manifest.json` and `styles.css`. `version-bump.mjs` keeps `versions.json` in sync during `pnpm version`.

### Project structure

```
src/
├── main.ts               # plugin lifecycle, view registration, settings load/save
├── core/
│   ├── types.ts          # shared TypeScript interfaces
│   ├── constants.ts      # style presets, palette, icons, storage keys
│   ├── presets.ts        # built-in presets, seeding and legacy migration
│   ├── keyword.ts        # literal keyword matching and symbol warning check
│   ├── style.ts          # item normalization, CSS variables, contrast text
│   ├── collect.ts        # markdown marker scanning and summaries
│   └── grouping.ts       # grouping by marker type and reorder helpers
├── editor/
│   ├── codemirror.ts     # CodeMirror 6 MatchDecorator extension
│   └── reading-view.ts   # reading-view post-processor
├── settings/
│   ├── tab.ts            # collapsible settings panel and item cards
│   ├── number-stepper.ts # hold-to-repeat ±1 numeric stepper
│   └── color-control.ts  # color swatch, popover and palette
└── view/
    └── marker-tree-view.ts # right-sidebar Marker Tree ItemView
tests/                    # Vitest unit tests (core logic)
styles.css                # all visual styles (loaded by Obsidian)
```

## Compatibility

- Obsidian 1.7.2+ (desktop and mobile; the settings panel is designed for desktop).
- No external runtime dependencies; CodeMirror packages are provided by Obsidian.

## License

Apache License 2.0 — see [LICENSE](LICENSE).

The project scaffolding (build configuration, ESLint/TypeScript setup and GitHub workflows) is based on the [Obsidian sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin), which is licensed under 0BSD.
