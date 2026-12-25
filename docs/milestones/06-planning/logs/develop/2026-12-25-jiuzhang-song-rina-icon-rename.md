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
