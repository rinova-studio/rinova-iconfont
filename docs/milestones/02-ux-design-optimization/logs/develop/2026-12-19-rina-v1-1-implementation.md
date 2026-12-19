# v1-1-implementation

- 角色：开发
- 人员：Rina
- 里程碑：02-ux-design-optimization

## 2026-12-19 19:23 完成 V1.1 交互流程、产品体验与设计系统全量实现

- 分支：feat/v1.1
- 状态：待验证｜已完成里程碑 02（T01–T06）前后端增量增强、方案 A 瑞士精密铸造厂设计系统、首页广场/项目使用页/统一项目工作台/精简平台管理重构、全站 `R01–R26` 与原始错误码清扫，`packages/*`、`apps/server`、`apps/web` 类型检查及 `pnpm build` 全部通过｜未执行单元测试与 E2E（按协作规范交由测试执行）；另有既有 `tests/e2e/m5-offline.spec.ts(50,16)` 未使用变量 `login` 导致顶层 `pnpm typecheck` 报 TS6133，留待测试处理｜下一负责人：测试（执行增量单元测试与更新/执行 E2E，按 U01–U07 验收口径出具测试报告）

### 过程

1. 拆解里程碑二任务至 `docs/milestones/02-ux-design-optimization/开发任务.md`。
2. 后端与共享契约增量增强（向后兼容）：
   - `packages/shared/src/projects.ts`：`ProjectSummary` 增加可选 `latestReleaseVersion`、`latestReleasePublishedAt`、`previewIcons`；`updateProjectSchema` 支持可选 `description`。
   - `packages/shared/src/sync-api.ts`：新增 `offlineSyncSettingSchema` 与 `OfflineSyncSettingResponse`。
   - `apps/server/src/modules/projects/service.ts`：支持修改 `description`；批量查询附带最新正式版本元信息与缩略图预览（未发布项目取草稿前 5 枚，已发布取最新版本前 12 枚）。
   - `apps/server/src/modules/sources/settings.ts`、`sync-routes.ts`、`jobs/sync-scheduler.ts`：基于 `system_settings` 持久化平台级离线同步总开关（默认开启），暴露 `GET/PUT /api/admin/settings/offline-sync`，关闭时暂停定时同步。
   - `apps/server/src/modules/sources/routes.ts`、`admin-routes.ts`、`app.ts`：新增成员侧 `/api/sources/iconify/catalog`、`iconify/:prefix/enable`、`custom-url`、`local-json`、`local-zip` 接口（复用既有逻辑，保留 `/api/admin/sources/*` 兼容）。
   - 同步更新 `docs/接口契约.md`，并新增后端单元测试 `apps/server/src/modules/sources/v11-enhancements.test.ts`。
3. 落地「方案 A · 瑞士精密铸造厂」设计系统与全局导航：
   - 重写 `tokens.css`（三套低饱和护眼色系 `theme-slate` 默认 / `theme-terracotta` / `theme-sage` + 夜间模式 `invert` + 低饱和语义色 + 旧变量兼容别名）。
   - 升级 `theme.ts` 与 `index.html` 支持持久化与首屏防闪烁；`Masthead.vue` 支持 `1/2/3` 快捷键切换色系。
   - 重写 `base.css` 与基础组件（`RButton`、`RTag`、`RDrawer`、`RModal`），新增定稿「活字模阵」`BrandLogo.vue`（含内部骨架微动效）。
   - 收敛 `Masthead.vue` 一级导航为「首页」「项目管理」「平台管理（仅管理员）」，更新 `AuthShell.vue`、`AppLayout.vue` 与 `router/index.ts`（含旧路由兼容重定向）。
4. 实现消费态与生产态核心页面：
   - 新增 `HomeGalleryView.vue`（双栏 Hero + 光学制图台联动 + 3 列已发布卡片墙，隐藏纯草稿，归档附徽标）。
   - 新增 `ProjectUsageView.vue`（纯净零编辑按钮消费页、版本快照切换、安装指南抽屉、`OpticalMagnifier` 实时放大镜、只读详情抽屉、0 选中即露出的批量导出悬浮条）。
   - 升级 `ProjectsView.vue`（5 列建筑行列表、状态筛选、5×1 迷你预览、`⋯` 收纳菜单）。
   - 升级 `ProjectWorkbenchView.vue`（归档横幅、项目快速切换器、三子视图：图标草稿 / 版本管理 / 项目设置、分组增删改、0 选中即露出的 `BatchBar`）。
   - 新增 `AddIconDrawer.vue`（本地 SVG / 粘贴源码 / 外部图标库与自定义图库三合一，断网隐藏未缓存远端源）。
   - 升级 `IconDrawer.vue`（唯一「保存更改」主按钮、脏状态徽标、未保存关闭/切换拦截弹窗、光学图形微调/基础属性双页签）。
   - 新增 `WorkbenchVersionsPanel.vue`（`320px + 1fr` 主从分栏）与 `WorkbenchSettingsPanel.vue`（基础信息、字体配置实时预览、备份归档、管理员危险区）。
5. 精简 `AdminView.vue` 为「成员账号管理（默认）」「备份与恢复」「离线同步设置」三 Tab，移除平台级图标源集中管控；清扫全站 `R01–R26` 与原始错误码，新增 `apps/web/src/utils/error-messages.ts` 及对应单元测试。
6. 开发检查：`pnpm --filter './packages/*' typecheck`、`pnpm --filter @rinova/server typecheck`、`pnpm --filter @rinova/web typecheck`、`pnpm build` 均退出码 0 通过；`grep` 核验 `apps/web/src/` 无 `R01–R26` 残留。

### 改动文件

- `packages/shared/src/projects.ts`
- `packages/shared/src/sync-api.ts`
- `apps/server/src/app.ts`
- `apps/server/src/jobs/sync-scheduler.ts`
- `apps/server/src/modules/projects/service.ts`
- `apps/server/src/modules/sources/admin-routes.ts`
- `apps/server/src/modules/sources/routes.ts`
- `apps/server/src/modules/sources/settings.ts`
- `apps/server/src/modules/sources/sync-routes.ts`
- `apps/server/src/modules/sources/v11-enhancements.test.ts`
- `apps/web/index.html`
- `apps/web/src/api/projects.ts`
- `apps/web/src/api/sources.ts`
- `apps/web/src/assets/base.css`
- `apps/web/src/assets/tokens.css`
- `apps/web/src/components/base/BrandLogo.vue`
- `apps/web/src/components/base/RButton.vue`
- `apps/web/src/components/base/RDrawer.vue`
- `apps/web/src/components/base/RModal.vue`
- `apps/web/src/components/base/RTag.vue`
- `apps/web/src/components/layout/AppLayout.vue`
- `apps/web/src/components/layout/AuthShell.vue`
- `apps/web/src/components/layout/Masthead.vue`
- `apps/web/src/components/admin/AdminSiteBackupPanel.vue`
- `apps/web/src/components/admin/AdminSourcesPanel.vue`
- `apps/web/src/components/workbench/AddIconDrawer.vue`
- `apps/web/src/components/workbench/BatchBar.vue`
- `apps/web/src/components/workbench/BatchDownloadModal.vue`
- `apps/web/src/components/workbench/FontConfigModal.vue`
- `apps/web/src/components/workbench/IconDrawer.vue`
- `apps/web/src/components/workbench/OpticalMagnifier.vue`
- `apps/web/src/components/workbench/PublishWizardModal.vue`
- `apps/web/src/components/workbench/WorkbenchSettingsPanel.vue`
- `apps/web/src/components/workbench/WorkbenchVersionsPanel.vue`
- `apps/web/src/router/index.ts`
- `apps/web/src/stores/theme.ts`
- `apps/web/src/utils/error-messages.ts`
- `apps/web/src/utils/error-messages.test.ts`
- `apps/web/src/utils/format.ts`
- `apps/web/src/views/AdminView.vue`
- `apps/web/src/views/HomeGalleryView.vue`
- `apps/web/src/views/LibraryView.vue`
- `apps/web/src/views/ProfileView.vue`
- `apps/web/src/views/ProjectUsageView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `apps/web/src/views/ProjectsView.vue`
- `apps/web/src/views/VersionsView.vue`
- `docs/接口契约.md`
- `docs/milestones/02-ux-design-optimization/开发任务.md`
- `docs/milestones/02-ux-design-optimization/logs/develop/2026-12-19-rina-v1-1-implementation.md`

### 未提交/未触碰项说明

- 保留未跟踪的 `.claude/`、`docs/milestones/02-ux-design-optimization/design/`、`docs/milestones/02-ux-design-optimization/设计规范.md`（非开发角色产物，不纳入开发提交）。
- 本步未执行 `pnpm test` 与 `pnpm test:e2e`，按协作规范交给测试角色执行与验收。
- 未 push，等待用户确认。

## 2026-12-19 20:28 修复测试报告第 1 轮缺陷（DEF-01、DEF-02、DEF-04、DEF-05）

- 分支：feat/v1.1
- 状态：待验证｜已修复 DEF-01（双 `v` 版本前缀）、DEF-02（`v11-enhancements.test.ts` 测试夹具）、DEF-04（Popover `Esc` 关闭）与 DEF-05（Tab 无障碍语义与英文残余文案），`pnpm typecheck`（全部 6 个 workspace 项目）与 `pnpm build` 均退出码 0 通过｜未执行 `pnpm test` 与 `pnpm test:e2e`（交测试角色回归）；DEF-03（旧 V1.0 E2E `m1-acceptance.spec.ts` 与 `m2-m5-acceptance.spec.ts` 迁移/归档）属于测试写入范围，本步未改动｜下一负责人：测试（回归复验 DEF-01/DEF-02/DEF-04/DEF-05，重跑 `pnpm test` 与 V1.1 E2E，并处理 DEF-03）

### 过程

1. **DEF-01（重要 · 双 `v` 前缀 `vv1`）**：
   - 在 `apps/web/src/utils/format.ts` 新增 `formatVersionLabel(version)`（若已以 `v`/`V` 开头则原样保留，否则补齐 `v` 前缀），并新增单元测试 `apps/web/src/utils/format.test.ts`。
   - 统一替换全部 5 处视图/组件中的硬编码 `v` 拼接（含两处 toast 文案）：`HomeGalleryView.vue`、`ProjectUsageView.vue`、`ProjectsView.vue`、`ProjectWorkbenchView.vue`、`WorkbenchVersionsPanel.vue`。
2. **DEF-02（重要 · `v11-enhancements.test.ts` 夹具失败）**：
   - 按 `POST /api/sources/local-json` 契约将 `icons` 从字典对象修正为数组结构 `[{ key, displayName, body, tags }]`（对齐 `admin-routes.test.ts`）。
3. **DEF-04（建议 · Popover 不支持 `Esc` 关闭）**：
   - 为 `ProjectWorkbenchView.vue` 项目快速切换器（`.switcher-pop`）与 `ProjectsView.vue` 行末收纳菜单（`.row-menu`）补充 `Escape` 键监听关闭逻辑，并在卸载时清理监听。
4. **DEF-05（建议 · 无障碍 Tab 语义与英文残余文案）**：
   - 为 `HomeGalleryView.vue`、`ProjectsView.vue`、`ProjectWorkbenchView.vue`、`AddIconDrawer.vue` 中 `role="tablist"` 内的按钮补齐 `role="tab"` 与 `:aria-selected`。
   - 将 `PublishWizardModal.vue` 的 `PUBLISHING...` 改为 `发布中…`，将 `BackupImportModal.vue` 的 `CONFLICTS · 与已有项目冲突` 改为 `与已有项目冲突`。
5. 开发检查：`pnpm typecheck` 与 `pnpm build` 均通过（退出码 0）。

### 改动文件

- `apps/web/src/utils/format.ts`
- `apps/web/src/utils/format.test.ts`
- `apps/web/src/views/HomeGalleryView.vue`
- `apps/web/src/views/ProjectUsageView.vue`
- `apps/web/src/views/ProjectsView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `apps/web/src/components/workbench/WorkbenchVersionsPanel.vue`
- `apps/web/src/components/workbench/AddIconDrawer.vue`
- `apps/web/src/components/workbench/PublishWizardModal.vue`
- `apps/web/src/components/backup/BackupImportModal.vue`
- `apps/server/src/modules/sources/v11-enhancements.test.ts`
- `docs/milestones/02-ux-design-optimization/logs/develop/2026-12-19-rina-v1-1-implementation.md`

## 2026-12-19 20:48 修复第 2 轮测试建议项（DEF-06、DEF-07）

- 分支：feat/v1.1
- 状态：待验证｜已修复 DEF-06（现役页面与弹窗英文全大写加载态文案统一中文化）与 DEF-07（项目使用页与工作台草稿分组筛选 Tab 无障碍语义补齐），`pnpm typecheck` 与 `pnpm build` 均退出码 0 通过｜未执行 `pnpm test` 与 `pnpm test:e2e`（交测试角色按需回归）｜下一负责人：测试（可快速复验 DEF-06/DEF-07，或直接收尾归档里程碑 2）

### 过程

1. **DEF-06（建议 · 英文全大写加载态文案残留）**：
   - 将现役视图与弹窗中的 `SIGNING IN...`、`INITIALIZING...`、`UPLOADING...`、`SAVING...`、`UPDATING...`、`LOADING AUTO BACKUPS...`、`CREATING...`、`PROCESSING...`、`RESTORING...`、`LOADING...`、`LOADING SITE AUTO BACKUPS...`、`LOADING RELEASE PREVIEW...`、`DOWNLOADING...`、`LOADING DELETE PREVIEW...`、`DELETING...`、`CHECKING...`、`CHECKING SVG...`、`IMPORTING...`、`ADDING...`、`MOVING...`、`PACKING...`、`LOADING MONOCHROME PREVIEW...`、`CONVERTING...`、`ANALYZING BACKUP...`、`ANALYZING...`、`OVERWRITING...` 统一改为简洁简体中文加载态文案（`…`）。
   - 静态扫描核验现役页面与弹窗无全大写英文加载态残留（旧未挂载路由组件保持不动）。
2. **DEF-07（建议 · 分组筛选 Tab 无障碍语义）**：
   - `ProjectUsageView.vue` 的 `.group-tabs` 按钮补齐 `role="tab"` 与 `:aria-selected`。
   - `ProjectWorkbenchView.vue` 将草稿分组筛选按钮包裹于独立的 `<div class="group-tabs" role="tablist" aria-label="分组筛选">` 并补齐 `role="tab"` 与 `:aria-selected`，保留 `+ 分组` / `重命名` / `删除分组` 动作按钮在 `tablist` 之外。
3. 开发检查：`pnpm typecheck` 与 `pnpm build` 均通过（退出码 0）。

### 改动文件

- `apps/web/src/views/LoginView.vue`
- `apps/web/src/views/SetupView.vue`
- `apps/web/src/views/ProfileView.vue`
- `apps/web/src/views/AdminView.vue`
- `apps/web/src/components/admin/AdminSiteBackupPanel.vue`
- `apps/web/src/components/workbench/PublishWizardModal.vue`
- `apps/web/src/components/workbench/FontConfigModal.vue`
- `apps/web/src/components/workbench/BatchDeleteModal.vue`
- `apps/web/src/components/workbench/BatchAddKeywordsModal.vue`
- `apps/web/src/components/workbench/BatchMoveGroupModal.vue`
- `apps/web/src/components/workbench/BatchDownloadModal.vue`
- `apps/web/src/components/workbench/BatchMonochromeModal.vue`
- `apps/web/src/components/workbench/ImportSvgModal.vue`
- `apps/web/src/components/backup/BackupImportModal.vue`
- `apps/web/src/views/ProjectUsageView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `docs/milestones/02-ux-design-optimization/logs/develop/2026-12-19-rina-v1-1-implementation.md`

## 2026-12-19 23:08 落地 U08：基于 `reka-ui`（`shadcn-vue` 无头底座）封装基础组件并替换全站原生控件

- 分支：feat/v1.1
- 状态：待验证｜已完成 T07（U08）：引入 `reka-ui@2.12.0`、补齐 `shadcn-vue` 语义 Token 映射、封装 `RSelect` / `RCheckbox` / `RSwitch` / `RSlider` / `RRadioGroup` / `RTooltip` 与 `select-value` 单元测试，并替换现役页面与弹窗中的全部原生 `<select>`、`type="checkbox"`、`type="range"` 与内联 `.switch-btn`；`pnpm typecheck` 与 `pnpm build` 均退出码 0 通过｜未执行 `pnpm test` 与 `pnpm test:e2e`（交测试角色执行）；注意：原生 `<select>` 改为 `role="combobox"` + Portal `role="listbox"` / `role="option"`，`type="checkbox"` / `type="range"` 改为 `reka-ui` 语义控件，既有 E2E 中调用 `selectOption()` 或依赖原生 `input[type="checkbox"]` 的选择器需测试侧同步适配｜下一负责人：测试（运行 `pnpm test` 核验新增 `select-value.test.ts`，适配并执行 E2E 复验 U08 与既有主链路）

### 过程

1. 按 `design/components/组件设计规范.md` 与 26 份组件设计稿引入 `reka-ui`（`shadcn-vue` v2 底层无头原语，纯 CSS 变量绑定、零 Tailwind 迁移成本、完全离线可用）。
2. 在 `apps/web/src/assets/tokens.css` 补齐 `shadcn-vue` 语义 CSS 变量绑定（`--background` / `--foreground` / `--card` / `--popover` / `--primary` / `--secondary` / `--muted` / `--destructive` / `--border` / `--input` / `--ring` / `--radius: 0px`）。
3. 封装通用基础组件（严格 `0px` 建筑直角、`1px` 发丝线、6 态主题联动与 ARIA 契约）：
   - `RSelect.vue` + `select-value.ts`（含 `select-value.test.ts` 空值哨兵单测）：Portal 挂载至 `body`（`z-index: 120` 穿透抽屉/弹窗）、箭头旋转 `180°`、长文本单行省略、视口边缘防溢出、`--accent-soft` 选中态与 `✓`、空态文案、全键盘导航。
   - `RCheckbox.vue`：`16×16px` `0px` 方框，支持 `true` / `false` / `'indeterminate'` 三态、错误态与禁用态。
   - `RSwitch.vue`：`44×24px` `0px` 直角轨道 + `18×18px` 纯白方块滑块、`180ms` 缓动。
   - `RSlider.vue`：`4px` 凹槽轨道 + 主色范围填充 + `12×12px` 方形滑块 + 可选等宽 `tabular-nums` 读数。
   - `RRadioGroup.vue`：`16×16px` `0px` 外框 + `8×8px` 主色实心内方块。
   - `RTooltip.vue`：高对比反显气泡 + 可选快捷键徽标（`z-index: 130` Portal）。
4. 全站现役页面与弹窗替换（扫描核验零原生 `<select>` / `checkbox` / `radio` / `range` / `.switch-btn` 残留）：
   - `ProjectUsageView.vue`、`ProjectWorkbenchView.vue`、`AdminView.vue`、`AddIconDrawer.vue`、`IconDrawer.vue`、`WorkbenchSettingsPanel.vue`、`BatchMoveGroupModal.vue`、`BatchDownloadModal.vue`、`BatchMonochromeModal.vue`、`PublishWizardModal.vue`、`FontConfigModal.vue`、`AdminSiteBackupPanel.vue`、`BackupImportModal.vue`、`ImportSvgModal.vue`。
5. 开发检查：`pnpm typecheck`（全部 6 个 workspace 项目）与 `pnpm build` 均退出码 0 通过。

### 改动文件

- `apps/web/package.json`
- `pnpm-lock.yaml`
- `apps/web/src/assets/tokens.css`
- `apps/web/src/components/base/select-value.ts`
- `apps/web/src/components/base/select-value.test.ts`
- `apps/web/src/components/base/RSelect.vue`
- `apps/web/src/components/base/RCheckbox.vue`
- `apps/web/src/components/base/RSwitch.vue`
- `apps/web/src/components/base/RSlider.vue`
- `apps/web/src/components/base/RRadioGroup.vue`
- `apps/web/src/components/base/RTooltip.vue`
- `apps/web/src/views/ProjectUsageView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `apps/web/src/views/AdminView.vue`
- `apps/web/src/components/workbench/AddIconDrawer.vue`
- `apps/web/src/components/workbench/IconDrawer.vue`
- `apps/web/src/components/workbench/WorkbenchSettingsPanel.vue`
- `apps/web/src/components/workbench/BatchMoveGroupModal.vue`
- `apps/web/src/components/workbench/BatchDownloadModal.vue`
- `apps/web/src/components/workbench/BatchMonochromeModal.vue`
- `apps/web/src/components/workbench/PublishWizardModal.vue`
- `apps/web/src/components/workbench/FontConfigModal.vue`
- `apps/web/src/components/workbench/ImportSvgModal.vue`
- `apps/web/src/components/admin/AdminSiteBackupPanel.vue`
- `apps/web/src/components/backup/BackupImportModal.vue`
- `docs/milestones/02-ux-design-optimization/开发任务.md`
- `docs/milestones/02-ux-design-optimization/logs/develop/2026-12-19-rina-v1-1-implementation.md`

## 2026-12-19 23:31 修复第 4 轮测试缺陷 DEF-08（`RDrawer` / `RModal` 内 `RSelect` 按 `Esc` 逐层关闭）

- 分支：feat/v1.1
- 状态：待验证｜已修复 DEF-08：新增 `escape-guard.ts` 与单元测试 `escape-guard.test.ts`，并将 `RDrawer` / `RModal` 的 `Escape` 监听切换至捕获阶段（`capture: true`），存在活跃 `reka-ui` 浮层（`[data-reka-popper-content-wrapper]` / `[role="listbox"]` / `[role="tooltip"]`）或外层抽屉上方叠放了 `RModal`（`.modal-mask`）时不误关下层容器；`pnpm typecheck` 与 `pnpm build` 均退出码 0 通过｜未执行 `pnpm test` 与 `pnpm test:e2e`（交测试角色回归验证）｜下一负责人：测试（重跑 `pnpm test` 核验新增 `escape-guard.test.ts`，并在 `u08-primitives.spec.ts` 中复验 `AddIconDrawer` / `RModal` 内展开 `RSelect` 后按 `Esc` 逐层关闭）

### 过程

1. 核验 `DEF-08` 根因：`RDrawer.vue` 与 `RModal.vue` 在 `window` 冒泡阶段无条件监听 `Escape` 并 `emit('close')`，而 `reka-ui` 会在 `document` 阶段卸载 `SelectContent`，导致单次 `Escape` 同时关闭下拉框与外层抽屉/弹窗。
2. 新增 `apps/web/src/components/base/escape-guard.ts`（`shouldCloseOverlayOnEscape`、`hasActivePopperLayer`、`hasActiveModalLayer`）及单元测试 `escape-guard.test.ts`（4 用例覆盖非 Esc、`defaultPrevented`、popper/listbox/tooltip、抽屉上叠放弹窗及无高层浮层场景）。
3. 将 `RDrawer.vue` 与 `RModal.vue` 的 `keydown` 监听与清理统一改为捕获阶段 `{ capture: true }`（`addEventListener('keydown', onKeydown, true)` / `removeEventListener('keydown', onKeydown, true)`），确保在 `reka-ui` 卸载弹层前准确判定层级并仅关闭最顶层容器。
4. 开发检查：`pnpm typecheck` 与 `pnpm build` 均退出码 0 通过。

### 改动文件

- `apps/web/src/components/base/escape-guard.ts`
- `apps/web/src/components/base/escape-guard.test.ts`
- `apps/web/src/components/base/RDrawer.vue`
- `apps/web/src/components/base/RModal.vue`
- `docs/milestones/02-ux-design-optimization/logs/develop/2026-12-19-rina-v1-1-implementation.md`

## 2026-12-19 23:46 里程碑 2 开发侧收尾归档与根层基线合入

- 分支：feat/v1.1
- 状态：已完成（归档）｜依据 `测试报告.md` 第 5 轮「通过（最终签收）」（`pnpm build`、`pnpm typecheck`、单元测试 72/72 文件 615/615 用例、Playwright E2E 12/12 全部通过，DEF-01–DEF-08 全部闭环），已完成开发侧根层基线文档合入与里程碑 02 归档｜本步仅文档变更，未改动代码、未执行测试｜待办提醒：产品、设计、测试角色需分别将其根层基线（`需求文档.md`、`设计规范.md`、`测试用例.md`）更新为 V1.1 最终形态并提交各自未跟踪/已修改产物；历史遗留未引用 V1.0 组件（`LibraryView.vue`、`VersionsView.vue`、`AdminSourcesPanel.vue`、`SourceSyncControls.vue`、`SourceCartDrawer.vue`、`SourceImportModal.vue`、`AddSourceModal.vue`）及 `base.css` 死 `.switch-btn` 样式可另开小任务清理

### 过程

1. 核对 `测试报告.md` 第 5 轮最终签收结论（DEF-01–DEF-08 全闭环，无新缺陷）。
2. 更新 `docs/milestones/02-ux-design-optimization/开发任务.md`（T01–T07 全部标记 `已完成（已验收）`）。
3. 归档 `docs/milestones/02-ux-design-optimization/README.md`（状态更新为 `已完成`，完成日期 `2026-12-19`，填入结论摘要与完整文档索引）并更新 `docs/milestones/README.md`。
4. 将 V1.1 最终形态合入开发负责的根层基线文档（不含过程措辞与里程碑回链）：
   - `docs/README.md`：更新为 V1.1 当前形态（消费态/生产态分离、瑞士精密铸造厂设计系统、`reka-ui` 表单组件底座、三页签平台管理与项目内外部图标源接入）。
   - `docs/架构设计.md`：同步 `reka-ui` 依赖、前端目录、V1.1 路由映射与旧路由兼容重定向、三套色系与夜间模式、`escape-guard` 逐层 `Esc` 守卫、Pinia Store 清单与成员侧图标源/离线同步总开关 API。
   - `docs/部署与离线运行.md`：同步离线图标源接入入口、离线同步总开关入口及单项目/整站备份操作路径。
   - `docs/接口契约.md`：在正文补充成员侧外部图标源目录/接入路由与 `GET/PUT /api/admin/settings/offline-sync` 接口定义。
5. 未触碰 `.claude/`、`docs/milestones/02-ux-design-optimization/design/`、`设计规范.md`、`设计系统.md`、`测试报告.md`、`测试用例.md` 与 `tests/e2e/*`。

### 改动文件

- `docs/milestones/02-ux-design-optimization/开发任务.md`
- `docs/milestones/02-ux-design-optimization/README.md`
- `docs/milestones/README.md`
- `docs/README.md`
- `docs/架构设计.md`
- `docs/部署与离线运行.md`
- `docs/接口契约.md`
- `docs/milestones/02-ux-design-optimization/logs/develop/2026-12-19-rina-v1-1-implementation.md`
