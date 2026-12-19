# legacy-cleanup

- 角色：开发
- 人员：Rina
- 里程碑：无（里程碑 02 归档后遗留清理）

## 2026-12-20 00:24 清理未引用的 V1.0 旧视图、旧组件与 `.switch-btn` 死样式

- 分支：feat/v1.1
- 状态：已完成（交测试做回归确认）｜删除 9 个未被路由或活跃组件引用的历史 V1.0 `.vue` 文件及 `base.css` 中遗留的 `.switch-btn` 样式；`pnpm typecheck` 与 `pnpm build` 均退出码 0 通过；静态扫描 `apps/web/src/` 中 `<select>`、`type="checkbox"`、`type="radio"`、`type="range"`、`switch-btn` 全部归零（0 匹配）｜本步未执行单元测试与 E2E（交测试角色回归验证）

### 过程

1. 核验全部引用关系：
   - `LibraryView.vue`、`VersionsView.vue`、`PlaceholderView.vue`、`AdminSourcesPanel.vue`、`SourceSyncControls.vue`、`AddSourceModal.vue`、`SourceCartDrawer.vue`、`SourceImportModal.vue`、`SourcePreviewModal.vue` 均无任何活跃路由或组件引用（`SourcePreviewModal.vue` 仅被已废弃的 `LibraryView.vue` 引用）。
   - `apps/web/src/assets/base.css` 中的 `.switch-btn` 样式已无活跃组件引用。
2. 使用 `git rm` 移除上述 9 个文件，并删除 `base.css` 中 `.switch-btn` 样式块（38 行）。
3. 执行开发检查：`pnpm typecheck`（6/6 workspace 通过）与 `pnpm build`（6/6 workspace 通过）；静态扫描确认全站 `apps/web/src/` 原生表单控件与 `switch-btn` 为 0 匹配。

### 改动文件

- `apps/web/src/views/LibraryView.vue`（删除）
- `apps/web/src/views/VersionsView.vue`（删除）
- `apps/web/src/views/PlaceholderView.vue`（删除）
- `apps/web/src/components/admin/AdminSourcesPanel.vue`（删除）
- `apps/web/src/components/admin/SourceSyncControls.vue`（删除）
- `apps/web/src/components/admin/AddSourceModal.vue`（删除）
- `apps/web/src/components/library/SourceCartDrawer.vue`（删除）
- `apps/web/src/components/library/SourceImportModal.vue`（删除）
- `apps/web/src/components/library/SourcePreviewModal.vue`（删除）
- `apps/web/src/assets/base.css`
- `docs/logs/develop/2026-12-20-rina-legacy-cleanup.md`
