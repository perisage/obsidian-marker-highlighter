# Marker Highlighter

English | [简体中文](README.zh-CN.md)

Highlight marker keywords such as `TODO:`, `FIXME:`, `WIP:`, `BUG:` and `NOTE:` — or your own custom keywords — with colored styles without changing your notes. The **Marker Tree** sidebar lists markers for the current note or the entire vault.

![Marker Highlighter in light mode](docs/assets/marker-light.png)

![Marker Highlighter in dark mode](docs/assets/marker-dark.png)

*Light and dark mode — marker highlighting in the editor with the Marker Tree sidebar.*

## Features

- **Works everywhere** — highlights markers in Live Preview, Source mode and Reading view using the same content-region rules, skipping frontmatter, code blocks, math and comments (code matching can be enabled per marker).
- **Configurable markers** — 11 built-in presets plus your own custom markers, with keywords, styles, colors, borders, highlight area (keyword, line or paragraph), left indicators, matching mode, case sensitivity and an enable switch.
- **Marker Tree** — browse the current note grouped by heading or marker type, filter, jump to a marker and reorder types. Switch to **Vault** scope to search all Markdown notes with type, folder and tag filters and pagination. The vault index is built on demand, updates incrementally and is released 30 minutes after the last Marker Tree closes.
- **Navigation and insertion** — **Jump to next marker**, **Jump to previous marker**, **Insert marker…** and **Wrap selection as marker…** in the command palette and editor context menu.
- **Exclusion rules** — in **Settings → Marker Highlighter → Exclusions**, two kinds of exclusion are supported (each rule can hide highlighting, exclude from statistics, or both):
    - **Path rules** — match by folder or file with a pattern, a target (folder or file) and an action:
        - Folder: a plain name without slashes (e.g. `raw_paper`) matches every folder with that name at any depth; a vault-relative path (e.g. `40_paper_daily/raw_paper`) matches only that folder and its subfolders; regular expressions are also supported.
        - File: without slashes it matches the complete file name or base name; with regex syntax or slashes it is a regular expression tested against the note path, file name and base name (e.g. `arxiv_papers_.*(html|rss)`).
    - **Inline `!` suppression** — a keyword immediately prefixed by `!` (e.g. `!Task:`) is plain text for that occurrence only: not highlighted and not counted. `!` must directly touch the keyword (`! Task:`, `!-Task:` and `![Task:]` are not suppressed). On by default; turn it off with the switch at the top of the Exclusions section.
    - Excluded notes are skipped in the editor, Reading view, Marker Tree Note/Vault statistics and marker navigation.
- **Settings tools** — **Match tester**, searchable settings on Obsidian 1.13+, **Reset to Defaults** with an impact preview, and JSON **Export / Import Config** with a change preview before applying. Interface available in English and Simplified Chinese.

## Marker Tree

**Note scope — grouped by heading**

<img src="docs/assets/marker-tree-note-by-heading.png" width="520" alt="Marker Tree grouped by heading">

**Note scope — grouped by marker type**

<img src="docs/assets/marker-tree-note-by-type.png" width="520" alt="Marker Tree grouped by marker type">

**Vault scope**

<img src="docs/assets/marker-tree-vault.png" width="520" alt="Marker Tree in vault scope">

## Installation

### From Community plugins

Open **Settings → Community plugins → Browse**, search for **Marker Highlighter**, then select **Install** and **Enable**.

### Manual installation

1. Download `main.js`, `manifest.json` and `styles.css` from the latest GitHub Release.
2. Copy them into `.obsidian/plugins/marker-highlighter/` inside your vault.
3. Reload Obsidian and enable **Marker Highlighter** in **Settings → Community plugins**.

## Usage

- Configure markers in **Settings → Marker Highlighter**; use the **Match tester** and **Export / Import Config** tools to preview changes before applying them.
- Open the **Marker Tree** from its ribbon icon or command, switch between **Note** and **Vault** scope, and click any entry to jump to it. In Vault scope, use the filters, search box and **Show more** to narrow results.
- Use the marker commands from the command palette or editor context menu; assign hotkeys in **Settings → Hotkeys**.

<img src="docs/assets/marker-config.png" width="520" alt="Marker Highlighter settings panel">

*Settings panel — custom markers and built-in presets.*

## Example vault

The [`examples`](examples) folder is a ready-to-use Obsidian vault (Markdown notes only) containing the notes shown in the screenshots above. Choose **Open folder as vault** in Obsidian and select `examples`, then install and enable **Marker Highlighter** — from **Community plugins**, or by copying the release files into `examples/.obsidian/plugins/marker-highlighter/`. Open the notes under `Dev` and `Atlas` to try highlighting, both Marker Tree groupings and Vault scope.

## Compatibility

- Obsidian **1.7.2+** on desktop and mobile.
- No network requests, telemetry or external runtime dependencies — fully offline.

## Development

```bash
pnpm install             # install dependencies
pnpm run dev             # rebuild main.js on change
pnpm run build           # type-check and production bundle
pnpm run lint            # ESLint + Obsidian CSS lint guard
pnpm test                # Vitest unit tests
pnpm run release:check   # full pre-release review gate
```

The project uses Node.js 24.24.0 (`.node-version`) and pnpm 12. See [AGENTS.md](AGENTS.md) for architecture and contribution notes.

## License

[Apache License 2.0](LICENSE). The project scaffolding is based on the [Obsidian sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin) (0BSD).
