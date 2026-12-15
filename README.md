# Todo Highlighter

An Obsidian plugin that highlights keywords such as `TODO:`, `FIXME:` and `WIP:` (and any custom keywords you add) with colored backgrounds, borders and style presets — **without changing the text of your notes**. All highlighting is purely a rendering decoration.

## Features

- **Keyword highlighting** in both Live Preview / Source mode and Reading view, without altering note content.
- **Configurable per highlighter:**
  - **Keyword** — matched case-sensitively with word-boundary protection; trailing `:` or `：` is optional (`TODO` matches `TODO`, `TODO:`, `TODO：`, but not `MYTODO` or `TODO_LIST`).
  - **Style preset** — `Realistic` (soft glow, asymmetric corners), `Rounded`, `Pill`, `Square`.
  - **Corner radius** — editable in `px` for `Rounded` and `Pill`; disabled (fixed shape) for `Realistic` and `Square`.
  - **Background color** — circular color swatch with a built-in set of 10 preset colors plus a custom color picker.
  - **Border color & width** — 0–8 `px`; `0` hides the border.
  - **Enable / disable switch** and **delete** per highlighter.
- **Settings panel** with `Add highlighter` and `Reset to defaults` at the top.
- **Disabled state** — switching a highlighter off disables all of its appearance controls below the switch.
- **Todo Tree sidebar view** — a right-sidebar tab with the Todo Tree icon (from Gruntfuggly/todo-tree, MIT) that lists every todo in the current note for all enabled built-in and custom highlighters:
  - **Two grouping modes**, switched from the toolbar (outline/tree icon = group by heading; Todo Tree icon = group by todo type):
    - **By heading** (default) — todos are grouped by their nearest Markdown heading and each heading starts collapsed; click a heading to expand or collapse its todos.
    - **By type** — todos are grouped by todo type (built-in and custom, enabled types present in the note only). Type groups are expanded by default and clicking a type header collapses it. Types are ordered alphabetically by default (e.g. `FIXME`, `Test`, `TODO`, `WIP`); drag a type row (grip handle on the right) to move it before or after another type. The custom order is saved in `data.json` and restored across notes and sessions.
  - Each row shows a colored keyword badge (using that highlighter's background, border and style) followed by a one-line, ellipsis-truncated summary of the original text after the keyword (inline Markdown markers are stripped; hover shows the full remainder).
  - Clicking a todo jumps to that line in the editor.
  - Fenced code blocks and YAML frontmatter are ignored so code examples do not appear as todos.
  - The view updates live as you switch notes or edit. It opens automatically whenever the plugin loads and the tab is missing (first enable, plugin reload/update, re-enable) unless you closed the tab yourself; reopen it from the ribbon icon or the `Open Todo Tree` command.
- Built-in defaults: `TODO:` (cyan), `FIXME:` (pink) and `WIP:` (red) in the realistic style.

## Installation

1. Copy the plugin folder to your vault:
   ```
   <your-vault>/.obsidian/plugins/todo-highlighter/
   ```
   The folder must contain `manifest.json`, `main.js` and `styles.css`.
2. In Obsidian open **Settings → Community plugins**, reload plugins if needed, and enable **Todo Highlighter**.
3. Open the plugin settings to manage highlighters.

> The stylesheet filename must be `styles.css` (plural) — Obsidian only loads that exact name.

## Usage

- Keywords are highlighted automatically as you type or read. Because decorations are applied at render time, toggling the plugin off removes all highlighting immediately and your notes stay untouched.
- Colors are chosen automatically for readable text contrast based on the background color.
- Multiple highlighters are supported; if one keyword is a prefix of another, the longer keyword wins.
- **Todo Tree** lives in the right sidebar. Use the toolbar toggle to switch between grouping by heading and grouping by todo type. In either mode, click a group row to expand/collapse it and click any todo to move the cursor there; in the type mode, drag a type row to reorder the groups. If you close the tab, use the ribbon icon (the same Todo Tree icon) or the `Open Todo Tree` command to reopen it.

## How it works

- **`main.js`**
  - Builds a single combined regular expression from all enabled keywords and uses a CodeMirror 6 `MatchDecorator` + `Decoration.mark` to style matches in Live Preview / Source mode.
  - Registers a Markdown post-processor that wraps matches in `<span>` elements in Reading view.
  - `TodoTreeView` (an `ItemView` registered as `todo-highlighter-tree`) scans the active note with `collectTodosFromText()`, grouping matches by nearest ATX heading and skipping frontmatter/fenced code; it listens to workspace/editor/vault events and rebuilds its tree live. Its tab/ribbon icon is a custom icon (`todo-highlighter-tree`) registered via Obsidian's `addIcon()` using the Gruntfuggly/todo-tree container SVG (MIT), recolored with `currentColor`; each todo carries a readable `summary` of the text after the keyword.
  - `groupTodosByType()` regroups the same scan result by enabled todo type using `settings.treeTypeOrder` (dragged order first, then alphabetical for new types); `treeMode` and `treeTypeOrder` are persisted in `data.json`.
  - Stores settings in the plugin's `data.json`; changes are debounced, then applied to all open editors, re-rendered reading views, and refreshed Todo Tree panes.
- **`styles.css`**
  - Defines the base `.cc-tag` decoration and the four style presets (`.cc-style-realistic`, `.cc-style-rounded`, `.cc-style-pill`, `.cc-style-square`).
  - Colors, border color/width and radius are passed per-match via inline CSS variables (`--cc-bg`, `--cc-fg`, `--cc-border-color`, `--cc-border-width`, `--cc-radius`).
  - Contains all settings panel, color popover and Todo Tree sidebar styles.

## Compatibility

- Obsidian 1.5.0+ (desktop and mobile; the settings panel is designed for desktop).
- No external dependencies besides Obsidian's bundled CodeMirror 6 packages.

## License

Apache License 2.0 — see [LICENSE](LICENSE).
