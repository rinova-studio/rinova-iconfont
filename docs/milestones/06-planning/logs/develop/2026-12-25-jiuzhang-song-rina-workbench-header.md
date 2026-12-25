# 12 项目工作台标题与返回入口

- 角色：开发
- 人员：Rina
- 里程碑：06-planning
- 关联：第六期需求文档 12 项目工作台标题与返回入口（验收条件 1–2）
- 跳过环节：产品（验收条件 1–2 已完整记录于本期需求文档第 12 项）；设计（沿用现有顶栏控件与图标规范，仅精简标题区并调整返回图标位置）

## 2026-12-25 19:57 精简工作台项目标题并将 AI 创作返回入口移至左侧

- 分支：master
- 状态：待验证｜已完成验收条件 1–2 实现并补充契约单测，类型检查、构建与受影响单测自检通过｜尚未执行真实浏览器与端到端回归，正式测试后续统一安排｜测试：按第六期第 12 项验收条件 1–2 核验项目草稿页左上仅展示当前项目名且保留「AI 创作」入口，进入 AI 创作后左侧项目名前显示 `aria-label="返回草稿"` 返回图标并点击回到当前项目草稿页，同时移除右侧「返回草稿」按钮与多余「AI 创作」文字

### 过程

1. **项目草稿页顶栏精简**（验收条件 1）：
   - 在 `apps/web/src/views/ProjectWorkbenchView.vue` 的 `.wb-bar-left` 中移除「返回项目管理」按钮、`/` 面包屑分隔符以及不再使用的 `goProjectsList` 方法和 `.wb-crumb` / `.wb-sep` / `.wb-crumb-text` 样式，左上标题区仅保留当前项目名（维持现有项目切换器和状态标签）及右侧「AI 创作」「添加图标」「发布版本」等操作入口。
2. **AI 创作页返回入口移位与去冗余**（验收条件 2）：
   - 在 `apps/web/src/views/ProjectWorkbenchView.vue` 中移除 AI 创作态右侧的「返回草稿」文字按钮与多余的 `.wb-ai-context`「AI 创作」文字标题（`.wb-bar-right` 改为 `v-if="!aiStudioOpen"`）；在 `.wb-bar-left` 当前项目名前新增仅在 `aiStudioOpen` 时显示的图标返回按钮（`data-testid="wb-creator-back-btn"`、`aria-label="返回草稿"`、`title="返回草稿"`、`<AppIcon name="back" :size="16" />`），点击调用 `requestCloseAiStudio` 返回同一项目的草稿页，保持其余布局与未保存草稿保护逻辑不变。
   - 不涉及接口契约变更。
3. **补充单测与并行文件说明**：
   - 新增 `apps/web/src/views/ProjectWorkbenchView.test.ts` 校验顶栏移除面包屑与「返回项目管理」、AI 创作态左侧项目名前存在 `aria-label="返回草稿"` 返回图标且移除右侧重复元素。
   - 注：`apps/web/src/views/ProjectWorkbenchView.vue` 在同工作区并行推进「02 单个图标改名」提交时已被一并纳入此前提交（未改写历史，改动已在当前分支完整生效）；`docs/milestones/06-planning/开发任务.md` 存在并行任务未提交改动，本次未写入或暂存该文件。本步提交补充单测与开发日志。

### 改动文件

- `apps/web/src/views/ProjectWorkbenchView.vue`（已随并行工作台提交落地当前分支）
- `apps/web/src/views/ProjectWorkbenchView.test.ts`
- `docs/milestones/06-planning/logs/develop/2026-12-25-jiuzhang-song-rina-workbench-header.md`

### 检查结果

- `pnpm typecheck`：全工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）。
- `pnpm build`：全工作区构建通过（Vite 既有前端主包 > 500 kB 提示）。

### 自检结果

- `pnpm test apps/web/src/views/ProjectWorkbenchView.test.ts`：通过 1 文件 2 项（同批次全量受影响单测 12 文件 89 项全部通过）。
- 未执行 E2E 与真实浏览器验收；正式测试后续统一安排，工作区并行任务未提交文件保持原样未纳入提交。
