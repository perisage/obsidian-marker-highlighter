# Marker Highlighter 开发路线图

本文档记录后续维护与开发计划，基于当前主分支状态整理（最近发布版本 `1.15.3`）。
它不是发布说明，也不承诺具体版本号或时间表；每完成一项请同步更新状态并从本文件移除，并在 `AGENTS.md` / 中英文 README 中补充面向用户的说明。

## 当前基线

- 插件 ID：`marker-highlighter`，安装目录 `.obsidian/plugins/marker-highlighter/`，最低 Obsidian `1.7.2`
- 核心能力：字面量关键字高亮（默认不区分大小写，可按标记开启区分大小写；背景色、边框色/宽度、4 种样式预设、圆角）；11 个内置预设（TASK、WIP、FIXME、HACK、BUG、REVIEW、TEST、NOTE、QUESTION、WARN、DEPRECATED，每个标记可匹配多个关键字）；自定义标记；40 色板
- 高亮选项：每个标记可配置高亮范围（仅关键字 / 整行 / 段落）、匹配规则（整词 / 包含子串 / 仅行首）、大小写敏感（默认关闭，仅关键字含大小写字母时显示）、左侧指示（行首短条 / 左侧细线 / 关闭）、内容区域（可逐个开启围栏代码块与行内代码；frontmatter、数学公式与注释始终跳过）
- 三视图统一区域规则：`src/core/regions.ts` 是唯一判定入口，编辑区、阅读模式、Marker Tree 共用；覆盖 frontmatter、注释、围栏代码块（含引用块内）、缩进代码块、行内代码与数学公式（`$...$` / `$$...$$`）；阅读模式链接文字按正文处理
- Marker Tree 侧边栏：支持 `当前笔记 / 全库` 作用域切换。当前笔记按标题分组（默认折叠）或按标记类型分组，工具栏筛选框可按类型名或关键字过滤（大小写不敏感，计数显示匹配数/总数，筛选时不改保存顺序，激活时标题分组自动展开、清空后恢复完整列表与折叠状态）；类型分组支持鼠标/触屏拖动、行尾菜单与 `Alt+↑/↓` 键盘排序，并保存完整类型顺序（含当前笔记未出现的类型）。全库作用域按需分时扫描 vault 中全部 Markdown 笔记并缓存，支持按标记类型、文件夹、标签筛选与关键字/文本搜索，结果按文件分组并分页（`Show more`），点击条目打开对应笔记并定位到行；刷新时就地更新列表。`src/core/tree-model.ts`、`src/core/tree-diff.ts` 与 `src/view/marker-tree-renderer.ts` 使用 keyed 视图模型与签名对比复用节点，刷新后保留滚动位置、焦点与当前高亮条目，并按文件路径（内存中）保留折叠状态。`VaultIndexManager` 作为插件级共享服务按需创建索引器（首次进入 Vault 作用域才分配；仅用当前笔记作用域或从未使用不创建），多视图共享缓存与扫描进度；最后一个 Marker Tree 关闭后 30 分钟无新视图打开即释放缓存并注销维护监听，期间由插件级 vault/metadata/editor 监听只记录待校验路径、不后台扫描；缓存完整后单文件编辑/新建/删除/重命名只按脏路径增量处理，不再枚举或排序全库路径（全量对账仅用于首次建立、匹配规则变化、手动刷新及扫描期间结构变化）；按笔记静默重扫并与缓存比较，只有 marker 结果（文本、类型、位置或标题分组）真正变化才更新缓存并通知视图，无关正文编辑不刷新索引与界面；`metadataCache` 变化只就地同步标签、不重扫标记；重命名直接迁移缓存条目、删除直接移除条目；重开视图时秒开并只校验变化文件。全库扫描由 `src/core/vault-index.ts`、`src/core/vault-index-lifecycle.ts`、`src/view/vault-marker-indexer.ts` 与 `src/view/vault-index-manager.ts` 负责
- 笔记内快捷导航与插入：命令 `Jump to next marker` / `Jump to previous marker`（可绑定快捷键，支持实时预览、源码模式与阅读模式，首尾循环）；`Insert marker…` 在光标处插入（可选已启用关键字列表或自定义输入，单行选区预填关键字）；`Wrap selection as marker…` 将选中文本包装为 `TODO: 选中内容` 并保持选区与方向；编辑器右键菜单提供两项入口；全部通过范围替换完成，保留原生撤销栈
- 设置页：中英文界面随 Obsidian 语言切换（`src/i18n`，`zh*` → 中文，其余 → 英文；标记名与关键字不翻译）；自定义标记与内置预设分区展示，操作按钮位于各自分区标题内；内置预设默认锁定，可解锁编辑；关键字芯片编辑与名称校验；自定义卡片支持鼠标/触屏拖动排序；`Reset to Defaults` 确认前列出具体影响范围并保留自定义标记；支持复制或下载带版本号的配置 JSON，可通过粘贴 JSON 或选择文件导入，导入前列出新增 / 覆盖 / 移除差异并处理重名与重复关键字冲突；删除有确认与 5 秒 Undo；预设与默认定义不一致时设置页显示一次性可关闭的升级提示并可直达 `Reset to Defaults`；设置页内置匹配测试面板：输入示例文本即时列出命中位置（行/列）、标记、关键字、优先级与区分大小写标记，并提示重复关键字与被更高优先级覆盖的匹配，与编辑器共用 `buildMatcher`/共享扫描器且不写入任何设置；已拆分为 `tab.ts` 外壳、`markers/controller.ts`、`markers/sections.ts`、`markers/editor.ts`、`markers/match-tester.ts`、`markers/drag.ts`、`markers/definitions.ts`、`search.ts`、`controls/` 与 `modals.ts`
- 设置搜索（Obsidian 1.13+）：声明式定义细分到分区标题（别名包含 Add Marker / Reset to Defaults / Edit Presets）与每个自定义标记、内置预设，并包含独立的 Match tester 定义（索引匹配测试与大小写敏感别名）；索引名称、关键字与中英文别名（概览另含 Export Config / Import Config 及导出导入搜索词）；1.7.2–1.12 走 `display()` 回退
- 匹配实现要点：启用关键字按较长优先（同长度按配置顺序）获得唯一优先级；默认不区分大小写与区分大小写关键字分别编译为正则流，由共享 `scanMatcherMatches` 合并、去重叠后供编辑区、阅读模式、Marker Tree 与匹配测试器共用；默认整词边界仅对 ASCII `[A-Za-z0-9_]` 生效；不自动补加或去掉冒号
- 质量现状：`pnpm run build`、`pnpm test`（171 个 Vitest 用例，含核心逻辑、交互纯函数、配置导入导出、Marker Tree 筛选与视图模型/keyed diff、全库索引过滤与缓存计划及生命周期、全库索引器脏路径快速校验与竞态、全库扫描结果比较、标签就地同步、长笔记与 300 笔记性能基准、匹配测试与大小写敏感、i18n、CSS lint 守卫）、`pnpm run lint` 通过（0 errors、0 warnings）；`scripts/check-css.mjs` 已接入 lint，禁止 `!important` 及 Obsidian CSS lint 标记为部分支持/不兼容的特性（如 `clip-path`、`:has()`、容器查询等）；`pnpm run release:check` 串联构建、测试、lint 与 `scripts/release-check.mjs`，按 `docs/release-checklist.md` 覆盖 Releases、Network requests、Behavior、CSS lint、Dependencies、Code obfuscation 与 Build verification 七类发版审核检查

## 设计约束

- **非破坏性**：高亮只作用于显示层，不修改笔记原文；任何改写原文的动作都必须是显式操作且可撤销。
- **离线与隐私**：不发起网络请求，不包含遥测、外部运行时依赖或自动更新器。
- **向后兼容（方案 A）**：`data.json` 仅保留针对已发布 1.14.x 字段的最小转换（`keyword` → `keywords`、`ignoreKeywordWarning` → `ignoredKeywordWarnings`、缺 `name` 时按关键字派生并保证唯一）；不再自动迁移预设列表、不设预设种子版本，也不映射旧 `treeTypeOrder` 键。旧预设需通过 `Reset to Defaults` 应用新列表（保留自定义标记并规避关键字冲突）；新增设置项仍需有默认值。
- **跨端**：`isDesktopOnly: false`，新交互必须同时在桌面端和移动端可用（拖拽不能只依赖 HTML5 Drag and Drop）。
- **可访问性**：新控件需有可读标签与合理的触控目标尺寸。
- **样式与发版审查**：禁止在 `styles.css` 使用 `!important`，也禁止 Obsidian CSS lint 标记为部分支持/不支持的 CSS 特性（`clip-path`、`:has()`、容器查询、现代视口单位等，完整列表见 `docs/release-checklist.md` 与 `scripts/check-css.mjs`）；通过提高选择器优先级或 CSS 变量覆盖样式。每次发版前必须运行 `pnpm run release:check` 并确保全部通过（覆盖 Releases / Network requests / Behavior / CSS lint / Dependencies / Code obfuscation / Build verification）。

---

## 待评估的优化项

以下为 `1.15.3` 之后对启动速度、运行时性能、内存安全与代码规范做只读审查后整理的候选优化项，均**待评估**；逐项审核通过后再实施，完成后从本清单移除并同步到「当前基线」。

### P0：优先收益

- **P0-2 全库扫描进度每 60ms 触发完整筛选与渲染**（`src/view/marker-tree-view.ts`、`src/core/vault-index.ts`）：`handleVaultProgress` 每 60ms 调 `renderVaultFromCache()`，每次都会排序全部缓存条目、重新规范化全部标签、`collectVaultFacets()`、`filterVaultEntries()` 再次排序并统计总数。计划：扫描期间进度只更新状态/计数，列表重绘降频或仅在阶段结束执行；缓存排序结果与已规范化标签，避免重复排序和重复规范化。
- **P0-3 文本扫描热路径反复创建正则与样式字符串**（`src/core/keyword.ts`、`src/core/collect.ts`、`src/editor/codemirror.ts`、`src/editor/reading-view.ts`）：`scanMatcherMatches()` 每次克隆正则，逐命中/逐行重复计算样式、class 与规范化 scope/indicator，`matcherHasPattern()` 位于逐行循环内。计划：复用 `compiled.regexp`（扫描前重置 `lastIndex`）、构建 matcher 时预计算样式与归一化字段、将模式检查移出循环。

### P1：值得关注

- **P1-1 批量读取时逐文件枚举打开的标签页**（`src/view/vault-marker-indexer.ts` 的 `readText()`）：每个文件遍历 `workspace.getLeavesOfType('markdown')`。计划：每轮扫描开始前构建一次路径到打开笔记文本的映射，仍优先使用未保存的 `getViewData()`，其余走 `cachedRead()`。
- **P1-2 编辑区每次改动都分析整篇文档区域**（`src/editor/codemirror.ts`）：`docChanged` 时复制全部行并执行 `analyzeMarkdownLines()`，但装饰仅处理可视区域。计划：先补长文档基准，再选择增量区域分析或按行块缓存并重算受影响块。
- **P1-3 设置保存与刷新粒度过粗**（`src/main.ts`、`src/settings/markers/controller.ts`、`src/view/marker-tree-view.ts`）：`refreshHighlights()` 每次重建 matcher、遍历视图、重渲染阅读视图并立即保存；部分纯树视图偏好也直接保存。计划：区分标记配置与树偏好两类变更，树偏好只保存不重建 matcher/不刷新视图；设置保存改为防抖并仅在关闭/卸载时立即落盘。

### P2：低风险整理

- **P2-1 缓存内存与引用清理**（`src/core/vault-index.ts`、`src/core/collect.ts`、`src/main.ts`、`src/core/ui-state.ts`）：缓存条目同时保存 `matched`、`rest`、`summary`、`fullLine`，其中 `rest` 与 `fullLine` 冗余；`lastMarkdownView` 在活动标签变为非 Markdown 或原标签关闭后不会置空；`MarkerTreeExpansionStore` 按访问过的笔记路径持续累积。计划：移除冗余字段，确认视图仍存在于 workspace，必要时为展开状态加容量上限。
- **P2-2 设置页部分监听与定时器缺少显式清理及多窗口适配**（`src/settings/controls/color-control.ts`、`number-stepper.ts`、`src/settings/markers/controller.ts`）：全局 `document` 监听未基于 `anchor.ownerDocument`；长按定时器仅在指针释放时清理，设置页重绘/关闭无 `dispose()`；`scheduleFocus()` 的 `setTimeout` 未跟踪。计划：按 `ownerDocument`/`doc.win` 注册并清理，增加显式 `dispose()`。
- **P2-3 样式表少量硬编码颜色**（`styles.css`）：开关圆点的 `#ffffff`、多处黑色 `rgba()` 阴影/内描边未跟随主题。计划：改用 `var(--text-on-accent)`、`var(--shadow-s/--shadow-l)` 或 `color-mix()`，保留有意的彩虹渐变。

## 版本与发布约定

- 新功能通常提升 minor 版本（如 `1.15.0`）；纯修复提升 patch 版本（如 `1.14.2`、`1.15.1`）。
- 发布流程遵循 `AGENTS.md` 与 `docs/release-checklist.md`：更新 `package.json`、`manifest.json`、`versions.json`，运行 `pnpm run release:check` 并确保 0 failed，打不带 `v` 前缀的版本 tag，推送后由 GitHub Actions 生成 draft Release，手动 Publish。
- 上架后的新版本不需要重新向社区目录提交；目录会自动发现新 Release，但建议发布后在 community.obsidian.md 点击一次 **Check for new releases** 立即触发扫描。
- 涉及用户可见行为变化时，同步更新 `README.md` 与 `README.zh-CN.md`，并在 Release notes 中说明；破坏性配置变更需写迁移说明。
