# Marker Highlighter

[English](README.md) | 简体中文

为笔记中的标记关键字（例如 `TODO:`、`FIXME:`、`WIP:`、`BUG:`、`NOTE:`，以及你自行添加的任意关键字）添加彩色背景、边框和样式预设——**不会修改笔记原文**。插件还提供一个 **Marker Tree** 侧边栏，汇总当前笔记中的所有标记。

![浅色模式下的 Marker Highlighter](docs/assets/preview-light.png)

![深色模式下的 Marker Highlighter](docs/assets/preview-dark.png)

*浅色与深色模式——编辑区标记高亮与 Marker Tree 侧边栏。*

## 功能特性

- **全模式高亮** — 在实时预览、源码模式和阅读模式中均会生效，三种视图共用同一套内容区域规则。
- **统一的内容区域规则** — YAML frontmatter（Obsidian 笔记属性）、围栏代码块、行内代码和注释在所有视图中都会跳过，因此代码示例和元数据不会被高亮或列入 Marker Tree。Frontmatter 与注释始终跳过；每个标记可在 **Also match inside** 中单独开启 **Code blocks** 或 **Inline code**。由于代码块与行内代码默认跳过，其中的标记只有在该标记开启对应选项后才会显示。
- **每个标记均可自定义** — 每个标记有唯一的名称和一到多个关键字，命中任一关键字都共用同一套样式：背景色、边框颜色与宽度（0–8 px）、样式预设（`Realistic`、`Rounded`、`Pill`、`Square`）及适用的圆角半径，并支持启用开关和删除。例如名为 `Task` 的标记可同时匹配 `TODO:`、`TBD:`、`Task:`。自定义标记还可在设置中拖动调整顺序。
- **高亮范围与左侧指示** — 每个标记可选择只高亮关键字、整行或所在段落；还可为匹配行添加“行首标记条”（即使长行自动换行，也只在行首显示一行高度）或沿高亮区域延伸的“左侧细线”。
- **灵活匹配** — 默认的整词匹配行为保持不变；也可将某个标记切换为 **Contains**（包含子串）或 **Line start only**（仅匹配行首，允许行首缩进）。
- **字面匹配、不区分大小写** — 默认 **Whole word** 模式下，`TODO:` 会匹配 `TODO:`、`todo:` 和 `Todo:`，但不会匹配 `MYTODO:` 或 `TODO_LIST`。关键字完全按配置内容匹配，不会自动补加冒号。
- **40 色调色板** — 背景色和边框色选择器内置 40 种预设颜色，并支持自定义取色；文字颜色会根据背景自动选择保证可读的对比色。
- **内置预设** — 提供 11 个现成标记（见下表）。默认处于锁定状态以避免误改，点击 **Edit Presets** 后可解锁每个预设的 **Edit** 按钮，再逐个编辑并点击 **Save** 保存；**Reset to Defaults** 会先弹出确认框并列出具体影响范围（将被覆盖或移除的预设、将被恢复的预设、因自定义标记占用而移除的关键字、被跳过的预设，以及保留的自定义标记），确认后再恢复内置预设。
- **Marker Tree 侧边栏** — 列出当前笔记中的全部标记，可按 Markdown 标题分组，也可按标记类型分组。点击任意条目可跳转到对应行；在按类型分组模式下，可拖动类型行的抓手手柄调整顺序，打开行的 **⋮** 菜单选择 **Move up / Move down / Move to top / Move to bottom**，或聚焦类型行后按 `Alt+↑` / `Alt+↓`。标记采集与编辑区、阅读模式共用同一套内容区域规则，编辑时会实时更新。
- **界面本地化** — 设置页、Marker Tree、通知与命令会跟随 Obsidian 的语言设置切换：默认英文，Obsidian 使用中文（`zh`、`zh-TW`、`zh-CN` 等）时显示简体中文。标记名称与关键字是笔记中实际匹配的文本，因此不翻译。
- **设置可搜索** — 在 Obsidian 1.13+ 中，全局设置搜索会索引 **Add Marker（添加标记）**、**Reset to Defaults（恢复默认预设）**、**Edit Presets（编辑预设）**，同时索引每个自定义标记与每个内置预设；搜索标记名或关键字（例如 `TODO`）即可直接定位到对应标记。
- **配置导入 / 导出** — 点击 **导出配置** 可复制或下载带版本号的 JSON 文件，包含全部自定义标记与内置预设；点击 **导入配置** 可粘贴 JSON 或选择文件，先预览差异（新增、覆盖与移除的标记，以及名称与关键字冲突的处理结果），确认后才替换当前标记；非法或不支持的输入不会修改现有设置。

## Marker Tree

Marker Tree 侧边栏会列出当前打开笔记中的全部标记，并随编辑实时更新。点击任意条目即可跳转到对应行，通过工具栏按钮可在两种分组模式之间切换：

**按标题分组** — 标记按最近的 Markdown 标题归类，每个标题默认折叠，方便快速浏览笔记大纲。

**按标记类型分组** — 标记按类型（内置与自定义）分组，默认按字母顺序排列，也可按你保存的顺序排列。点击类型标题可折叠该组。调整类型顺序时，可拖动抓手手柄（鼠标或触摸均可），打开行尾 **⋮** 菜单选择 **Move up / Move down / Move to top / Move to bottom**，或聚焦类型行后按 `Alt+↑` / `Alt+↓`。

**按标题分组**

<img src="docs/assets/marker-tree-by-heading.png" width="520" alt="Marker Tree 按标题分组">

**按标记类型分组**

<img src="docs/assets/marker-tree-by-type.png" width="520" alt="Marker Tree 按标记类型分组">

## 内置预设

| 名称 | 关键字 | 含义 | 背景色 | 边框 | 样式 |
|---|---|---|---|---|---|
| `TASK` | `TODO:`、`TBD:`、`TASK:` | 默认任务 / 待办 | `#b1ffff` 青色 | 无 | Realistic |
| `WIP` | `WIP:`、`PROGRESS:`、`DEBUG:` | 进行中 / 调试中 | `#9be7d8` 青绿色 | `#2a9d8f` 1px | Pill |
| `FIXME` | `FIXME:` | 待修复的已知问题 | `#fdbfff` 粉色 | `#b357b0` 1px | Realistic |
| `HACK` | `HACK:`、`XXX:` | 权宜方案 / 技术债 | `#e8dccb` 沙色 | `#9a7b52` 1px | Square |
| `BUG` | `BUG:` | 缺陷 / 严重警报 | `#ffb3b3` 玫瑰红 | `#c53030` 1.5px | Square |
| `REVIEW` | `REVIEW:` | 待进一步检查 | `#ffe58a` 琥珀黄 | `#c79a1f` 1.5px | Rounded (8px) |
| `TEST` | `TEST:` | 测试相关内容 | `#e0f78f` 黄绿色 | `#8ba31e` 1px | Pill |
| `NOTE` | `NOTE:`、`INFO:`、`TIP:` | 普通备注 | `#bcd9ff` 蓝色 | `#4f86c6` 1px | Rounded (6px) |
| `QUESTION` | `Q&A:`、`QUESTION:` | 问答 | `#d9c8ff` 紫色 | `#7658c9` 1px | Pill |
| `WARN` | `WARN:`、`WARNING:`、`CAUTION:` | 警告 / 注意 | `#ffd0a6` 橙色 | `#d97706` 1.5px | Realistic |
| `DEPRECATED` | `DEPRECATED:` | 已废弃 / 已被取代 | `#6b6b6b` 灰色 | `#4a4a4a` 1px | Square |

预设定义变化时不会自动替换已保存的预设列表：点击 **Reset to Defaults** 即可切换为上述列表。你的自定义标记会被保留；已被自定义标记占用的关键字不会重复出现在恢复后的预设中（若某个预设的全部关键字都被占用，则跳过该预设）。当已保存的预设与默认预设不一致时，设置页会显示一次性可关闭提示并提供同一个 **Reset to Defaults** 操作；关闭提示只会记住当前离线默认预设集合，不会修改你的标记。

## 自定义标记

在 **设置 → Marker Highlighter → Custom markers** 中创建自己的标记。点击 **Add Marker**，输入唯一名称（例如 `Ship`），添加一到多个关键字（例如 `SHIP:`；按回车或用逗号分隔可一次添加多个，点芯片上的 × 可删除），再选择样式、圆角、背景色和边框，然后点击 **Save**。新标记会排在列表最上方。每个标记至少需要一个关键字；关键字不能为空，也不能与其他标记重复。旧版本已有的标记会保留原关键字，并自动取去掉末尾冒号后的名称（例如 `FIXME:` 对应名称 `FIXME`）。保存后的标记默认只读，点击 **Edit** 后才会重新进入编辑状态，避免误点修改配置；卡片处于只读状态时，启用开关仍可直接点击。删除标记前会先弹出确认，删除后还会显示持续 5 秒的 **Undo** 提示，误删可立即恢复。

<img src="docs/assets/marker-config.png" width="520" alt="Marker Highlighter 设置面板">

*设置面板——自定义标记与内置预设。*

## 安装

### 从插件市场安装

打开 **设置 → 第三方插件 → 浏览**，搜索 **Marker Highlighter**，依次点击 **安装** 和 **启用**。

### 手动安装

1. 从最新 GitHub Release 下载 `main.js`、`manifest.json` 和 `styles.css`。
2. 将它们复制到 vault 中的 `.obsidian/plugins/marker-highlighter/` 文件夹。
3. 重新加载 Obsidian，并在 **设置 → 第三方插件** 中启用 **Marker Highlighter**。

## 使用说明

- 在 **设置 → Marker Highlighter** 中添加、编辑、启用或删除标记。界面文案随 Obsidian 语言显示中文或英文（以下以中文界面为例，英文界面对应同名英文标签）。自定义标记和内置预设分别位于两个可折叠区域中；点击 **添加标记** 可新建自定义标记，填写唯一关键字后点击 **保存** 保存；点击 **编辑** 可重新编辑已保存的标记。拖动已保存自定义标记卡片左侧的手柄，可调整自定义标记的显示顺序。
- 在每个标记的 **高亮范围** 字段选择“仅关键字”“整行”或“整段”；在 **匹配规则** 选择“整词”“包含子串”或“仅行首”；在 **左侧指示** 选择“行首短条”或“左侧细线”。无论选择哪种范围，关键字本身都保留原有的彩色标签。
- 在 **同时匹配** 中勾选“代码块”或“行内代码”，可让该标记在这些区域内生效。Frontmatter（笔记属性）与注释始终跳过，代码块与行内代码默认跳过；编辑区、阅读模式和 Marker Tree 中行为一致。
- 如果某个关键字以字母或数字结尾，而不是冒号或其他符号，编辑区会逐条提示它也会匹配正文中的该裸词。点击 **添加冒号** 可追加 `:`，或点击 **忽略** 保持该关键字原样。
- 通过 Ribbon 图标或“打开标记树”命令打开 **标记树** 视图；在视图工具栏中可切换“按标题分组”和“按标记类型分组”。按类型分组时，可通过抓手手柄、行尾 **⋮** 菜单或 `Alt+↑` / `Alt+↓` 调整类型顺序。
- 如果某个关键字是另一个关键字的前缀（跨所有标记），优先级更高的是更长的关键字。
- 在设置页点击 **导出配置** 可复制或下载带版本号的 JSON 备份，包含自定义标记与内置预设；点击 **导入配置** 可粘贴 JSON 或选择文件，预览新增、覆盖与移除的标记（并处理重名与重复关键字冲突），确认后才替换当前标记，取消不会造成任何修改。

## 兼容性

- 支持 Obsidian **1.7.2+**，桌面端与移动端均可使用。
- 不发起任何网络请求，不包含遥测或外部运行时依赖，完全离线运行。

## 开发

```bash
pnpm install        # 安装依赖
pnpm run dev        # 监听改动并重新构建 main.js
pnpm run build      # 类型检查并生成生产构建
pnpm run lint       # 使用 eslint-plugin-obsidianmd 运行 ESLint
pnpm test           # 运行 Vitest 单元测试
```

项目使用 Node.js 24.24.0（见 `.node-version`）和 pnpm 12。架构与贡献说明请参阅 [AGENTS.md](AGENTS.md)。

覆盖全部内置 marker 的示例笔记位于 [`examples/atlas-release-notes.md`](examples/atlas-release-notes.md)，可用于手动测试。

## 许可证

[Apache License 2.0](LICENSE)。项目脚手架基于 [Obsidian sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin)（0BSD）。
