# Marker Highlighter

[English](README.md) | 简体中文

为笔记中的标记关键字（如 `TODO:`、`FIXME:`、`WIP:`、`BUG:`、`NOTE:`，或你自定义的关键字）添加彩色样式——**不会修改笔记原文**。**Marker Tree** 侧边栏可汇总当前笔记或整个 vault 中的标记。

![浅色模式下的 Marker Highlighter](docs/assets/marker-light.png)

![深色模式下的 Marker Highlighter](docs/assets/marker-dark.png)

*浅色与深色模式——编辑区标记高亮与 Marker Tree 侧边栏。*

## 功能特性

- **全模式高亮** — 在实时预览、源码模式和阅读模式中均会生效，共用同一套内容区域规则，跳过 frontmatter、代码块、数学公式与注释（每个标记可单独开启代码区域匹配）。
- **可配置的标记** — 提供 11 个内置预设，也可自定义标记；支持关键字、样式、颜色、边框、高亮范围（关键字、整行或整段）、左侧指示、匹配规则、区分大小写与启用开关。
- **Marker Tree** — 当前笔记可按标题或标记类型分组，支持筛选、点击跳转与调整类型顺序。切换到 **全库** 作用域可搜索全部 Markdown 笔记，按类型、文件夹和标签筛选并分页。全库索引按需建立、增量更新，并在最后一个 Marker Tree 关闭 30 分钟后释放。
- **导航与插入** — 命令面板与编辑器右键菜单提供 **跳转到下一个标记**、**跳转到上一个标记**、**插入标记…** 与 **将选中文本包装为标记…**。
- **排除规则** — 在 **设置 → Marker Highlighter → 排除规则** 中支持两种排除方式（每条规则可选不参与高亮、不参与统计或两者都不参与）：
    - **路径规则** — 按目录或文件匹配，填写匹配模式、规则类型（目录或文件）和排除方式：
        - 目录：不含斜杠的目录名（如 `raw_paper`）匹配库内任意层级的同名目录；相对库根目录的完整路径（如 `40_paper_daily/raw_paper`）只匹配该目录及子目录；也支持正则表达式。
        - 文件：不含斜杠时匹配完整文件名或去扩展名文件名；含正则语法或斜杠时按正则表达式匹配笔记路径、文件名与去扩展名文件名（如 `arxiv_papers_.*(html|rss)`）。
    - **行内 `!` 抑制** — 关键字前紧贴 `!`（如 `!Task:`）时该处按普通文本处理，不高亮也不统计；`!` 必须直接紧邻关键字（`! Task:`、`!-Task:`、`![Task:]` 不会被抑制）。默认开启，可在排除规则分区顶部的开关关闭。
    - 被排除的笔记在编辑区、阅读模式、Marker Tree 当前笔记/全库统计与标记导航中都会被跳过。
- **设置工具** — **匹配测试**、Obsidian 1.13+ 设置搜索、带影响预览的 **恢复默认预设**，以及应用前先预览差异的 JSON **导出 / 导入配置**。界面支持英文与简体中文。

## Marker Tree

**当前笔记——按标题分组**

<img src="docs/assets/marker-tree-note-by-heading.png" width="520" alt="Marker Tree 按标题分组">

**当前笔记——按标记类型分组**

<img src="docs/assets/marker-tree-note-by-type.png" width="520" alt="Marker Tree 按标记类型分组">

**全库作用域**

<img src="docs/assets/marker-tree-vault.png" width="520" alt="Marker Tree 全库作用域">

## 安装

### 从插件市场安装

打开 **设置 → 第三方插件 → 浏览**，搜索 **Marker Highlighter**，依次点击 **安装** 和 **启用**。

### 手动安装

1. 从最新 GitHub Release 下载 `main.js`、`manifest.json` 和 `styles.css`。
2. 将它们复制到 vault 中的 `.obsidian/plugins/marker-highlighter/` 文件夹。
3. 重新加载 Obsidian，在 **设置 → 第三方插件** 中启用 **Marker Highlighter**。

## 使用说明

- 在 **设置 → Marker Highlighter** 中配置标记；可通过 **匹配测试** 与 **导出 / 导入配置** 先预览效果或变更，再应用设置。
- 通过 Ribbon 图标或命令打开 **Marker Tree**，在 **当前笔记** 与 **全库** 间切换，点击任意条目即可跳转；全库作用域下可用筛选框、搜索框与 **显示更多** 缩小结果范围。
- 在命令面板或编辑器右键菜单中使用标记相关命令，可在 **设置 → 快捷键** 中为它们绑定快捷键。

<img src="docs/assets/marker-config.png" width="520" alt="Marker Highlighter 设置面板">

*设置面板——自定义标记与内置预设。*

## 示例 Vault

[`examples`](examples) 目录本身就是一个可直接打开的 Obsidian 示例 vault（仅包含 Markdown 笔记），其中包含上文截图所用的笔记。在 Obsidian 的仓库切换器中选择 **打开文件夹作为仓库**（Open folder as vault）并选中 `examples`，然后安装并启用 **Marker Highlighter**——可从第三方插件市场安装，也可将 Release 中的文件复制到 `examples/.obsidian/plugins/marker-highlighter/`。打开 `Dev`、`Atlas` 下的笔记，即可体验高亮、Marker Tree 的两种分组以及全库作用域。

## 兼容性

- 支持 Obsidian **1.7.2+**，桌面端与移动端均可使用。
- 不发起任何网络请求，不包含遥测或外部运行时依赖，完全离线运行。

## 开发

```bash
pnpm install             # 安装依赖
pnpm run dev             # 监听改动并重新构建 main.js
pnpm run build           # 类型检查并生成生产构建
pnpm run lint            # ESLint + Obsidian CSS lint 检查
pnpm test                # Vitest 单元测试
pnpm run release:check   # 完整发版前审核检查
```

项目使用 Node.js 24.24.0（见 `.node-version`）和 pnpm 12。架构与贡献说明请参阅 [AGENTS.md](AGENTS.md)。

## 许可证

[Apache License 2.0](LICENSE)。项目脚手架基于 [Obsidian sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin)（0BSD）。
