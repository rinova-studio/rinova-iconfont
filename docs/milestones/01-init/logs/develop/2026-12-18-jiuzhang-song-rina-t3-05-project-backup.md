# T3-05 单项目备份导出、导入与覆盖恢复后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T3-05
- 跳过环节：产品、设计（后端接口与存储实现，需求与界面已有上游文档）

## 2026-12-18 01:41 实现单项目备份导出、分析、新建导入、覆盖恢复与自动备份恢复

- 分支：master
- 状态：已完成｜新增 `POST /api/projects/:id/backup/export`、`POST /api/projects/backup/analyze`、`POST /api/projects/backup/import`、`GET /api/admin/auto-backups`、`POST /api/admin/auto-backups/:id/restore`；新增共享类型 `packages/shared/src/backup-api.ts`（未改 `index.ts`，待 lead 导出）｜待办：测试执行 `modules/backups/*.test.ts`；lead 同步错误码、接口契约与 `index.ts` 导出；T3-07 前端接入｜下一负责人：测试 / lead

### 过程

- 自动备份区（`modules/backups/auto-backups.ts`）：基于 `DataPaths` 读写 `/data/auto-backups/index.json`（tmp 文件写入 + fsync + 同文件系统 rename 原子落盘，损坏 JSON/非法条目容错为空清单）；索引结构 `{ version: 1, updatedAt, entries: AutoBackupEntry[] }`，条目含 `id、kind('project'|'site')、projectId、projectName、projectSlug、fileRelPath、createdAt、size、sha256、reason、triggeredBy、triggeredByName、backupExportedAt、sourceAppVersion、schemaVersion、note、lastRestoredAt、restoreCount、dbSha256、dbSize`（后四项为整站备份预留）；单项目自动备份命名 `projects/<projectId>/<epochMs>-<backupId>.rinova-project.zip`；写文件或更新索引失败时清理目标文件、不污染索引；提供列出/新增/更新/路径安全解析辅助。
- 备份格式与强校验（`modules/backups/format.ts`）：
  - 使用 `fflate` 组包/解包，容器条目为 `backup-manifest.json`、`project.json`、`releases/<releaseId>.zip`。
  - `backup-manifest.json`：`{ format: "rinova-project-backup", schemaVersion: 1, exportedAt, sourceAppVersion: "1.0.0", project: { id, name, slug, creatorName, iconCount, releaseCount }, files: [{ path, sha256, size }] }`。
  - `project.json`：`{ schemaVersion: 1, project, groups, icons, unicodes, slugHistory, draftDeletions, releases, releaseIcons }`；包含项目资料/状态/字体配置及修改人与时间、分组、草稿图标（原始 SVG、单色 SVG、微调、版本、来源与许可、修改人时间）、Unicode 占用、Slug 历史、草稿待发删除记录、历史版本与每版图标快照；不含账号密码/会话等敏感数据；操作人同时保留可空本地用户外键与名称快照。
  - 校验：拒绝 Zip Slip（绝对路径、反斜杠、`..`/`.`/空段、盘符、NUL）、重复条目、未登记条目与缺失条目；限制条目数 5000、单条目解压 256MB、总解压 512MB、manifest 4MB、project.json 128MB；Zod 校验 manifest/project.json 结构与字段边界；校验全部文件大小与 SHA-256、清单与 project.json 一致性、版本数量/图标计数/外键引用完整性；业务发布 ZIP（无 `backup-manifest.json`）或整站/其他格式返回 `INVALID_BACKUP_FORMAT`，未列版本格式返回 `BACKUP_UNSUPPORTED_SCHEMA`，损坏/校验失败返回 `BACKUP_CORRUPTED`；分析时解包写入 `/data/tmp/import-*` 校验并在 finally 清理。
  - 导出时逐个读取 `storageDir` 中 `zip_rel_path` 对应版本 ZIP 并校验大小与 SHA-256，缺失或校验失败抛 `BACKUP_EXPORT_FAILED`，不产出残缺备份。
- 服务与路由（`modules/backups/service.ts`、`routes.ts`、`codes.ts`）：
  - `POST /api/projects/:id/backup/export`：仅管理员或项目创建者可导出，其他成员 `403 FORBIDDEN`；归档项目可导出；返回 `Content-Type: application/zip`、`Content-Disposition: attachment; filename="<projectSlug>-backup.rinova-project.zip"`。
  - `POST /api/projects/backup/analyze`：`multipart/form-data` 字段 `backup`；返回 `backupMeta`（exportedAt/sourceAppVersion/format/schemaVersion）、`project`（id/name/slug/creatorName/iconCount/releaseCount/status）、`counts`（icons/releases/groups/unicodes/slugHistory/draftDeletions）与 `conflicts.sameName/sameSlug`（id/name/slug/releaseCount/draftRevision/status）。
  - `POST /api/projects/backup/import`：`multipart/form-data` 上传 `backup`，字段 `mode=new|overwrite`；`new` 可选 `name`、`creatorId`（管理员）；`overwrite` 需 `projectId`、`expectedDraftRevision`、`expectedReleaseCount`。
    - 新建（所有登录成员；新建成功 201）：生成新 `project_id` 与全部子记录新 ID（含 `release_id`、图标、分组、版本图标、Slug 历史、删除记录），更新引用映射（`release_icons.release_id/project_id/draft_icon_id`、Unicode `icon_id` 等）；导入者默认为创建者，管理员可指定目标平台启用成员；非管理员传 `creatorId` 返回 `403 FORBIDDEN`，目标成员不存在/停用返回 `400 VALIDATION_ERROR`；清空发布人/修改人/删除人本地用户外键但保留名称快照；保留项目名称/slug 冲突时自动生成 `-2`、`-3`…或改名字段；保留归档状态与草稿修订号，不触发发布；版本 ZIP 原子写入 `storage/releases/<newProjectId>/<newReleaseId>.zip`；DB 写入单事务，失败清理新写入目录。
    - 覆盖（仅管理员，成功 200）：校验目标存在、非发布中、草稿修订号与版本数匹配（不匹配 `409 BACKUP_STALE_TARGET`）；先强制导出目标自动备份至自动备份区并写索引（任何失败即 `500 AUTO_BACKUP_FAILED` 中止，目标不改）；保留目标 `project_id`，按备份恢复项目资料/配置/状态/分组/草稿/Slug 历史/删除记录/版本与版本图标（子记录 ID 在与其他项目不冲突时保留，否则重新生成并重映射）；历史 ZIP 写入 `storage/releases/.staging-*` 后与目标目录原子交换并清理旧目录；`project_unicodes` 并集合并：目标现有码位保留 `first_slug/allocated_at` 且 `icon_id=NULL`，导入包冲突码位保留目标记录，未冲突码位插入并尽量映射新图标 ID；事务内完成 DB 替换与目录切换，失败回滚 DB、恢复旧目录并清理 staging。
  - `GET /api/admin/auto-backups`（管理员，可按 `kind`、`projectId` 过滤）返回按 `createdAt` 倒序的 `{ autoBackups }`。
  - `POST /api/admin/auto-backups/:id/restore`（管理员）：校验索引条目与文件大小/SHA-256（损坏 `400 BACKUP_CORRUPTED`，不存在 `404 AUTO_BACKUP_NOT_FOUND`），复用覆盖流程（先强制备份当前状态、Unicode 并集、原子替换），保留原条目并更新 `lastRestoredAt/restoreCount`，返回恢复后项目摘要。
  - 全局 multipart 限制调整为 `config.maxUploadMb`（另限字段数/字段大小/parts），头像路由改用请求级 2MB 限制并保留超限 `413 AVATAR_TOO_LARGE` 行为与提示。
- 测试（仅编写，未执行）：`modules/backups/backup-format.test.ts` 覆盖备份组包/解析、清单与哈希校验、业务发布 ZIP 误传、schema 版本不兼容、Zip Slip、内部一致性、导出缺文件/校验失败、自动备份索引原子写入、损坏容错与写入失败清理；`modules/backups/backups.test.ts` 覆盖导出权限（创建者/管理员/发布者普通成员）、归档导出、结构与哈希、分析冲突、非法与篡改备份、新建导入（新 ID/创建者规则/管理员指定创建者/归档保持/不触发发布/历史 ZIP 迁移与下载/Unicode 映射与后续分配/Slug 历史/发布人名称快照/重复导入 slug 去重）、覆盖权限与并发漂移、强制自动备份失败中止、成功覆盖（子 ID 重映射、Unicode 并集、旧文件清理、自动备份内容）、数据库写入失败回滚、自动备份列表/过滤/权限与从自动备份恢复（再次强制备份、Unicode 并集、索引更新、损坏自动备份拒绝）、上传超过 `MAX_UPLOAD_MB` 返回 `413 BACKUP_TOO_LARGE`。

### 接口契约与错误码补充建议（供 lead 同步共享包与 `接口契约.md`）

- 共享 API 类型：`packages/shared/src/backup-api.ts`（导出 `backupImportFieldsSchema`、`BackupAnalysisResponse`、`BackupImportFields`、`BackupImportResponse`、`AutoBackupEntry`、`AutoBackupListResponse`、`AutoBackupListQuery`、`BackupManifestFile`、`BackupProjectManifest` 等）；`index.ts` 由 lead 追加 `export * from './backup-api.js';`。
- 新增错误码（建议加入 `error-codes.ts`）：`INVALID_BACKUP_FORMAT`(400)、`BACKUP_CORRUPTED`(400)、`BACKUP_UNSUPPORTED_SCHEMA`(400)、`BACKUP_TOO_LARGE`(413)、`BACKUP_STALE_TARGET`(409)、`BACKUP_EXPORT_FAILED`(500)、`BACKUP_IMPORT_FAILED`(500)、`AUTO_BACKUP_NOT_FOUND`(404)、`AUTO_BACKUP_FAILED`(500)；复用 `FORBIDDEN`(403)、`PROJECT_NOT_FOUND`(404)、`PROJECT_PUBLISHING`(409)、`VALIDATION_ERROR`(400)、`UNAUTHENTICATED`(401)。`BACKUP_PROJECT_NOT_FOUND`、`BACKUP_TARGET_CONFLICT` 暂未发出（项目不存在复用 `PROJECT_NOT_FOUND`）。
- 自动备份索引条目字段与恢复响应字段见上文；`POST /api/admin/auto-backups/:id/restore` 响应结构与覆盖导入一致（`mode: "overwrite"`，`autoBackupId` 为恢复前强制备份 ID，`restoredFromAutoBackupId` 为来源自动备份 ID）。

### 开发检查

- `pnpm --filter @rinova/server exec tsc --noEmit -p tsconfig.typecheck.json`：本步完成后首次通过；最终复检时并行任务新增的 `src/modules/sources/admin-service.test.ts(95,36)` 报 `Cannot find name 'RequestInfo'`（非本步文件），本步文件无新增错误。
- `pnpm --filter @rinova/shared exec tsc --noEmit -p tsconfig.typecheck.json`：通过。
- `pnpm --filter @rinova/shared build`、`pnpm --filter @rinova/server build`：通过（server build 排除测试，最终复检仍通过）。
- 未执行任何测试（单测交由测试角色执行）；未 git add/commit/push（工作区含并行任务改动，按指令不提交）。

### 改动文件

- `apps/server/src/modules/backups/codes.ts`
- `apps/server/src/modules/backups/format.ts`
- `apps/server/src/modules/backups/auto-backups.ts`
- `apps/server/src/modules/backups/service.ts`
- `apps/server/src/modules/backups/routes.ts`
- `apps/server/src/modules/backups/backup-format.test.ts`
- `apps/server/src/modules/backups/backups.test.ts`
- `apps/server/src/app.ts`（注册备份服务/路由、multipart 上限调整）
- `apps/server/src/modules/users/routes.ts`（头像 2MB 请求级保护与兜底校验）
- `packages/shared/src/backup-api.ts`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t3-05-project-backup.md`

### 遗留

- 等待测试角色执行 T3-05 新增测试及现有头像/发布回归测试。
- 等待 lead 将 `backup-api.ts` 从 `packages/shared/src/index.ts` 导出、把新增错误码同步到 `error-codes.ts` 与 `接口契约.md`。
- 整站备份（T5-03）可复用 `auto-backups.ts` 的索引条目整站预留字段与原子写辅助；当前 `restore` 接口仅接受 `kind = "project"`。
