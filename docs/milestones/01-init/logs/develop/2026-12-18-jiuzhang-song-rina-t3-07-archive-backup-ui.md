# T3-07 前端归档/删除/单项目备份 UI 与 M3 单测/契约

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T3-07
- 跳过环节：产品、设计（沿用已定稿的「备份与恢复」「草稿与版本发布」、设计规范与 `rinova-foundry-web.html` 项目索引/删除弹窗/导入备份弹窗/归档横幅原型，以及 T3-04/T3-05 已落地的归档、删除、备份与自动备份接口）

## 2026-12-18 01:39 实现归档/删除/备份导入/自动备份还原前端交互与单测

- 分支：master
- 状态：已完成｜前端 API 客户端补齐归档/解除归档/永久删除/备份导出/分析/导入/自动备份列表与还原；项目索引页新增权限化操作按钮、永久删除名称二次确认弹窗与导入项目备份入口；新增单项目备份分析/导入/覆盖/指定创建者弹窗；平台管理备份页签新增单项目自动备份列表、按项目过滤与还原确认（整站备份保留 M5 占位）；工作台新增归档只读横幅与解除归档入口并禁用只读写操作；补充 API 与工具函数单测（仅编写未执行）｜待办：测试角色执行新增/既有单测与 M3 E2E 验收；接口契约由 lead 统一收口｜下一负责人：测试

### 过程

- 前端 API 客户端：
  - `apps/web/src/api/client.ts`：`apiDelete(path, body?)` 支持可选 JSON body（`DELETE /api/projects/:id` 携带 `{ confirmName }`）；确认 `apiDownload` 已支持 GET/POST 下载与 `content-disposition` 文件名解析（T2-08 已改造，无需再改）。
  - `apps/web/src/api/projects.ts`：新增 `archiveProject(projectId)`（POST `/api/projects/:id/archive`，无 body）、`unarchiveProject(projectId)`（POST `/api/projects/:id/unarchive`，无 body）、`deleteProject(projectId, { confirmName })`（DELETE `/api/projects/:id` JSON body）。
  - 新增 `apps/web/src/api/backups.ts`：定义与后端一致的本地备份类型（分析结果、导入字段、导入结果、自动备份条目），新增 `backupsApi.exportProjectBackup(projectId)`（POST 下载）、`analyzeProjectBackup(file)`（multipart 字段 `backup`）、`importProjectBackup(file, fields)`（multipart `backup` + `mode`，new 追加可选 `name`/`creatorId`，overwrite 追加 `projectId`/`expectedDraftRevision`/`expectedReleaseCount`）、`listAutoBackups({ kind?, projectId? })`（GET `/api/admin/auto-backups` 查询串，省略空参数）、`restoreAutoBackup(autoBackupId)`（POST `/api/admin/auto-backups/:id/restore`，id 经 `encodeURIComponent`）。未修改 `packages/shared`（当前 `backup-api.ts` 尚未从 shared 入口导出，前端先以本地类型对齐，契约收口后可切换共享类型）。
- 权限与备份工具函数及单测（`apps/web/src/utils/project-admin.ts`、`utils/backup.ts`、`utils/project-admin.test.ts`、`utils/backup.test.ts`）：
  - 权限判断：`canManageProjectArchive` / `canExportProjectBackup`（创建者或管理员）、`canPermanentDeleteProject`（仅管理员且已归档）、`archiveActionLabel`、`archiveActionBlockedReason`（发布中禁用并给出原因）。
  - 表单校验：`matchesDeleteConfirmName`（trim 后与项目名称精确匹配）、`validateNewProjectNameInput`（可选、≤60 字符）、`validateOverwriteSelection`（目标项目与基线修订号/版本数）。
  - 错误映射：项目操作（`PROJECT_NOT_ARCHIVED`、`PROJECT_NAME_MISMATCH`、`PROJECT_NOT_FOUND`、`PROJECT_ARCHIVED`、`PROJECT_PUBLISHING`、`FORBIDDEN`）与备份操作（`BACKUP_STALE_TARGET`、`INVALID_BACKUP_FORMAT`、`BACKUP_*`、`AUTO_BACKUP_*`、`FORBIDDEN`、`PROJECT_PUBLISHING`），统一输出中文原因；`isStaleBackupError` 识别过期/发布中冲突。
  - 自动备份展示辅助：`autoBackupReasonLabel`（覆盖前/恢复前自动备份）、`collectAutoBackupProjects`（按项目去重生成过滤选项）。
- 项目索引页（`apps/web/src/views/ProjectsView.vue`）：
  - 保留 `.project-row`、改名、`打开 →`、搜索与归档标签（`ARCHIVED · 只读`）等 M1 E2E 选择器/文案；顶部操作区新增「导入项目备份」按钮（位于搜索与「+ 新建项目」之间）。
  - 行内按钮按权限与状态显示：导出备份（创建者/管理员）、归档/解除归档（创建者/管理员；发布中禁用并通过 title 提示说明）、永久删除（仅管理员且已归档）；成功后同步项目 store 并 toast，409/404 等错误刷新列表并 toast 中文原因；导出调用备份下载接口 `saveBlob` 保存服务端文件名或回退 `<slug>-backup.rinova-project.zip`。
  - 永久删除弹窗（`size="sm"` 520px 直角弹窗）：展示项目名称、删除范围（图标/配置/草稿/历史版本/资源包）与不可撤销提示；输入框要求输入完整项目名称，仅 trim 后精确匹配才启用危险确认按钮；取消/名称不匹配不调用接口；确认调用 `DELETE`，对 400/403/404/409 在弹窗或 toast 展示原因并刷新列表（404 关闭弹窗并提示）。
  - 导入成功回调关闭弹窗、toast（新建/覆盖并提示覆盖前自动备份已留存）并刷新列表。
- 单项目备份导入弹窗（`apps/web/src/components/backup/BackupImportModal.vue`）：
  - 选择 `.zip` 文件后调用 analyze，展示备份时间、来源平台版本与格式版本、项目名/slug/原创建者/图标数/版本数/归档状态及分组、编码占用、历史标识、待发删除统计；同名/同 slug 冲突项目合并列出并提示导入为新项目不会覆盖或合并；分析失败（损坏、格式不符、业务发布 ZIP 等）展示服务端中文原因且不改数据。
  - 导入方式：`导入为新项目` 对所有成员可用，可修改新项目名称（留空沿用备份名称，≤60 字），普通成员不展示也不提交 `creatorId`；管理员额外展示「指定创建者」下拉，通过 `GET /api/admin/users` 加载启用成员并默认当前管理员。`覆盖已有项目` 仅管理员可选：加载项目列表并优先预选冲突项目，展示目标项目当前状态/草稿修订号/图标数/版本数与导入包对比、将被替换与移除的版本/资源内容、Unicode 并集规则、归档状态保持及“先自动备份、失败即中止”说明。
  - 提交携带 overwrite 基线 `projectId`/`expectedDraftRevision`/`expectedReleaseCount`；若目标在确认期间变化返回 `BACKUP_STALE_TARGET` 或发布中冲突，展示原因并提供「重新分析并刷新」按钮重新分析备份并刷新项目列表与基线；兼容 `FORBIDDEN`、`BACKUP_*` 等错误在弹窗内展示并可重试；提交中禁止关闭，取消不改变环境。
- 自动备份还原入口（`apps/web/src/views/AdminView.vue`）：
  - 保留「图标源与离线同步」「成员账号管理」「整站备份与恢复」三个页签与原有成员/来源页签行为；点击备份页签调用 `GET /api/admin/auto-backups?kind=project`（可选 `projectId` 过滤）展示单项目自动备份列表：目标项目名/slug、覆盖原因标签、还原次数、备份时间、大小、来源成员/平台版本、备份时点与最近还原时间；支持按项目过滤与刷新。
  - 每条提供「从此备份还原」，确认弹窗说明使用哪份备份、还原前自动备份当前项目且失败中止、保留 Unicode 占用与归档只读状态；确认调用 `POST /api/admin/auto-backups/:id/restore`，成功 toast 并刷新列表，错误在弹窗内展示中文原因并可重试。
  - 整站备份/整站恢复保留为 M5 占位卡片（明确“整站备份与恢复将在 M5 里程碑开放”），结构上与后续 T5-04 扩展兼容。
- 工作台归档只读联动（`apps/web/src/views/ProjectWorkbenchView.vue`）：
  - 归档项目顶部新增通栏只读横幅（底色 `var(--bg-3)`、左侧 4px 克莱因蓝竖条、`9px 32px` 内边距），说明全体成员可查看与下载历史 ZIP、不可修改草稿或发布；创建者/管理员显示「解除归档」按钮，调用 `unarchiveProject` 后更新 specimen store 与 projects store、toast 提示并恢复编辑与发布；发布中禁用并给出原因，409/404 错误 toast 并刷新项目。
  - 核对只读禁用：IMPORT SVG、PUBLISH、FONT CONFIG 按钮在归档时禁用（FONT CONFIG 打开前二次校验并 toast）；批量操作条按 `editable` 隐藏修改类操作保留下载；制图抽屉已有只读态；图标分组新增/删除隐藏/不可用；发布向导内部亦有归档拦截。项目 store 新增 `syncProject`，工作台 `store.project` 变化时同步列表/当前项目，保证索引与工作台归档状态一致；Masthead 导航文本与路由未改。
- 单元测试（仅编写，未执行）：
  - 扩展 `apps/web/src/api/projects.test.ts`：archive/unarchive POST 路径与无 body、delete DELETE JSON body 载荷。
  - 扩展 `apps/web/src/api/client.test.ts`：`apiDelete` 携带/不携带 body 的请求构造。
  - 新增 `apps/web/src/api/backups.test.ts`：备份导出 POST 下载与文件名、analyze FormData（`backup` 字段、无 Content-Type 头）、import new（含/不含 name/creatorId）与 overwrite 基线字段、自动备份列表查询参数拼接与空值省略、还原 POST 与 id URL 编码。
  - 新增 `apps/web/src/utils/project-admin.test.ts`、`apps/web/src/utils/backup.test.ts`：权限判断、发布中禁用原因、删除名称精确匹配、新项目名称/覆盖基线校验、项目与备份错误映射、自动备份原因标签与项目选项收集。
  - 未修改 `apps/server`、`packages/*`、`docs/接口契约.md`；未执行任何单元测试、vitest 或 Playwright。

### 开发检查

- `pnpm --filter @rinova/web exec vue-tsc -p tsconfig.json --noEmit`：通过。
- `pnpm --filter @rinova/web build`：通过（vue-tsc + vite build）。
- 未执行任何单元测试或 E2E（`pnpm test`、`vitest`、Playwright 由测试角色执行）；未执行根构建（以 web 检查为准，避免并行任务在 server/shared 的中间态影响）。

### 契约补充建议与遗留

- 接口契约建议：`packages/shared/src/backup-api.ts` 当前未从 `packages/shared/src/index.ts` 导出，前端暂在 `apps/web/src/api/backups.ts` 内定义同构类型；建议 lead 在 T3-05 收口时导出共享类型（并统一服务端 `BackupAnalysisResult`/`BackupImportResult` 与共享 `BackupAnalysisResponse`/`BackupImportResponse` 命名），前端后续可切换为共享类型。
- 接口契约建议：补充 `POST /api/projects/backup/analyze` 响应字段说明（`backupMeta{exportedAt,sourceAppVersion,format,schemaVersion}`、`project{id,name,slug,creatorName,iconCount,releaseCount,status}`、`counts{icons,releases,groups,unicodes,slugHistory,draftDeletions}`、`conflicts{sameName,sameSlug}` 以及冲突项目含 `id/name/slug/releaseCount/draftRevision/status`）。
- 接口契约建议：补充 `POST /api/projects/backup/import` 的响应为 201/200 `BackupImportResult`（`mode/project/backup{exportedAt,sourceAppVersion,project}/autoBackupId/restoredFromAutoBackupId`），以及错误码 `BACKUP_STALE_TARGET`（409）、`PROJECT_PUBLISHING`（409）、`INVALID_BACKUP_FORMAT`/`BACKUP_CORRUPTED`/`BACKUP_UNSUPPORTED_SCHEMA`/`BACKUP_TOO_LARGE`（400/413）、`AUTO_BACKUP_FAILED`（500）等。
- 接口契约建议：补充 `POST /api/admin/auto-backups/:id/restore` 返回 `BackupImportResult`（`mode: "overwrite"`、`autoBackupId` 为本次还原前新生成的自动备份、`restoredFromAutoBackupId` 为被还原的自动备份 id），以及 `GET /api/admin/auto-backups` 仅管理员、`kind=project|site` 与 `projectId` 过滤、返回按 `createdAt` 倒序。
- 接口契约建议：补充 `POST /api/projects/:id/backup/export` 返回 `application/zip` 与 `Content-Disposition: attachment; filename="<slug>-backup.rinova-project.zip"`，权限仅创建者或管理员（403 `FORBIDDEN`）。
- 接口契约建议：`DELETE /api/projects/:id` 的错误码与状态码集中列明（400 `PROJECT_NAME_MISMATCH`、403 `FORBIDDEN`、404 `PROJECT_NOT_FOUND`、409 `PROJECT_NOT_ARCHIVED`），以及归档/解除归档 403 `FORBIDDEN`、409 `PROJECT_PUBLISHING`。
- 遗留：覆盖模式的目标项目差异目前基于项目摘要展示草稿修订号/图标数/版本数对比，未逐版列出将被移除的版本号（分析结果未含备份版本号列表，目标列表也未含版本号）；如需更细粒度可在分析响应补充版本号列表或前端按目标调用版本列表接口。
- 遗留：管理员备份页签标题仍为「整站备份与恢复」（保持 M1 导航与页签文案兼容），M3 先承载单项目自动备份列表与还原，整站备份/整站恢复为 M5 占位卡片；T5-04 扩展时可在同一页签内替换占位卡片。
- 遗留：未在 VersionsView/项目索引页添加额外归档只读横幅（版本页已有归档状态横幅，索引页保留 `ARCHIVED · 只读` 标签）；未执行单测/E2E，待测试角色验证。

### 改动文件

- `apps/web/src/api/client.ts`
- `apps/web/src/api/client.test.ts`
- `apps/web/src/api/projects.ts`
- `apps/web/src/api/projects.test.ts`
- `apps/web/src/api/backups.ts`
- `apps/web/src/api/backups.test.ts`
- `apps/web/src/utils/project-admin.ts`
- `apps/web/src/utils/project-admin.test.ts`
- `apps/web/src/utils/backup.ts`
- `apps/web/src/utils/backup.test.ts`
- `apps/web/src/stores/projects.ts`
- `apps/web/src/components/backup/BackupImportModal.vue`
- `apps/web/src/views/ProjectsView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `apps/web/src/views/AdminView.vue`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t3-07-archive-backup-ui.md`
