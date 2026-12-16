# Marker Highlighter

English | [简体中文](README.zh-CN.md)

Highlight marker keywords such as `TODO:`, `FIXME:`, `WIP:`, `BUG:` and `NOTE:` — plus any custom keywords you add — with colored backgrounds, borders and style presets, **without changing the text of your notes**. The plugin also adds a **Marker Tree** sidebar that lists every marker in the current note.

![Marker Highlighter in light mode](docs/assets/preview-light.png)

![Marker Highlighter in dark mode](docs/assets/preview-dark.png)

*Light and dark mode — marker highlighting in the editor and the Marker Tree sidebar.*

## Features

- **Works everywhere** — highlights markers in Live Preview, Source mode and Reading view.
- **Customizable markers** — each marker has its own keyword, background color, border color/width (0–8 px), style preset (`Realistic`, `Rounded`, `Pill`, `Square`) and corner radius where applicable, plus an enable switch and delete button.
- **Literal, case-insensitive matching** — `TODO:` matches `TODO:`, `todo:` and `Todo:`, but not `MYTODO:` or `TODO_LIST`. Keywords are matched exactly as configured; no colon is added automatically.
- **40-color palette** — background and border pickers include 40 preset colors plus a custom color picker, with readable text contrast chosen automatically.
- **Built-in presets** — eleven ready-made markers (see below), locked against accidental edits until you click **Edit presets**. **Reset to defaults** restores the built-in presets while keeping your custom markers.
- **Marker Tree sidebar** — lists all markers in the current note, grouped either by Markdown heading or by marker type. Click any item to jump to that line. In type mode, drag type groups to reorder them. Code blocks and YAML frontmatter are skipped, and the view updates live as you edit.

## Marker Tree

The Marker Tree sidebar shows every marker in the open note and updates live as you edit. Click any item to jump to that line, and use the toolbar toggle to switch between two grouping modes:

**Group by heading** — markers are listed under their nearest Markdown heading, each starting collapsed so you can scan the outline of the note.

**Group by marker type** — markers are grouped by type (built-in and custom), ordered alphabetically or in your own drag-and-drop order. Click a type header to collapse it.

**Group by heading**

<img src="docs/assets/marker-tree-by-heading.png" width="520" alt="Marker Tree grouped by heading">

**Group by marker type**

<img src="docs/assets/marker-tree-by-type.png" width="520" alt="Marker Tree grouped by marker type">

## Built-in presets

| Keyword       | Meaning               | Background         | Border          | Style         |
| ------------- | --------------------- | ------------------ | --------------- | ------------- |
| `TODO:`       | Default task          | `#b1ffff` cyan     | none            | Realistic     |
| `FIXME:`      | Known defect to fix   | `#fdbfff` pink     | `#b357b0` 1px   | Realistic     |
| `WIP:`        | Work in progress      | `#c93b3b` deep red | `#8f2424` 1px   | Pill          |
| `BUG:`        | Defect / hard alert   | `#ffb3b3` rose     | `#c53030` 1.5px | Square        |
| `Q&A:`        | Question & answer     | `#d9c8ff` violet   | `#7658c9` 1px   | Pill          |
| `NOTE:`       | Neutral remark        | `#bcd9ff` blue     | `#4f86c6` 1px   | Rounded (6px) |
| `REVIEW:`     | Needs further review  | `#ffe58a` amber    | `#c79a1f` 1.5px | Rounded (8px) |
| `DEPRECATED:` | Archived / superseded | `#6b6b6b` grey     | `#4a4a4a` 1px   | Square        |
| `PROGRESS:`   | Ongoing progress      | `#9be7d8` teal     | `#1f9d87` 1px   | Pill          |
| `WARN:`       | Warning / caution     | `#ffd0a6` orange   | `#d97706` 1.5px | Realistic     |
| `TEST:`       | Test-related content  | `#e0f78f` lime     | `#8ba31e` 1px   | Pill          |

## Custom markers

Create your own markers in **Settings → Marker Highlighter → Custom markers**. Click **Add marker**, enter any keyword (for example `SHIP:`), then choose a style, corner radius, background and border. Custom markers are always editable and stay separate from the built-in presets.

<img src="docs/assets/marker-config.png" width="520" alt="Marker Highlighter settings panel">

*Settings panel — custom markers and built-in presets.*

## Installation

Marker Highlighter is not yet listed in Obsidian's Community plugins directory. Install it manually from the latest GitHub release:

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/perisage/obsidian-marker-highlighter/releases/latest).
2. Create the folder `<your-vault>/.obsidian/plugins/marker-highlighter/` if it does not exist, and place the three files inside.
3. In Obsidian, open **Settings → Community plugins**, click **Reload plugins** if needed, and enable **Marker Highlighter**.
4. Open the plugin settings to manage markers.

## Usage

- Open **Settings → Marker Highlighter** to add, edit, enable or remove markers. Custom markers and built-in presets are shown in separate collapsible sections; use **Add marker** to create a new custom marker.
- If a keyword ends with a letter or number instead of a colon or other symbol, the editor warns that it will also match that bare text in prose. Click **Add colon** to append `:`, or **Ignore** to keep it as-is.
- Open the **Marker Tree** view from its ribbon icon or the **Open marker tree** command. Switch between grouping by heading and grouping by marker type from the view toolbar.
- If one keyword is a prefix of another, the longer keyword takes precedence.

## Compatibility

- Obsidian **1.7.2+** on desktop and mobile.
- No network requests, telemetry or external runtime dependencies — fully offline.

## Development

```bash
pnpm install        # install dependencies
pnpm run dev        # rebuild main.js on change
pnpm run build      # type-check and production bundle
pnpm run lint       # ESLint with eslint-plugin-obsidianmd
pnpm test           # Vitest unit tests
```

The project uses Node.js 24.24.0 (`.node-version`) and pnpm 12. See [AGENTS.md](AGENTS.md) for architecture and contribution notes.

An example note covering every built-in marker is available at [`examples/atlas-release-notes.md`](examples/atlas-release-notes.md) for manual testing.

## License

[Apache License 2.0](LICENSE). The project scaffolding is based on the [Obsidian sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin) (0BSD).
