# 发版前审核检查清单（Obsidian 社区插件）

本清单把 Obsidian 官方审核与自动审核（Obsidian Review Bot）的检查项固化到每次发版流程中，依据仓库 `AGENTS.md` 中的参考资料：

- Developer policies：https://docs.obsidian.md/Developer+policies
- Plugin guidelines：https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines
- Submission requirements for plugins：https://docs.obsidian.md/Plugins/Releasing/Submission+requirements+for+plugins
- Obsidian style guide：https://help.obsidian.md/style-guide
- Manifest 校验规则：https://github.com/obsidianmd/obsidian-releases/blob/master/.github/workflows/validate-plugin-entry.yml

**任何一项未通过都不要打 tag、不要发 Release。** 每次发版前必须完成：

```bash
pnpm install --frozen-lockfile
pnpm run release:check
```

`release:check` 依次执行 `build`、`test`、`lint`（ESLint + `scripts/check-css.mjs`）和 `scripts/release-check.mjs`，后者按本文档的 7 个审核类别逐项输出 PASS / FAIL / INFO。GitHub 的 `lint.yml` 每次提交运行同一命令，`release.yml` 在打 tag 后也必须先通过同一命令才会生成 draft Release。

---

## 1. Releases

自动检查 + 人工确认：

- `manifest.json` 必填字段完整：`id`、`name`、`version`、`minAppVersion`、`description`、`author`、`isDesktopOnly`。
- `id` 与 `name` 已发布后不可再改；当前固定为 `marker-highlighter` / `Marker Highlighter`。
- `version` 使用 `x.y.z` 语义化版本；`minAppVersion` 必须是真实最低兼容版本，使用较新 API 时同步提高（当前 `1.7.2`）。
- `package.json` 的 `version` 必须与 `manifest.json` 一致；`versions.json` 必须包含当前版本 → `minAppVersion` 的映射且均为 semver。
- 描述不超过 250 字符、以句号结尾、无 emoji、不以 "This is a plugin" / "A plugin that" 开头、不出现 "Obsidian"。
- 不在 `manifest.json` 放非捐赠用途的 `fundingUrl`；如需接受捐赠只使用 Buy Me A Coffee / GitHub Sponsors 一类服务。
- 保持 `package.json` 名称 `obsidian-marker-highlighter`、许可证 `Apache-2.0`，仓库根目录保留真实 `LICENSE`。
- Git tag 必须与 `manifest.json` 的 `version` 完全一致，**不得带 `v` 前缀**；版本不能落后于已有最新 tag；已发布过的版本不要重复打 tag。
- 生成物 `main.js` 必须被 `.gitignore` 忽略且不提交进仓库；Release 只附带 `main.js`、`manifest.json`、`styles.css` 三个独立资产，由 `release.yml` 创建 **draft** 后人工检查并 Publish。
- 每次版本更新同步 `ROADMAP.md` 的最近发布版本；用户可见变化同步中英文 README 与 Release notes。

## 2. Network requests

自动检查 + 人工确认：

- 默认本地/离线运行；当前插件声明完全离线。源码中禁止出现 `fetch(`、`requestUrl`、`XMLHttpRequest`、`WebSocket`、`EventSource`、`sendBeacon`、`axios`、`http/https.request`、`importScripts` 及硬编码远程 URL。
- 不含任何 `dependencies` 运行时依赖；源码只允许导入相对路径、`obsidian`、`@codemirror/*`。
- 中英文 README 的离线声明需与实现一致（`No network requests` / `不发起任何网络请求`）。
- 如未来确需联网：必须有明确的用户可见功能理由、在设置中说明并默认离线/征得同意、README 披露外发数据与第三方服务、通过 `requestUrl`（或明确说明的浏览器 API），并同步更新本检查规则与审核说明；禁止遥测、隐蔽上报、拉取并执行远程代码。
- 禁止 `eval`、`new Function`、`WebAssembly`、`importScripts`、`window.require` 等远程/动态执行方式。

## 3. Behavior

对应 Plugin guidelines、Submission requirements 与移动端兼容要求：

- 不读取全局 `app` / `window.app`，只使用插件实例的 `this.app` / `plugin.app`。
- 所有事件、DOM 监听、定时器使用 `registerEvent` / `registerDomEvent` / `registerInterval` 等自动清理机制；临时 `window` 拖拽监听必须在结束/取消时移除。
- `onunload()` 不调用 `detachLeavesOfType`；视图通过 `getLeavesOfType()` 获取，`registerView` 不保存视图实例。
- 命令使用稳定的 kebab-case ID，且**不包含插件 ID 前缀**（Obsidian 会自动加前缀）；不设置默认快捷键；需要编辑器的命令按场景使用 `editorCallback` / `editorCheckCallback` 或自行校验。
- 禁止 `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `document.write`；使用 `createEl` / `createDiv` / `createSpan` 等 Obsidian DOM helper，避免原始 `document.createElement`。
- 避免不必要的 `console.log` / `warn` / `info` / `debug`；仅保留错误处理中的 `console.error`。
- 不使用 `workspace.activeLeaf`；通过 `getActiveViewOfType()` / `getLeaf()` / `activeEditor` 获取目标。
- 正则中不使用后行断言（`(?<=` / `(?<!`），兼容 iOS < 16.4。
- `isDesktopOnly: false` 时源码不得导入 Node/Electron API 或使用 `require(` / `process.`；移动端交互不能只依赖 HTML5 Drag and Drop。
- 样式通过 CSS 类 / Obsidian CSS 变量实现，不在 TS 中写死颜色（ESLint `eslint-plugin-obsidianmd` 同时检查此规则与 UI 文案、设置页、生命周期等）；动态尺寸/颜色通过 CSS 变量或 `setCssProps` 传递。
- 不在 `onload` 做耗时全库扫描等重活，保持按需懒初始化与事件节流。
- 删除/重置等破坏性操作保留确认与撤销；所有用户可见文本走 i18n，英文遵循句首大写与 Obsidian style guide。
- 发版前按 `tests/manual-checklist.md` 在 Obsidian 中过一遍 DOM/交互手动回归（桌面端与移动端关键路径）。

## 4. CSS lint（重点硬门禁）

Obsidian 审核会报告类似下面的警告，**即使 `minAppVersion` 高于警告中提到的版本也照样扣分/阻塞审核**：

> Warning: Unexpected browser feature "css-clip-path" is only partially supported by Obsidian 1.6.5 — styles.css:2213

`pnpm run lint` 会依次运行 `scripts/check-css.mjs`（项目自定义 token 规则，输出 `styles.css:line [css-lint/rule]`）和 `scripts/obsidian-css-lint.mjs`（直接调用官方 `stylelint-config-obsidianmd` 配置，内含 `stylelint-no-unsupported-browser-features`，以 Electron 28 作为低于 `minAppVersion` 1.6.5 的最严格可用基线，覆盖 `multicolumn`、`text-decoration`、`css-clip-path`、`color-named`、`:has()` 等 Obsidian 审核 CSS 兼容性告警），任意一项有输出即非零退出。**不要用 stylelint-disable 注释屏蔽，必须修改 CSS。** 规则固定如下：

1. **禁止 `!important`**（任何位置）。用提高选择器特异性（如 `body .notice.cc-notice`）或 CSS 变量覆盖。
2. **禁止 Obsidian CSS lint 标记为不支持/部分支持的属性与特性**：官方 `stylelint-config-obsidianmd` / `stylelint-no-unsupported-browser-features` 已按完整浏览器特性类别拦截（如 `multicolumn` 覆盖 `column-gap`、`columns`、`column-count`、`column-rule*`、`column-span`、`column-fill`、`break-*`，请统一用 `gap` 速记属性；另含 `text-decoration-*`、`css-clip-path`、`css-masks`、`color-named`、`:has()`、`all` 等）；`scripts/check-css.mjs` 作为补充拒绝列表，后续 Obsidian 报告任何未覆盖警告时必须先补进 `scripts/check-css.mjs` 再修复：
   - 多列与断页：`column-gap`、`columns`、`column-count`、`column-width`、`column-rule*`、`column-span`、`column-fill`；`break-before/after/inside`（统一改 `gap`、flex/grid）。
   - `clip-path`：**已因审核警告被禁用**。视觉隐藏用 `position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; white-space: nowrap; border: 0;`（不要再用 `clip-path`，也不要依赖它隐藏文本）。
   - `mask` / `mask-*` / `-webkit-mask*`、`backdrop-filter` / `-webkit-backdrop-filter`。
   - 容器查询：`container`、`container-type`、`container-name` 及 `@container`。
   - 较新 at-rule：`@property`、`@scope`、`@starting-style`、`@view-transition`、`@position-try`、`@layer`。
   - 选择器：`:has()`、`:modal`、`:popover-open`（用状态类名替代）。
   - 颜色函数与相对颜色语法：`oklch()`、`oklab()`、`lch()`、`lab()`、`color()`、`light-dark()`、`color-contrast()`、`rgb/hsl(from ...)`；继续使用 `rgb()` / `rgba()` / `hsl()` / `hsla()` 与 Obsidian CSS 变量。`color-mix()` 已经过审核验证，允许使用。
   - 新视口/容器单位：`dvh`、`dvw`、`svh`、`svw`、`lvh`、`lvw`、`vi`、`vb`、`cqw`、`cqh`、`cqi`、`cqb`、`cqmin`、`cqmax`；改用 `vh` / `vw` / `%`。
   - 属性/值：`field-sizing`、锚点定位（`anchor-name` 等）、`interpolate-size`、`scrollbar-gutter`、滚动驱动动画（`scroll-timeline-*`、`view-timeline-*`、`timeline-scope`）、`offset-path/distance/rotate`、`view-transition-*`、`text-wrap: balance/pretty`、`appearance: base-select`、`subgrid`。
   - 外部资源：`@import` 与 `url(http...)`（样式必须本地自包含，也符合 Network requests 要求）。
3. **样式表结构完整**：`{}` 必须配对；注释与字符串内的示例文本不误报。
4. **不要用 `minAppVersion` 规避 CSS lint**：Obsidian 的 CSS 警告仍会出现在审核结果里；必须移除不兼容特性或换用兼容写法。
5. 若确实需要某个新 CSS 特性：先验证它在本插件支持的桌面/移动 Obsidian 版本上可用且不会触发 CSS lint，再更新 `scripts/check-css.mjs` 允许/拒绝列表与官方 Stylelint 规则覆盖并在本文件记录理由；禁止为了过检查而绕过任一脚本、加 stylelint-disable 或删减检查项。
6. 发版前人工快速扫一遍 `styles.css` 新增规则：无内联硬编码主题色、使用 Obsidian CSS 变量、窄屏/移动端布局正常、焦点可见与触控目标尺寸合理。

## 5. Dependencies

自动检查 + 人工确认：

- `dependencies` 必须为空或不存在；运行时只依赖 Obsidian 提供的 `obsidian`、`@codemirror/*`。
- 第三方包只放在 `devDependencies`（构建、类型、lint、测试）；新增依赖需评估体积、许可证、浏览器兼容性与移动端可用性，避免 Node-only 包。
- `packageManager` 固定版本（`pnpm@12.29.0`），保留 `pnpm-lock.yaml`，CI 使用 `pnpm install --frozen-lockfile`。
- `pnpm-workspace.yaml` 的 `allowBuilds` 仅允许当前必要的 `esbuild`，不随意放开未知包构建脚本。
- 构建产物中除 `obsidian` 与 `@codemirror/*` 外不得出现其他 `require()`；`isDesktopOnly: false` 时不得出现 Node/Electron 外部模块。

## 6. Code obfuscation

自动检查 + 人工确认：

- 保持可读 TypeScript 源码与清晰模块拆分；禁止 `eval`、`new Function`、`WebAssembly`、`atob`/`btoa` 解码隐藏载荷、超长 base64/hex/转义字符串块，以及任何混淆、加密或隐藏逻辑。
- 生产包仅允许标准 esbuild 压缩（`minify: prod`）并保留 "GENERATED/BUNDLED FILE BY ESBUILD" banner；禁止额外压缩器/混淆器。
- 生产构建关闭 sourcemap（`sourcemap: prod ? false`），不发布 `main.js.map`，包内不得出现 `sourceMappingURL` 或内联 source map。
- 不包含自动更新器或运行时下载/注入代码。

## 7. Build verification

自动检查 + 人工确认：

- `pnpm run build` 执行 `tsc -noEmit -skipLibCheck` 与 esbuild 生产构建；构建产物 `main.js` 位于仓库根目录。
- 仓库根目录存在 `main.js`、`manifest.json`、`styles.css`；`main.js` 非空、含 esbuild banner、无 `main.js.map`、无 `sourceMappingURL`。
- `main.js` 的 `require()` 只包含允许的外部模块（`obsidian`、`@codemirror/*`；`isDesktopOnly` 为 false 时禁止 `electron` / Node 模块）。
- `main.js` 比最新源码与配置更新（即确实在检查前重新构建过）。
- Release 工作流从 tag 干净检出，执行 `pnpm install --frozen-lockfile` 与 `pnpm run release:check`，再生成构建来源证明（attestation）并创建包含 `main.js`、`manifest.json`、`styles.css` 的 draft Release。
- 发布前在本地 Obsidian 测试库中用新构建的 `main.js`、`manifest.json`、`styles.css` 重载插件并完成 `tests/manual-checklist.md`；确认 draft Release 资产齐全后再手动 Publish。

---

## 发版操作顺序

1. 完成功能/修复并通过 `pnpm run build && pnpm test && pnpm run lint` 及 `tests/manual-checklist.md`。
2. 更新 `package.json`、`manifest.json`、`versions.json`（以及 `ROADMAP.md` 最近发布版本；用户可见变更同步中英文 README / Release notes）。
3. 运行 `pnpm run release:check`，确认 **0 failed**；检查输出中的 INFO（例如当前版本已打过 tag，则必须先提升版本再发版）。
4. 提交变更后创建与 `manifest.json` 版本一致的 tag（无 `v` 前缀）并推送分支与 tag。
5. 等待 GitHub Actions 生成 draft Release，核对资产为 `main.js`、`manifest.json`、`styles.css` 后手动 Publish；随后在 community.obsidian.md 点击一次 **Check for new releases** 触发目录扫描。
