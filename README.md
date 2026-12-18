# Marker Highlighter

English | [简体中文](README.zh-CN.md)

Highlight marker keywords such as `TODO:`, `FIXME:`, `WIP:`, `BUG:` and `NOTE:` — plus any custom keywords you add — with colored backgrounds, borders and style presets, **without changing the text of your notes**. The plugin also adds a **Marker Tree** sidebar that lists every marker in the current note.

![Marker Highlighter in light mode](docs/assets/preview-light.png)

![Marker Highlighter in dark mode](docs/assets/preview-dark.png)

*Light and dark mode — marker highlighting in the editor and the Marker Tree sidebar.*

## Features

- **Works everywhere** — highlights markers in Live Preview, Source mode and Reading view using the same content-region rules.
- **Consistent content regions** — YAML frontmatter (Obsidian Properties), fenced code blocks (including fences inside blockquotes), indented code blocks, inline code, math and comments are skipped in every view, so code examples, formulas and metadata never get highlighted or listed. Frontmatter, math and comments are always skipped; each marker can opt into **Code blocks** or **Inline code** via **Also match inside**. Because code blocks and inline code are skipped by default, markers inside them stay plain until you enable them for that marker.
- **Customizable markers** — each marker has a unique name and one or more keywords that all share the same style: background color, border color/width (0–8 px), style preset (`Realistic`, `Rounded`, `Pill`, `Square`) and corner radius where applicable, plus an enable switch and delete button. For example a `Task` marker can match `TODO:`, `TBD:` and `Task:`. Custom markers can be dragged into your preferred order in settings.
- **Highlight area & left indicators** — each marker can highlight only its keyword, the whole line, or the enclosing paragraph. Optionally add a short **line-start bar** (one text row tall, even when the line wraps) or a continuous **left border** along the highlighted area.
- **Flexible matching** — default whole-word matching behaves exactly as before; optionally switch a marker to **Contains** (substring) or **Line start only** (keyword at the beginning of a line, allowing indentation). Turn on **Case sensitive** per marker (shown when a keyword contains letters with upper/lower case) to match only the configured letter case.
- **Literal matching, case-insensitive by default** — in the default **Whole word** mode, `TODO:` matches `TODO:`, `todo:` and `Todo:`, but not `MYTODO:` or `TODO_LIST`. With **Case sensitive** enabled, `TODO:` no longer matches `todo:`. Keywords are matched exactly as configured; no colon is added automatically.
- **Match tester** — type sample text in settings to preview each hit with its line/column, marker, keyword and priority, plus duplicate-keyword warnings and lower-priority keywords shadowed by longer ones. It shares the editor's matcher and region rules, so the preview matches real highlighting, and never changes your settings.
- **In-note navigation & insertion** — **Jump to next marker** / **Jump to previous marker** commands (bind your own hotkeys) move the caret in Live Preview and Source mode, or scroll Reading view to the actual highlighted marker, wrapping around at the start/end of the note. **Insert marker…** adds a configured or custom keyword at the cursor; **Wrap selection as marker…** prefixes the selected text (for example `TODO: selected text`) and keeps the content selected. The editor context menu offers **Wrap as marker…** and **Insert marker…**, and a selected single-line text prefills the keyword for insertion. Structural changes go through range edits so native undo/redo works normally.
- **40-color palette** — background and border pickers include 40 preset colors plus a custom color picker, with readable text contrast chosen automatically.
- **Built-in presets** — eleven ready-made markers (see below), locked against accidental edits. Click **Edit Presets** to unlock per-preset **Edit** buttons; each preset is then edited and saved individually. **Reset to Defaults** asks for confirmation and lists the concrete impact first — presets that will be overwritten or removed, presets restored, keywords dropped because custom markers own them, skipped presets, and kept custom markers — before restoring them while keeping your custom markers.
- **Marker Tree sidebar** — lists all markers in the current note, grouped either by Markdown heading or by marker type. Use the filter box to narrow the list by marker type or keyword; clearing it restores the full list without changing your saved order. Click any item to jump to that line. In type mode, drag a type row's grip handle to reorder it, use the row's **⋮** menu (**Move up / Move down / Move to top / Move to bottom**), or focus a type row and press `Alt+↑` / `Alt+↓`. Markers use the same content-region rules as the editor and Reading view, and the view updates live as you edit. Switch the **Note / Vault** scope to scan every Markdown note in the vault on demand; filter by marker type, top-level folder or tag, search markers or note paths, click a result to open its note at that line, and use **Show more** to page through large results. Refreshes update the list in place, keeping scroll position, focus, the current item and per-note collapse choices.
- **Localized UI** — the settings page, Marker Tree, notices and commands follow Obsidian's language: English by default and Simplified Chinese when Obsidian is set to Chinese (`zh`, `zh-TW`, `zh-CN`, …). Marker names and keywords are not translated because they are the text matched in notes.
- **Searchable settings** — on Obsidian 1.13+ the global settings search indexes **Add Marker**, **Reset to Defaults**, **Edit Presets** and **Match tester**, plus each custom marker and each built-in preset. Search by a marker name or keyword such as `TODO` to jump straight to that marker.
- **Import & export** — **Export Config** copies or downloads a versioned JSON file containing your custom markers and built-in presets. **Import Config** accepts pasted JSON or a configuration file and previews the changes first — added, overwritten and removed markers plus resolved name and keyword conflicts — and only replaces your markers after you confirm; invalid or unsupported input leaves your settings untouched.

## Marker Tree

The Marker Tree sidebar shows every marker in the open note and updates live as you edit. Click any item to jump to that line, and use the toolbar toggle to switch between two grouping modes:

**Group by heading** — markers are listed under their nearest Markdown heading, each starting collapsed so you can scan the outline of the note.

**Group by marker type** — markers are grouped by type (built-in and custom), ordered alphabetically or in your own saved order. Click a type header to collapse it. To reorder types, drag the grip handle (mouse or touch), open the row's **⋮** menu and choose **Move up / Move down / Move to top / Move to bottom**, or focus a type row and press `Alt+↑` / `Alt+↓`.

**Vault scope** — click **Vault** next to **Note** in the sidebar. The vault is scanned on demand in small time slices the first time you enter this scope (cached per note and updated incrementally when notes or their tags change); reopening the scope or the sidebar reuses that cache and only rescans changed notes. The index is shared across Marker Tree views, and is released with its listeners 30 minutes after the last Marker Tree view closes without reopening; scopes that only use Note never build it. Use the **Type**, **Folder** and **Tag** dropdowns and the search box to filter results, which are grouped by note and paged with **Show more**. Clicking a marker opens its note and places the cursor on that line. Collapse choices are remembered per note while the sidebar stays open; the view updates in place so scroll position and focus are preserved while editing.

**Group by heading**

<img src="docs/assets/marker-tree-by-heading.png" width="520" alt="Marker Tree grouped by heading">

**Group by marker type**

<img src="docs/assets/marker-tree-by-type.png" width="520" alt="Marker Tree grouped by marker type">

## Built-in presets

| Marker       | Keywords                              | Meaning                     | Background          | Border            | Style         |
| ------------ | ------------------------------------- | --------------------------- | ------------------- | ----------------- | ------------- |
| `TASK`       | `TODO:`, `TBD:`, `TASK:`              | Default task / to-do        | `#b1ffff` cyan      | none              | Realistic     |
| `WIP`        | `WIP:`, `PROGRESS:`, `DEBUG:`         | Work in progress / debugging | `#9be7d8` teal     | `#2a9d8f` 1px     | Pill          |
| `FIXME`      | `FIXME:`                              | Known defect to fix         | `#fdbfff` pink      | `#b357b0` 1px     | Realistic     |
| `HACK`       | `HACK:`, `XXX:`                       | Workaround / technical debt | `#e8dccb` sand      | `#9a7b52` 1px     | Square        |
| `BUG`        | `BUG:`                                | Defect / hard alert         | `#ffb3b3` rose      | `#c53030` 1.5px   | Square        |
| `REVIEW`     | `REVIEW:`                             | Needs further review        | `#ffe58a` amber     | `#c79a1f` 1.5px   | Rounded (8px) |
| `TEST`       | `TEST:`                               | Test-related content        | `#e0f78f` lime      | `#8ba31e` 1px     | Pill          |
| `NOTE`       | `NOTE:`, `INFO:`, `TIP:`              | Neutral remark              | `#bcd9ff` blue      | `#4f86c6` 1px     | Rounded (6px) |
| `QUESTION`   | `Q&A:`, `QUESTION:`                   | Question & answer           | `#d9c8ff` violet    | `#7658c9` 1px     | Pill          |
| `WARN`       | `WARN:`, `WARNING:`, `CAUTION:`       | Warning / caution           | `#ffd0a6` orange    | `#d97706` 1.5px   | Realistic     |
| `DEPRECATED` | `DEPRECATED:`                         | Archived / superseded       | `#6b6b6b` grey      | `#4a4a4a` 1px     | Square        |

Saved preset lists are not replaced automatically when the preset definitions change: click **Reset to Defaults** to switch to this list. Your custom markers are kept, and keywords already owned by a custom marker are left out of the restored presets (a preset whose keywords are all owned by custom markers is skipped). While the saved presets differ from the defaults, the settings page shows a dismissible one-time notice with the same **Reset to Defaults** action; dismissing only remembers the current default set and never changes your markers.

## Custom markers

Create your own markers in **Settings → Marker Highlighter → Custom markers**. Click **Add Marker**, enter a unique name (for example `Ship`), add one or more keywords (for example `SHIP:`; press Enter or comma to add several, remove them with the chip × button) and choose a style, corner radius, background and border, then click **Save**. New markers appear at the top of the list. Each marker needs at least one keyword; keywords must be non-empty and unique across all markers. Existing markers migrated from older versions keep their keyword and get a name derived from it with trailing colons stripped (for example `FIXME:` becomes name `FIXME`). Saved markers stay read-only until you click **Edit**, so a stray click cannot change your configuration; the enable switch keeps working while a card is read-only. Deleting a marker asks for confirmation first, then shows a **5-second Undo notice** so an accidental click can be reversed.

<img src="docs/assets/marker-config.png" width="520" alt="Marker Highlighter settings panel">

*Settings panel — custom markers and built-in presets.*

## Installation

### From Community Plugins

Open **Settings → Community plugins → Browse**, search for **Marker Highlighter**, and select **Install** and **Enable**.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub Release.
2. Copy them into the `.obsidian/plugins/marker-highlighter/` folder inside your vault.
3. Reload Obsidian and enable **Marker Highlighter** in **Settings → Community plugins**.

## Usage

- Open **Settings → Marker Highlighter** to add, edit, enable or remove markers. Custom markers and built-in presets are shown in separate collapsible sections; use **Add Marker** to create a new custom marker, then click **Save**. Click **Edit** to modify a saved marker. Drag the grip handle on a saved custom marker card to reorder custom markers.
- In a marker’s **Highlight area** field choose `Keyword only`, `Whole line` or `Whole paragraph`; in **Match rule** choose `Whole word`, `Contains` or `Line start only` and tick **Case sensitive** (shown only when a keyword contains cased letters) if the keyword should only match its exact letter case; and in **Left indicator** choose `Line-start bar` (a short bar at the matched line start) or `Left border` (a thin continuous border along the highlighted area). The keyword itself keeps its own colored tag in every scope.
- Use the **Match tester** panel near the top of the settings page to type sample text and see every match with its line/column, marker, keyword and keyword priority, together with duplicate-keyword and shadowed-match hints. Results update as you type and never modify your markers.
- Under **Also match inside**, enable `Code blocks` or `Inline code` to let that marker match inside those regions. Frontmatter (note Properties), math (`$...$` / `$$...$$`) and comments are always skipped, and code blocks/inline code are skipped by default, consistently in the editor, Reading view and Marker Tree. Fenced blocks inside blockquotes and four-column indented code blocks count as code blocks; link text counts as body text.
- If any keyword ends with a letter or number instead of a colon or other symbol, the editor warns that it will also match that bare text in prose. Click **Add Colon** to append `:`, or **Ignore** to keep that keyword as-is.
- Open the **Marker Tree** view from its ribbon icon or the **Open marker tree** command. Switch between grouping by heading and grouping by marker type from the view toolbar. Type in the filter box to show only markers whose type name or keyword matches (matching heading groups expand automatically); clear it with the **×** button or `Esc` to restore the full list. In type mode, reorder type groups with the grip handle, the row **⋮** menu, or `Alt+↑` / `Alt+↓`. Switch the scope to **Vault** to search all Markdown notes: narrow by marker type, folder or tag and the search box, click a result to open and jump to it, and use **Show more** to load more notes. The refresh button rescans the vault when you are in Vault scope.
- Use the **Jump to next marker** and **Jump to previous marker** commands from the command palette (assign hotkeys in **Settings → Hotkeys**) to move between markers in the current note. In the editor, right-click and choose **Insert marker…** or **Wrap as marker…** to pick a configured keyword (or type a custom one); wrapping turns the selection into `TODO: selected text`.
- If one keyword is a prefix of another (across all markers), the longer keyword takes precedence.
- Use **Export Config** to copy or download a versioned JSON backup of your custom markers and built-in presets. **Import Config** accepts pasted JSON or a configuration file and previews added, overwritten and removed markers (including resolved name and keyword conflicts) before replacing your markers; cancelling leaves everything unchanged.

## Compatibility

- Obsidian **1.7.2+** on desktop and mobile.
- No network requests, telemetry or external runtime dependencies — fully offline.

## Development

```bash
pnpm install        # install dependencies
pnpm run dev        # rebuild main.js on change
pnpm run build      # type-check and production bundle
pnpm run lint       # ESLint with eslint-plugin-obsidianmd + Obsidian CSS lint guard
pnpm test           # Vitest unit tests
pnpm run release:check  # full pre-release review gate (see docs/release-checklist.md)
```

The project uses Node.js 24.24.0 (`.node-version`) and pnpm 12. See [AGENTS.md](AGENTS.md) for architecture and contribution notes.

An example note covering every built-in marker is available at [`examples/atlas-release-notes.md`](examples/atlas-release-notes.md) for manual testing.

## License

[Apache License 2.0](LICENSE). The project scaffolding is based on the [Obsidian sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin) (0BSD).
