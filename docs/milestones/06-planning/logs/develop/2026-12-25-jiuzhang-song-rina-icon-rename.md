# 02 单个图标改名

- 角色：开发
- 人员：Rina
- 里程碑：06-planning
- 关联：第六期候选需求 02 单个图标改名
- 跳过环节：产品（需求已记录于本期需求文档第 02 项及用户指令）；设计（统一沿用既有 AI 编辑区 `<details class="rename">` 点击显示名称展开编辑交互，属低风险交互统一）

## 2026-12-25 19:40 统一已上传与制作图标的单个改名交互

- 分支：master
- 状态：待验证｜已完成工作台草稿检查器与 AI 创作/编辑区统一的点击显示名称展开改名交互并补充单测，类型检查、构建及增量单测自检全部通过｜尚未在真实浏览器执行交互与回归 E2E，正式测试后续统一安排｜测试（核验已上传图标在草稿检查器点击顶栏或「显示名称 · 当前名」展开改名保存/放弃/Esc 收起、AI 创作多方案各自独立改名入库、AI 编辑仅改名保存与空显示名回退行为）

### 过程

1. 抽出共享组件 `apps/web/src/components/workbench/IconRenameControl.vue` 与纯逻辑工具 `apps/web/src/components/workbench/icon-rename.ts`：
   - 沿用 AI 编辑区 `<details class="rename">` 点击「显示名称 · 当前名」展开 `<input>`（最长 40 字符、展开时自动聚焦输入框、`Esc` 阻止冒泡并收起焦点回到摘要项、`Enter` 触发保存），提供 `normalizeIconDisplayName`、`resolveIconDisplayName`、`isDisplayNameChanged` 与 `resolveCommitDisplayName`。
2. 统一 AI 工作区（创作与编辑两态）：
   - 在 `ai-canvas.ts` 中为每枚候选独立拷贝 `candidate` 并保留 `initialName` 作为清空后的回退值。
   - 在 `AiWorkspace.vue` 与 `AiConversation.vue` 中对 `editing`（AI 调整已有图标）与 `!editing && subject`（AI 创作新生成候选）均挂载 `IconRenameControl`，每枚候选独立编辑显示名称，并实时同步至摘要、左侧对话标题、画布顶部标题、候选卡片、已选标签及草稿入库/保存；切换候选时自动收起输入框，已加入草稿的候选禁用名称编辑；编辑已有图标仅改名时不再附带未变更的 `adjustment` 字段。
3. 统一项目工作台草稿检查器：
   - 在 `IconInspectorPanel.vue` 可编辑模式下将原常驻显示的显示名称输入框替换为 `IconRenameControl`，并支持点击检查器顶栏图标显示名联动展开并聚焦改名输入框；只读态（项目使用页及已归档项目）仍保持静态只读文本。
   - 修复原 `IconInspectorPanel.vue` 在图标 `displayName` 为空时误将 `slug` 回退值判为未保存修改的缺陷，并支持 `Enter` 快捷保存、保存成功/切换图标/放弃修改自动收起改名区域。
   - `ProjectWorkbenchView.vue` 的保存提示回退（`latest.displayName || latest.slug`）及已发布项目草稿状态同步已在同分支并行提交中先期合入。

### 改动文件

- `apps/web/src/components/workbench/icon-rename.ts`（新增）
- `apps/web/src/components/workbench/icon-rename.test.ts`（新增）
- `apps/web/src/components/workbench/IconRenameControl.vue`（新增）
- `apps/web/src/components/workbench/ai-canvas.ts`
- `apps/web/src/components/workbench/ai-canvas.test.ts`
- `apps/web/src/components/workbench/AiConversation.vue`
- `apps/web/src/components/workbench/AiWorkspace.vue`
- `apps/web/src/components/workbench/ai-workspace.css`
- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `docs/milestones/06-planning/logs/develop/2026-12-25-jiuzhang-song-rina-icon-rename.md`（本日志）

### 检查结果

- `pnpm typecheck`（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）：全部工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过。
- `pnpm build`：全部工作区构建通过（Vite 常规提示前端主包大于 500 kB）。

### 自检结果

- 增量单元测试：`pnpm test apps/web/src/components/workbench/icon-rename.test.ts apps/web/src/components/workbench/ai-canvas.test.ts apps/web/src/components/workbench/ai-selection.test.ts apps/web/src/components/workbench/inspector-optical.test.ts apps/server/src/modules/icons/icons.test.ts` → **5 个测试文件、34 项用例全部通过**。
- 覆盖点：名称去首尾空白与 40 字上限、空显示名回退不误判脏态、新建候选回退、多候选独立改名与原对象隔离、`IconRenameControl` 在草稿检查器与 AI 创作/编辑双端交互与测试钩子一致性、服务端图标更新接口回归。
- 未执行全量单测与 E2E（按开发分工及用户指示，正式测试后续统一安排）。开工前工作区已存在无关未暂存文件（第五期设计归档清理），未纳入本次提交。

## 2026-12-25 19:53 补齐英文标识点击编辑入口并与显示名称独立保存

- 分支：master
- 状态：待验证｜已保留显示名称编辑并补齐英文标识点击展开编辑入口（工作台草稿检查器与 AI 创作/编辑双端一致），改一个字段时另一个保持不变，英文标识沿用既有格式校验、重名检查与历史标识复用确认，保存后即时更新界面；类型检查、构建及增量单测自检全部通过｜尚未在真实浏览器执行端到端验证，正式测试后续统一安排｜测试（核验仅改显示名称不改英文标识、仅改英文标识不改显示名称、非法格式与项目重名实时拦阻、历史标识复用确认、保存后草稿网格/类名/HTML/SVG 路径/元信息同步刷新，以及 AI 创作与 AI 编辑区的英文标识独立编辑）

### 过程

1. 扩展共享控件与校验工具：
   - 在 `apps/web/src/components/workbench/icon-rename.ts` 中新增 `ICON_SLUG_MAX_LENGTH`、`normalizeIconSlug`、`isIconSlugChanged`、`validateIconSlugEdit`（直接复用 `@rinova/shared` 的 `iconSlugSchema` 校验格式并执行项目内重名检查）与 `buildIndependentRenamePayload`（仅输出发生改动的字段，确保改一个字段时另一个不变）。
   - 在 `apps/web/src/components/workbench/IconRenameControl.vue` 中增加 `label`、`maxlength`、`mono`、`autocomplete`、`spellcheck`、`error`、`hint` 与 `#extra` 插槽，保持「显示名称」原有交互不变，并支持「英文标识」共用同一套点击摘要展开编辑的交互。
2. 更新工作台草稿检查器与视图：
   - 在 `IconInspectorPanel.vue` 中保留「显示名称」点击编辑（含顶栏图标名联动），新增独立的「英文标识 · 当前标识」点击编辑入口（含底部元信息区点击联动）；编辑英文标识时实时做格式校验与同项目重名检测，遇到服务端 `409 ICON_SLUG_CONFLICT` 或 `409 SLUG_HISTORY_CONFIRMATION_REQUIRED` 时自动展开标识编辑区展示提示与历史复用确认框；监听 `props.icon?.slug` 变更并在保存成功后自动收起编辑区，同步刷新类名、HTML 引用、SVG 路径与元信息。
   - 在 `ProjectWorkbenchView.vue` 中向检查器传入同项目其他图标的 `existingSlugs`，在 `saveInspectorPatch` 中按字段差异独立提交 `slug` / `displayName` / `keywords`，保存后刷新草稿列表（同步更新网格、tooltip、`data-icon-slug`、类名与路由 `icon` 参数）。
3. 更新 AI 工作区（创作与编辑两态）：
   - 在 `ai-canvas.ts` 为每枚候选保留 `initialSlug` 与 `slugTouched`；在 `AiWorkspace.vue` 中紧邻「显示名称」增加独立的「英文标识」点击编辑入口，编辑已有图标与新建候选均可独立改名/改标识并执行格式与重名校验（含同批次候选重名与服务端冲突/历史标识复用确认），保存后触发项目重载刷新界面。
4. 同步更新 `docs/milestones/06-planning/开发任务.md`。

### 改动文件

- `apps/web/src/components/workbench/icon-rename.ts`
- `apps/web/src/components/workbench/icon-rename.test.ts`
- `apps/web/src/components/workbench/IconRenameControl.vue`
- `apps/web/src/components/workbench/ai-canvas.ts`
- `apps/web/src/components/workbench/ai-canvas.test.ts`
- `apps/web/src/components/workbench/AiWorkspace.vue`
- `apps/web/src/components/workbench/ai-workspace.css`
- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `docs/milestones/06-planning/开发任务.md`
- `docs/milestones/06-planning/logs/develop/2026-12-25-jiuzhang-song-rina-icon-rename.md`（本日志）

### 检查结果

- `pnpm typecheck`（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）：全部工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过。
- `pnpm build`：全部工作区构建通过（Vite 常规提示前端主包大于 500 kB）。

### 自检结果

- 增量单元测试：`pnpm test apps/web/src/components/workbench/icon-rename.test.ts apps/web/src/components/workbench/ai-canvas.test.ts apps/web/src/components/workbench/ai-selection.test.ts apps/web/src/components/workbench/inspector-optical.test.ts packages/shared/src/icons.test.ts apps/server/src/modules/icons/icons.test.ts apps/server/src/modules/icons/maintenance.test.ts` → **7 个测试文件、54 项用例全部通过**。
- 覆盖点：英文标识格式校验（空值、大写/下划线、连续连字符、末尾连字符、超 64 字符）、项目内重名拦截与当前标识自身免误报、仅改显示名称/仅改英文标识/双字段同时修改的独立载荷构造、候选独立维护显示名称与英文标识、服务端改名与历史标识/冲突接口回归。
- 未执行全量单测与 E2E，正式测试留待后续统一安排。工作区中并行存在的外部图库改版与第五期设计清理文件未纳入本次提交。

## 2026-12-25 19:58 右侧图标详情面板改为直接输入框并修复标题单行省略

- 分支：master
- 状态：待验证｜右侧图标详情面板「显示名称」与「英文标识」已改为默认直接展示输入框并保留完整校验与独立保存逻辑，同时修复详情栏长名称标题换行与挤压操作按钮问题；类型检查、构建及增量单测自检全部通过｜尚未在真实浏览器执行交互与视觉验收，正式测试后续统一安排｜测试（核验右侧详情面板点入显示名称与英文标识输入框即可直接编辑保存、非法格式/重名/历史标识复用校验及 Enter 保存正常生效、超长显示名称在标题栏单行省略且不撑高标题栏或挤压状态标签与步进/关闭按钮）

### 过程

1. 右侧图标详情面板改为默认直接输入框（`apps/web/src/components/workbench/IconInspectorPanel.vue`）：
   - 移除 `IconInspectorPanel.vue` 中对 `IconRenameControl` 的折叠展开依赖（去掉先点文字再展开的步骤及相关展开态管理）。
   - 在可编辑态直接渲染「显示名称」（`data-testid="inspector-display-name"`，40 字上限）与「英文标识」（`data-testid="inspector-slug-input"`，64 字等宽）两个 `.field` 输入框，点进去即可直接编辑并支持 `Enter` 快捷保存。
   - 完整保留 `validateIconSlugEdit` 格式校验、项目内重名检测、内联 `.field-error` 提示、服务端冲突/历史标识复用确认框（`data-testid="inspector-slug-history-confirm"`）、校验失败自动聚焦英文标识输入框以及 `buildIndependentRenamePayload` 独立保存逻辑；保留底部元信息区点击英文标识直接聚焦并全选输入框的快捷入口。
   - 保持 `AiWorkspace.vue` 与 `IconRenameControl.vue` 原有交互不变。
2. 修复右侧图标详情栏长名称换行问题（`apps/web/src/components/workbench/IconInspectorPanel.vue`）：
   - `.inspector-head` 标题改用纯文本 `<strong class="inspector-display-name" :title="liveDisplayName">`（悬停可查看完整名称），`.inspector-title-group` 设为 `flex: 1 1 0; min-width: 0; flex-wrap: nowrap; overflow: hidden`。
   - `.inspector-display-name` 设为 `flex: 0 1 auto; min-width: 0; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis`，`.inspector-save-tag` 与 `.inspector-head-btns` 均保持 `flex-shrink: 0`，确保超长名称始终单行省略，不撑高标题栏，也不挤压保存状态标签及右侧上一个/下一个/关闭按钮。
3. 同步更新单元测试与开发任务记录（`apps/web/src/components/workbench/icon-rename.test.ts`、`docs/milestones/06-planning/开发任务.md`）：
   - 更新单测断言以验证检查器不再嵌套 `IconRenameControl`、保留两个直接输入框钩子，并校验标题栏单行省略及防挤压关键样式规则。

### 改动文件

- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `apps/web/src/components/workbench/icon-rename.test.ts`
- `docs/milestones/06-planning/开发任务.md`
- `docs/milestones/06-planning/logs/develop/2026-12-25-jiuzhang-song-rina-icon-rename.md`（本日志）

### 检查结果

- `pnpm typecheck`（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）：全部工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过。
- `pnpm build`：全部工作区构建通过（Vite 常规提示前端主包大于 500 kB）。

### 自检结果

- 增量单元测试：`pnpm test apps/web/src/components/workbench/icon-rename.test.ts apps/web/src/components/workbench/ai-canvas.test.ts apps/web/src/components/workbench/ai-selection.test.ts apps/web/src/components/workbench/inspector-optical.test.ts packages/shared/src/icons.test.ts` → **5 个测试文件、33 项用例全部通过**。
- 覆盖点：右侧详情面板直接输入框接线与去掉折叠组件断言、标题栏单行省略与操作按钮防挤压样式断言、显示名称与英文标识独立修改载荷、格式校验与项目重名校验、AI 创作/编辑端既有改名交互回归。
- 未执行全量单测与 E2E，正式测试留待后续统一安排。工作区中预先存在的第五期设计归档清理文件未纳入本次提交。

## 2026-12-25 20:19 AI 创作页显示名称与英文标识改为默认可见同行并排输入框

- 分支：master
- 状态：待验证｜AI 创作页（含 AI 创作新方案与 AI 编辑已有图标，以及手动微调编辑态）的「显示名称」与「英文标识」已改为默认可见的同行左右并排输入框、去掉点击展开并统一框内字体，完整保留独立编辑、格式校验、重名检测、历史标识复用确认与保存逻辑；类型检查、构建及增量单测自检全部通过｜尚未在真实浏览器执行交互与视觉验收，正式测试后续统一安排｜测试（核验 AI 创作生成方案与 AI 编辑已有图标时显示名称与英文标识默认同行左右并排展示且框内字体一致，改一个字段时另一个不变，非法格式/重名/历史标识复用校验、校验失败自动聚焦与保存/入库流程均正常生效）

### 过程

1. 改造 AI 创作页改名输入区（`apps/web/src/components/workbench/AiWorkspace.vue`、`apps/web/src/components/workbench/ai-workspace.css`）：
   - 移除 `AiWorkspace.vue` 对 `IconRenameControl` 的折叠展开依赖，将 `subject` 区域的「显示名称」（`data-testid="ai-display-name"`，40 字上限）与「英文标识」（`data-testid="ai-slug-input"`，64 字上限）改为默认直接可见的两个 `<input>`；同步统一 `manual` 手动微调编辑态为一致的双栏输入。
   - 在 `ai-workspace.css` 中新增 `.ai-identity-fields` / `.ai-identity-row`（`grid-template-columns: repeat(2, minmax(0, 1fr))`）使两个输入框始终在同一行左右并排；移除英文标识输入框的 `.mono` 类并在 `.ai-identity-input` 上统一设定 `font-family: var(--sans)` 与一致字号/行高/内边距，确保两个输入框内字体完全统一。
   - 完整保留既有独立编辑、校验与保存逻辑：`currentNameInput` / `currentSlugInput` 逐候选独立维护、`validateIconSlugEdit` 实时格式校验与项目/同批候选重名检测、底部通栏 `.field-error` 提示、`409 ICON_SLUG_CONFLICT` 与 `409 SLUG_HISTORY_CONFIRMATION_REQUIRED` 历史标识复用确认框、校验失败自动聚焦 `slugInputRef`、`Enter` 快捷保存以及 `buildIndependentRenamePayload` 独立字段提交。
   - 清理 `ai-workspace.css` 中不再使用的 `.ai-rename-control` / `.ai-slug-control` / `.rename` 旧样式。
2. 同步更新单元测试与开发任务记录（`apps/web/src/components/workbench/icon-rename.test.ts`、`docs/milestones/06-planning/开发任务.md`）：
   - 更新单测校验 AI 创作页不再渲染 `IconRenameControl`，确认两个直出输入框钩子、无 `mono` 字体差异、两列并排栅格与统一无衬线字体样式规则，以及服务端冲突/历史复用处理保留。

### 改动文件

- `apps/web/src/components/workbench/AiWorkspace.vue`
- `apps/web/src/components/workbench/ai-workspace.css`
- `apps/web/src/components/workbench/icon-rename.test.ts`
- `docs/milestones/06-planning/开发任务.md`
- `docs/milestones/06-planning/logs/develop/2026-12-25-jiuzhang-song-rina-icon-rename.md`（本日志）

### 检查结果

- `pnpm typecheck`（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）：全部工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过。
- `pnpm build`：全部工作区构建通过（Vite 常规提示前端主包大于 500 kB）。

### 自检结果

- 增量单元测试：`pnpm test apps/web/src/components/workbench/icon-rename.test.ts apps/web/src/components/workbench/ai-canvas.test.ts apps/web/src/components/workbench/ai-selection.test.ts apps/web/src/components/workbench/inspector-optical.test.ts packages/shared/src/icons.test.ts` → **5 个测试文件、33 项用例全部通过**。
- 覆盖点：AI 创作页去掉折叠控件断言、同行两列并排栅格与统一框内无衬线字体断言、显示名称与英文标识独立修改载荷、格式校验与项目重名校验、右侧详情面板单行标题省略及候选状态管理回归。
- 未执行全量单测与 E2E，正式测试留待后续统一安排。工作区中预先存在的第五期设计归档清理文件未纳入本次提交。

## 2026-12-25 20:27 右侧图标详情面板显示名称与英文标识改为同行左右并排并与 AI 创作页统一字体

- 分支：master
- 状态：待验证｜右侧图标详情面板「显示名称」与「英文标识」已调整为同一行左右并排展示且框内字体与 AI 创作页完全统一，保留既有独立编辑、格式校验、重名检测、历史标识复用确认、标题单行省略与保存逻辑；类型检查、构建及增量单测自检全部通过｜尚未在真实浏览器执行交互与视觉验收，正式测试后续统一安排｜测试（核验右侧详情面板两个输入框同行左右并排、字体与 AI 创作页一致、错误提示与历史标识复用确认框在双栏下方通栏对齐展示，以及独立保存、格式校验、重名检测与标题单行省略均正常）

### 过程

1. 调整右侧图标详情面板双输入框排版与字体（`apps/web/src/components/workbench/IconInspectorPanel.vue`）：
   - 将可编辑态的「显示名称」（`data-testid="inspector-display-name"`）与「英文标识」（`data-testid="inspector-slug-input"`）放入 `.inspector-identity-fields` / `.inspector-identity-row` 两列栅格（`grid-template-columns: repeat(2, minmax(0, 1fr))`、`gap: 10px`），实现同一行左右并排。
   - 移除英文标识输入框的 `.mono` 等宽类，并在 `.inspector-identity-label` 与 `.inspector-identity-input` 上对齐 AI 创作页的字族、字号、字重、行高与内边距（`font-family: var(--sans)`、`font-size: 13px`、`font-weight: 400`、`line-height: 1.4`、`padding: 0 10px`），与 `AiWorkspace.vue` / `ai-workspace.css` 保持完全统一。
   - 校验错误（`.field-error.inspector-identity-error`）与历史标识复用确认框（`.inspector-slug-history`）置于双栏下方通栏展示，避免挤压输入列或导致左右错位。
   - 完整保留 `draftName` / `draftSlug` 独立保存、`validateIconSlugEdit` 格式与重名校验、底部元信息区快捷聚焦、服务端冲突/历史复用处理、`Enter` 保存及标题栏单行省略逻辑。
2. 同步更新单元测试与开发任务记录（`apps/web/src/components/workbench/icon-rename.test.ts`、`docs/milestones/06-planning/开发任务.md`）：
   - 补充断言校验右侧详情面板两列并排栅格、英文标识无 `mono` 字体差异，以及与 AI 创作页一致的 `var(--sans)` / `13px` 框内字体样式。

### 改动文件

- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `apps/web/src/components/workbench/icon-rename.test.ts`
- `docs/milestones/06-planning/开发任务.md`
- `docs/milestones/06-planning/logs/develop/2026-12-25-jiuzhang-song-rina-icon-rename.md`（本日志）

### 检查结果

- `pnpm typecheck`（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）：全部工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过。
- `pnpm build`：全部工作区构建通过（Vite 常规提示前端主包大于 500 kB）。

### 自检结果

- 增量单元测试：`pnpm test apps/web/src/components/workbench/icon-rename.test.ts apps/web/src/components/workbench/ai-canvas.test.ts apps/web/src/components/workbench/ai-selection.test.ts apps/web/src/components/workbench/inspector-optical.test.ts packages/shared/src/icons.test.ts` → **5 个测试文件、33 项用例全部通过**。
- 覆盖点：右侧详情面板两列并排栅格、框内无衬线字体与 AI 创作页统一性、无 `mono` 差异、标题单行省略与操作按钮防挤压、显示名称与英文标识独立修改载荷及格式/重名校验回归。
- 未执行全量单测与 E2E，正式测试留待后续统一安排。工作区中预先存在的第五期设计归档清理文件未纳入本次提交。
