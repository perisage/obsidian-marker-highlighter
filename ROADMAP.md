# Marker Highlighter 开发路线图

本文档记录后续维护与开发计划，基于当前主分支状态整理（最近发布版本 `1.15.7`）。
它不是发布说明，也不承诺具体版本号或时间表；每完成一项请同步更新状态并从本文件移除，并在 `AGENTS.md` / 中英文 README 中补充面向用户的说明。

## 当前基线

- 插件 ID：`marker-highlighter`，安装目录 `.obsidian/plugins/marker-highlighter/`，最低 Obsidian `1.7.2`
- 核心能力：字面量关键字高亮（默认不区分大小写，可按标记开启区分大小写；背景色、边框色/宽度、4 种样式预设、圆角）；11 个内置预设（TASK、WIP、FIXME、HACK、BUG、REVIEW、TEST、NOTE、QUESTION、WARN、DEPRECATED，每个标记可匹配多个关键字）；自定义标记；40 色板
- 高亮选项：每个标记可配置高亮范围（仅关键字 / 整行 / 段落）、匹配规则（整词 / 包含子串 / 仅行首）、大小写敏感（默认关闭，仅关键字含大小写字母时显示）、左侧指示（行首短条 / 左侧细线 / 关闭）、内容区域（可逐个开启围栏代码块与行内代码；frontmatter、数学公式与注释始终跳过）
- 三视图统一区域规则：`src/core/regions.ts` 是唯一判定入口，编辑区、阅读模式、Marker Tree 共用（编辑区通过块级 `RegionAnalysisCache` 增量重算受影响区域并在状态收敛后复用后续缓存，未闭合 frontmatter 回退全量）；覆盖 frontmatter、注释、围栏代码块（含引用块内）、缩进代码块、行内代码与数学公式（`$...$` / `$$...$$`）；阅读模式链接文字按正文处理
- Marker Tree 侧边栏：支持 `当前笔记 / 全库` 作用域切换。当前笔记按标题分组（默认折叠）或按标记类型分组，工具栏筛选框可按类型名或关键字过滤（大小写不敏感，计数显示匹配数/总数，筛选时不改保存顺序，激活时标题分组自动展开、清空后恢复完整列表与折叠状态）；类型分组支持鼠标/触屏拖动、行尾菜单与 `Alt+↑/↓` 键盘排序，并保存完整类型顺序（含当前笔记未出现的类型）。全库作用域按需分时扫描 vault 中全部 Markdown 笔记并缓存（每轮读取前只对打开的标签页取一次快照，优先未保存的编辑器内容，其余走 `cachedRead()`），支持按标记类型、文件夹、标签筛选与关键字/文本搜索，结果按文件分组并分页（`Show more`），点击条目打开对应笔记并定位到行；刷新时就地更新列表（扫描进度只节流刷新计数，列表、筛选与 facets 仅在扫描完成或用户主动操作时重算；`VaultScanCache` 增量维护按路径有序的只读快照并在入库时规范化标签，筛选与 facets 不再重复排序/规范化；缓存条目只保留 `matched`/`summary`，Vault 文本搜索按清洗后的摘要、标记关键字与路径/文件名匹配）。`src/core/tree-model.ts`、`src/core/tree-diff.ts` 与 `src/view/marker-tree-renderer.ts` 使用 keyed 视图模型与签名对比复用节点，刷新后保留滚动位置、焦点与当前高亮条目，并按文件路径（内存中，LRU 上限 100 篇）保留折叠状态。`VaultIndexManager` 作为插件级共享服务按需创建索引器（首次进入 Vault 作用域才分配；仅用当前笔记作用域或从未使用不创建），多视图共享缓存与扫描进度；最后一个 Marker Tree 关闭后 30 分钟无新视图打开即释放缓存并注销维护监听，期间由插件级 vault/metadata/editor 监听只记录待校验路径、不后台扫描；缓存完整后单文件编辑/新建/删除/重命名只按脏路径增量处理，不再枚举或排序全库路径（全量对账仅用于首次建立、匹配规则变化、手动刷新及扫描期间结构变化）；按笔记静默重扫并与缓存比较，只有 marker 结果（文本、类型、位置或标题分组）真正变化才更新缓存并通知视图，无关正文编辑不刷新索引与界面；`metadataCache` 变化只就地同步标签、不重扫标记；重命名直接迁移缓存条目、删除直接移除条目；重开视图时秒开并只校验变化文件。全库扫描由 `src/core/vault-index.ts`、`src/core/vault-index-lifecycle.ts`、`src/view/vault-marker-indexer.ts` 与 `src/view/vault-index-manager.ts` 负责
- 笔记内快捷导航与插入：命令 `Jump to next marker` / `Jump to previous marker`（可绑定快捷键，支持实时预览、源码模式与阅读模式，首尾循环）；`Insert marker…` 在光标处插入（可选已启用关键字列表或自定义输入，单行选区预填关键字）；`Wrap selection as marker…` 将选中文本包装为 `TODO: 选中内容` 并保持选区与方向；编辑器右键菜单提供两项入口；全部通过范围替换完成，保留原生撤销栈
- 设置页多窗口与清理：色块弹层按 `anchor.ownerDocument` 监听外部交互；数字步进器与自定义卡片拖动按元素所属 `ownerDocument`/`defaultView` 注册与清理监听和定时器，并在设置页重绘/关闭时通过 `dispose()` 释放；
- 行内抑制：关键字前紧贴 `!`（如 `!Task:`、`!TODO:`）时该处视为普通文本，不参与高亮与统计；由全局设置 `suppressWithBang` 控制，默认开启，开关位于 **Exclusions** 分区顶部；`!` 必须直接紧邻关键字（`! Task:`、`!-Task:`、`![Task:]` 不抑制，`![Task: x](url)` 中 `!` 与关键字之间隔着 `[` 也不抑制）；扫描层 `scanMatcherMatches` 统一过滤，编辑区、阅读模式、Marker Tree、匹配测试器与导航命令一致。
- 排除规则：设置页 **Exclusions** 独立分区，统一规则列表（匹配模式 + 目录/文件类型下拉 + 不参与高亮/不参与统计/两者下拉），目录规则（纯目录名匹配任意层级同名目录，相对根目录完整路径精确匹配该目录及子目录，也支持正则）与文件规则（正则匹配路径/文件名/去扩展名文件名，并兼容 `*` 通配写法）；编辑区、阅读模式、导航命令、Marker Tree 当前笔记与全库统计共用 `src/core/exclusions.ts` 的判定，全库索引对排除统计的笔记不入缓存并在规则变更时增量核对。
- 活跃笔记引用：`lastMarkdownView` 在活动标签切换到非 Markdown 且原标签已关闭时置空，`getCurrentMarkdownView()` 回退到其它打开笔记不持有已关闭视图。
- 设置页：中英文界面随 Obsidian 语言切换（`src/i18n`，`zh*` → 中文，其余 → 英文；标记名与关键字不翻译）；设置写入由 `DebouncedSaver`（`src/core/debounced-save.ts`）防抖 250ms 并串行落盘，关闭设置页、插件卸载或应用退出时立即 flush；标记配置变化经 `scheduleRefresh()` 重建 matcher 并刷新三视图，纯树视图偏好（`treeMode`、`treeTypeOrder`、`treeDismissed`）只排保存与本地树刷新、不重建 matcher 也不重刷高亮；自定义标记与内置预设分区展示，操作按钮位于各自分区标题内；内置预设默认锁定，可解锁编辑；关键字芯片编辑与名称校验；自定义卡片支持鼠标/触屏拖动排序；`Reset to Defaults` 确认前列出具体影响范围并保留自定义标记；支持复制或下载带版本号的配置 JSON，可通过粘贴 JSON 或选择文件导入，导入前列出新增 / 覆盖 / 移除差异并处理重名与重复关键字冲突；删除有确认与 5 秒 Undo；预设与默认定义不一致时设置页显示一次性可关闭的升级提示并可直达 `Reset to Defaults`；设置页内置匹配测试面板：输入示例文本即时列出命中位置（行/列）、标记、关键字、优先级与区分大小写标记，并提示重复关键字与被更高优先级覆盖的匹配，与编辑器共用 `buildMatcher`/共享扫描器且不写入任何设置；已拆分为 `tab.ts` 外壳、`markers/controller.ts`、`markers/sections.ts`、`markers/editor.ts`、`markers/match-tester.ts`、`markers/drag.ts`、`markers/definitions.ts`、`search.ts`、`controls/` 与 `modals.ts`
- 设置搜索（Obsidian 1.13+）：声明式定义细分到分区标题（别名包含 Add Marker / Reset to Defaults / Edit Presets）与每个自定义标记、内置预设，并包含独立的 Match tester 定义（索引匹配测试与大小写敏感别名）；索引名称、关键字与中英文别名（概览另含 Export Config / Import Config 及导出导入搜索词）；1.7.2–1.12 走 `display()` 回退
- 匹配实现要点：启用关键字按较长优先（同长度按配置顺序）获得唯一优先级；默认不区分大小写与区分大小写关键字分别编译为正则流，由共享 `scanMatcherMatches` 合并、去重叠后供编辑区、阅读模式、Marker Tree 与匹配测试器共用；`buildMatcher()` 为每个标记预计算 `entry.visual`（规范化后的 `scope`/`indicator` 与 `className`/`inlineStyle`），各视图命中时直接复用；`scanMatcherMatches()` 直接复用编译后的全局正则流（每次扫描前与 `finally` 重置 `lastIndex`，仅缺少 `g` 时克隆回退），收集器/编辑区/阅读模式/测试器每行只扫描一次、无重复预检，`matcherHasPattern()` 移出逐行循环；匹配测试器按 entry 预编译覆盖检测正则并逐行重置 `lastIndex`；默认整词边界仅对 ASCII `[A-Za-z0-9_]` 生效；不自动补加或去掉冒号
- 质量现状：`pnpm run build`、`pnpm test`（240 个 Vitest 用例，含核心逻辑、交互纯函数、配置导入导出、防抖保存调度与串行 flush、Marker Tree 筛选与视图模型/keyed diff、全库索引过滤与缓存计划及生命周期、全库索引器脏路径快速校验与竞态、全库扫描结果比较、标签就地同步、长笔记重复扫描、编辑区区域增量缓存与块级状态传播、ChangeSet 行范围映射、长笔记增量区域分析基准、300 笔记与 3000 笔记缓存快照性能基准、匹配测试与大小写敏感、i18n、CSS lint 守卫）、`pnpm run lint` 通过（0 errors、0 warnings）；`scripts/check-css.mjs` 已接入 lint，禁止 `!important` 及 Obsidian CSS lint 标记为部分支持/不兼容的特性（如 `clip-path`、`:has()`、容器查询等）；`pnpm run release:check` 串联构建、测试、lint 与 `scripts/release-check.mjs`，按 `docs/release-checklist.md` 覆盖 Releases、Network requests、Behavior、CSS lint、Dependencies、Code obfuscation 与 Build verification 七类发版审核检查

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

_(暂无未完成项，已全部完成。)_


## 版本与发布约定

- 新功能通常提升 minor 版本（如 `1.15.0`）；纯修复提升 patch 版本（如 `1.14.2`、`1.15.1`）。
- 发布流程遵循 `AGENTS.md` 与 `docs/release-checklist.md`：更新 `package.json`、`manifest.json`、`versions.json`，运行 `pnpm run release:check` 并确保 0 failed，打不带 `v` 前缀的版本 tag，推送后由 GitHub Actions 生成 draft Release，手动 Publish。
- 上架后的新版本不需要重新向社区目录提交；目录会自动发现新 Release，但建议发布后在 community.obsidian.md 点击一次 **Check for new releases** 立即触发扫描。
- 涉及用户可见行为变化时，同步更新 `README.md` 与 `README.zh-CN.md`，并在 Release notes 中说明；破坏性配置变更需写迁移说明。
