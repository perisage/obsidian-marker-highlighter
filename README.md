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

## How it works

- **`main.js`**
  - Builds a single combined regular expression from all enabled keywords and uses a CodeMirror 6 `MatchDecorator` + `Decoration.mark` to style matches in Live Preview / Source mode.
  - Registers a Markdown post-processor that wraps matches in `<span>` elements in Reading view.
  - Stores settings in the plugin's `data.json`; changes are debounced, then applied to all open editors and re-rendered reading views.
- **`styles.css`**
  - Defines the base `.cc-tag` decoration and the four style presets (`.cc-style-realistic`, `.cc-style-rounded`, `.cc-style-pill`, `.cc-style-square`).
  - Colors, border color/width and radius are passed per-match via inline CSS variables (`--cc-bg`, `--cc-fg`, `--cc-border-color`, `--cc-border-width`, `--cc-radius`).
  - Contains all settings panel and color popover styles.

## Compatibility

- Obsidian 1.5.0+ (desktop and mobile; the settings panel is designed for desktop).
- No external dependencies besides Obsidian's bundled CodeMirror 6 packages.

## License

Apache License 2.0 — see [LICENSE](LICENSE).
