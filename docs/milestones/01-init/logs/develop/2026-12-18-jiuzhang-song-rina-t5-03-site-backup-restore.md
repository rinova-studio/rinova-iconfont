# T5-03 整站备份与崩溃安全原子恢复后端

- 角色：开发
- 人员：Rina
- 分支：master
- 里程碑：01-init
- 关联：T5-03（R24）
- 跳过环节：产品、设计（后端备份恢复引擎与接口，无需求与界面变化）

## 2026-12-18 01:50 实现整站备份导出、分析、原子恢复与整站自动备份还原

- 状态：已完成｜新增整站备份容器 `site-format.ts`（自研 ustar tar + Node zlib gzip，无新增依赖）、整站备份服务 `site-backup.ts`、数据库连接代理 `db/connection-holder.ts`，扩展 `modules/backups/{routes,service,codes}.ts`、`app.ts`（维护守卫、连接代理、调度器注入、站点路由）、`index.ts`（启动自愈与连接关闭），追加共享类型/Schema 常量于 `packages/shared/src/backup-api.ts`；编写 `site-format.test.ts`、`site-backup.test.ts` 单测（仅编写未执行）｜待办：测试执行新增单测；T5-04 前端接入与接口契约文档更新；全量 `pnpm build` 需先解决并行任务遗留的 `apps/web` TypeScript 错误｜下一负责人：测试（或由用户安排 T5-04）

### 过程

- 整站备份容器（`apps/server/src/modules/backups/site-format.ts`）：
  - 归档名 `.rinova-site.tar.gz`，成员固定为 `backup-manifest.json`（不列入 `files`）、`db/rinova.db`（`better-sqlite3` Online Backup API `sqlite.backup()` 产生的一致性快照）、`storage/**`（递归收集 `storage/` 下常规文件，跳过隐藏临时目录/符号链接；天然不含 `auto-backups/` 与 `tmp/`）。
  - `backup-manifest.json`：`{ format: "rinova-site-backup", schemaVersion: 1, exportedAt, sourceAppVersion: "1.0.0", files: [{ path, sha256, size }], stats?: { storageFiles, storageBytes, dbSize, dbSha256 } }`；`files` 按 `db/rinova.db` + 排序后的 `storage/**` 一一对应归档成员，写清单前计算全部文件 SHA-256 与大小；打包临时目录位于 `DATA_DIR/tmp/site-bak-*`，`finally` 清理。
  - 自研安全 tar 读写（无 `tar` 依赖）：`packTar` 生成 ustar 头（支持 100 字节以上路径的 prefix 拆分、校验和、文件数据 512 对齐、双零块结尾）；`unpackTar` 严格校验头校验和、类型（仅常规文件/目录，拒绝符号链接/硬链接等）、路径（拒绝绝对路径、盘符、反斜杠、NUL、空段、`.`、`..`，合并 ustar prefix 后再校验）、重复条目、截断、成员数上限 20000、单文件上限 256 MB、总解压体积上限 512 MB（超限 `413 BACKUP_TOO_LARGE`，路径/结构非法 `400 BACKUP_CORRUPTED`）。`gunzipSync` 设 `maxOutputLength` 防归档炸弹，非 gzip 识别为格式错误（`400 INVALID_BACKUP_FORMAT`），gzip 损坏/截断 `400 BACKUP_CORRUPTED`。
  - 清单校验：`format` 非 `rinova-site-backup`（含单项目备份 `rinova-project-backup`）→ `400 INVALID_BACKUP_FORMAT`；`schemaVersion !== 1` → `400 BACKUP_UNSUPPORTED_SCHEMA`（details 含 schemaVersion/supported）；清单字段/路径（仅允许 `db/rinova.db` 与 `storage/**`）/重复/必含数据库/成员缺失或多余/大小与 SHA-256 不一致 → `400 BACKUP_CORRUPTED`；成功后解包到 `DATA_DIR/tmp/site-restore-*`（`db/rinova.db` + `storage/`，恒创建 `storage/` 空目录）。
- 整站备份服务（`apps/server/src/modules/backups/site-backup.ts`）：
  - `exportSiteBackup(actor)`：仅管理员（路由鉴权 + 服务断言）；生成 `rinova-site-backup-<YYYYMMDDTHHMMSSZ>.tar.gz` 与归档 SHA-256/字节数；不改站点数据；异常映射 `500 BACKUP_EXPORT_FAILED`。
  - `analyzeSiteBackup(buffer)`：解包 staging 后校验 `PRAGMA integrity_check = ok`、基础数据表（`users`/`system_settings`/`projects`）存在、`runMigrations` 升级检查、必需表齐全、至少一名 `role='admin' AND is_active=1` 账号；返回 `SiteBackupAnalysisResponse`：`backupMeta`、`counts`（`users/projects/releases/icons/groups/unicodes/sources/sourceIcons/storageFiles`）、`projects`（`{ id, name, slug, status, iconCount, releaseCount }`）、`currentInitialized`、`currentSummary`（当前站 `initialized`、`counts`、`projects` 供确认页展示影响范围）；`finally` 关闭连接并删除 staging；不修改当前站点。缺失管理员/完整性失败/库损坏 → `400 BACKUP_CORRUPTED`。
  - `restoreSiteBackup(actor, buffer, { sourceAutoBackupId })` / `restoreSiteAutoBackup(entryId, actor)`：
    1. 先解析并校验 staging（校验失败直接报错，不改当前站点、不进入维护）。
    2. 置维护模式 `setMaintenanceMode(true)`，暂停定时同步调度器（记录原运行状态），调用测试/观测 hooks。
    3. 若当前站点已有数据（`users` 存在行，或 `system_settings` 含 `initialized`，或存在项目），按导出逻辑创建独立整站自动备份写入 `auto-backups/site/<ts>-<ulid>.rinova-site.tar.gz`（`writeFileAtomic`）并原子更新 `auto-backups/index.json`；条目 `kind:'site'`、`projectId/projectName/projectSlug:null`、`fileRelPath:'site/<file>'`、`reason:'restore'`、`triggeredBy/triggeredByName`、`backupExportedAt/sourceAppVersion/schemaVersion`、`dbSha256/dbSize`；失败立即包装 `500 AUTO_BACKUP_FAILED` 中止，不开始覆盖，原站保持可用。
    4. 同 `project.id` 的 `project_unicodes` 并集保护：读取当前库全部 `(project_id, codepoint, first_slug, allocated_at)`，对 staging 中同 id 项目缺失码位在单个事务内 `INSERT OR IGNORE ... icon_id = NULL`（保留 current 的 `first_slug/allocated_at`，staging 已有记录优先）；随后 checkpoint 并关闭 staging 连接。
    5. 目录级原子交换：写 `DATA_DIR/.restore-state.json`（`phase:'swapping'`，`writeFileAtomic`）→ 关闭当前连接 → 清理残留 `.prev` → `db`→`db.prev`、`storage`→`storage.prev`、`staging/db`→`db`、`staging/storage`→`storage`。任一步失败按逆序回滚（新 storage 退回 staging → `storage.prev` 复位；新 db 退回 staging → `db.prev` 复位），重新打开原库并 `holder.replace()`，删除 marker，清理 staging，返回 `500 BACKUP_RESTORE_FAILED`，原站一致可用。
    6. 成功后打开新库、`runMigrations` 检查、`holder.replace(newSqlite)` 使全部服务与调度器改用新连接；写 marker `phase:'swapped'`，删除 `.prev` 与 marker；若来自整站自动备份则更新对应条目的 `lastRestoredAt`/`restoreCount`（`auto-backups/` 不参与切换故原样保留）。`finally` 确保解除维护、按原状态重启调度器、关闭未移交连接并清理 staging/tmp。
  - 恢复响应：`SiteBackupRestoreResponse`（`restored: true`、`autoBackupId`、`restoredFromAutoBackupId`、`backupMeta`、`projectCount`、`counts`、`restoredAt`）。
  - `recoverInterruptedSiteRestore(paths)`（`index.ts` 启动时在打开数据库前调用）：读取 `.restore-state.json`；`swapping`（或缺少库/存储目录但存在对应 `.prev`）则清除未提交的新目录并把 `.prev` 复位，`swapped` 则保留新目录并清理 `.prev`，随后移除 marker。
- 数据库连接代理（`apps/server/src/db/connection-holder.ts`）：
  - `createDatabaseConnectionHolder(initialSqlite)` 返回 `{ sqlite, orm, getCurrent(), replace(nextSqlite), closeCurrent() }`；`sqlite`/`orm` 为动态 Proxy，按当前连接分发方法调用（`better-sqlite3` 方法以当前真实库为 `this`，Drizzle 方法以当前 orm 实例为 `this`），`replace` 用新 `sqlite` 重建 orm。
  - `app.ts` 中 `buildApp` 用 holder 创建 `sqlite`/`orm` 并传给全部既有服务（auth/users/projects/groups/icons/releases/backups/sources/sync/adminSources/health）与调度器；`app.decorate('databaseHolder', holder)` 供 `index.ts` 退出时 `closeCurrent()`；移除 `createOrm` 直接调用。既有测试在 `app.close()` 后关闭原始 `sqlite` 的行为保持（代理当前连接即原连接，health 在连接关闭后仍返回 503）。
  - `BuildAppOptions` 增加可选 `siteBackupHooks`（仅测试/观测：`beforeAutoBackup`、`afterMaintenanceEnabled`、`afterSwap`、`onSchedulerStopped`、`onSchedulerStarted`、`rename`、`openDatabase`），默认不影响运行时行为。
- 路由与维护守卫（`apps/server/src/modules/backups/routes.ts`、`apps/server/src/app.ts`）：
  - `app.ts` 在 `registerAuthGuard` 之前调用既有 `registerMaintenanceGuard(app)`；维护期间除 `/api/health` 外所有 `/api/*` 返回 `503 SITE_RESTORING`，非 API 请求不拦截。
  - `POST /api/admin/site-backup/export`：管理员；返回 `application/gzip` 附件、`Content-Disposition: attachment; filename="rinova-site-backup-<timestamp>.tar.gz"`、`X-Content-SHA256`、`X-Backup-Size`；普通成员 403、未登录 401。
  - `POST /api/admin/site-backup/analyze`：管理员；`multipart/form-data` 字段 `backup`（复用现有上传限制，缺失/多文件 `400 VALIDATION_ERROR`，超限 `413 BACKUP_TOO_LARGE`）；返回 `SiteBackupAnalysisResponse`。
  - `POST /api/admin/site-backup/restore`：管理员；`multipart/form-data` 字段 `backup`；返回 `SiteBackupRestoreResponse`；恢复后旧会话可能失效（由备份库中的管理员重新登录）。
  - `POST /api/admin/auto-backups/:id/restore`：按条目 `kind` 分派，`site` 走整站恢复（索引文件缺失 `404 AUTO_BACKUP_NOT_FOUND`，文件缺失 `404 AUTO_BACKUP_NOT_FOUND`，`size`/`sha256` 不符 `400 BACKUP_CORRUPTED`），`project` 保持 T3-05 原流程；`GET /api/admin/auto-backups?kind=site` 复用既有列表过滤。
  - `BackupsService` 增加 `getAutoBackupEntry(entryId)` 供路由判定条目类型；错误码新增 `BACKUP_RESTORE_FAILED`（`500`，站点目录切换/重连失败并已回滚）。
- 共享导出（`packages/shared/src/backup-api.ts`，已由 `index.ts` 导出）：
  - 常量：`SITE_BACKUP_FORMAT`、`SITE_BACKUP_SCHEMA_VERSION`、`SITE_BACKUP_MANIFEST_FILENAME`、`SITE_BACKUP_DB_PATH`。
  - 类型：`SiteBackupMeta`、`SiteBackupStats`、`SiteBackupManifest`、`SiteBackupCounts`、`SiteBackupProjectSummary`、`SiteBackupCurrentProjectSummary`、`SiteBackupCurrentSummary`、`SiteBackupAnalysisResponse`、`SiteBackupRestoreResponse`、`SiteAutoBackupEntry`；保留既有单项目/自动备份全部导出。
- 单元测试（仅编写，未执行）：
  - `site-format.test.ts`：tar 往返（嵌套/二进制/空文件/超长路径 prefix）、非法路径/重复/符号链接/截断/头校验失败/超限拒绝、整站归档解析（有效解包、非 gzip/空/截断/项目格式/schema 不支持/缺少清单/哈希篡改/缺文件/多余文件/清单非法路径/缺数据库）、`recoverInterruptedSiteRestore` 的 swapping 回滚、swapped 清理与无 marker 缺目录恢复。
  - `site-backup.test.ts`：管理员导出（响应头/文件名/清单 SHA-256/不含 auto-backups 与 tmp/成员 403/匿名 401/无副作用）；分析（元数据、计数、项目列表、当前摘要、成员 403、缺文件、业务 ZIP/项目备份误传、损坏/篡改/不支持 schema/非 SQLite/缺管理员拒绝、非法上传不改站点、清 staging）；恢复空白部署（维护期间 health 200 与业务 503 SITE_RESTORING、非 API 不被 503、调度器 stop/start hooks、账号与停用账号、归档项目只读、历史包下载、存储恢复、旧管理员会话失效与备份管理员登录、自动备份条目与索引、旧项目自动备份内容）；恢复到已有部署（前置整站自动备份、仅保留备份内容、删除后增项目与资源、同 project.id Unicode 并集含旧码位 `icon_id=NULL`、新图标取下一码位、索引与归档文件校验）；从整站自动备份还原（再次前置备份、并集继续保留、恢复旧站项目/资源、条目 restoreCount/lastRestoredAt、篡改自动备份拒绝）；失败场景（前置自动备份失败 `AUTO_BACKUP_FAILED` 中止且站点/调度/维护恢复、rename 注入失败与数据库打开注入失败均 `BACKUP_RESTORE_FAILED` 且原 db/storage 复位、`.prev`/marker/staging 清理）。
- 开发检查：
  - `pnpm --filter @rinova/shared build`：通过。
  - `pnpm --filter @rinova/server exec tsc --noEmit -p tsconfig.typecheck.json`：通过（含新增测试类型检查）。
  - `pnpm --filter @rinova/server build`：通过。
  - `pnpm build`：仓库全量构建在 `apps/web` 失败（`apps/web/src/components/library/SourceImportModal.vue` 的 `IconSourceItem`/`SourceIconItem` 与 `apps/web/src/router/index.ts` 的 `LibraryView`/`PlaceholderView` 报错，属并行前端任务未完成文件，与本任务无关；未修改 `apps/web`）。
  - 未运行任何 vitest / pnpm test / E2E；未 git add / commit / push。
  - 测试角色反馈修正：`site-format.test.ts` 的 `rejects tampered hashes...` 夹具原对已 gzip 的归档再次 `gzipSync` 导致双重 gzip，已改为 `unpackTar(gunzipSync(original))` 并引入 `gunzipSync`；修正后重新执行 `pnpm --filter @rinova/server exec tsc --noEmit -p tsconfig.typecheck.json` 通过（未执行测试）。
- 给 T5-04 前端的接口信息：
  - 导出：`POST /api/admin/site-backup/export`（无请求体，响应二进制 `application/gzip`，响应头 `Content-Disposition` 含文件名、`X-Content-SHA256`、`X-Backup-Size`）。
  - 分析：`POST /api/admin/site-backup/analyze`（multipart 字段 `backup`），响应 `SiteBackupAnalysisResponse`（`backupMeta`、`counts`、`projects`、`currentInitialized`、`currentSummary`）。
  - 恢复：`POST /api/admin/site-backup/restore`（multipart 字段 `backup`），响应 `SiteBackupRestoreResponse`（`restored`、`autoBackupId`、`restoredFromAutoBackupId`、`backupMeta`、`projectCount`、`counts`、`restoredAt`）；恢复期间其他 `/api/*` 请求返回 `503` 且 `error.code = "SITE_RESTORING"`（`/api/health` 除外），前端需提示维护并引导使用备份中管理员账号重新登录。
  - 自动备份：`GET /api/admin/auto-backups?kind=site` 返回 `{ autoBackups: AutoBackupEntry[] }`（`kind:'site'`，`projectId/projectName/projectSlug` 为 `null`，含 `fileRelPath`、`size`、`sha256`、`dbSha256`、`dbSize`、`reason`、`triggeredBy/Name`、`backupExportedAt`、`sourceAppVersion`、`schemaVersion`、`restoreCount`、`lastRestoredAt`）；`POST /api/admin/auto-backups/:id/restore` 对 `kind:'site'` 返回 `SiteBackupRestoreResponse`。
  - 错误码：`400 INVALID_BACKUP_FORMAT`、`400 BACKUP_CORRUPTED`、`400 BACKUP_UNSUPPORTED_SCHEMA`、`400 VALIDATION_ERROR`、`403 FORBIDDEN`、`413 BACKUP_TOO_LARGE`、`404 AUTO_BACKUP_NOT_FOUND`、`500 AUTO_BACKUP_FAILED`、`500 BACKUP_EXPORT_FAILED`、`500 BACKUP_RESTORE_FAILED`、`503 SITE_RESTORING`。
- 契约与文档建议：`接口契约.md` 需补充上述三个整站端点、`AutoBackupEntry` 的 `kind='site'` 语义、恢复响应结构与错误码（含新增 `BACKUP_RESTORE_FAILED`），以及 `/api/admin/auto-backups?kind=site`；可在 `ERROR_CODES` 或备份错误码文档中登记 `BACKUP_RESTORE_FAILED`（当前仅在服务端 `BACKUP_ERROR_CODES` 新增，未改 `@rinova/shared/error-codes.ts`）。
- 遗留与注意：
  - 恢复空部署仍受管理员登录约束，实际前端需先有初始管理员（初始化或 setup 后）才能调用 `/api/admin/*`；仅有初始管理员时也会按“已有初始化数据”生成恢复前自动备份，符合设计。
  - 维护锁未等待已进入的并发短事务完全结束（仅置维护标记并停止调度器定时器），依赖 SQLite 单连接同步执行与目录切换前关闭连接；极端并发写入可能落在旧库，属可接受的已知边界。
  - `.restore-state.json` 启动自愈仅在 `index.ts` 启动时调用；测试或内嵌 `buildApp` 场景需自行调用 `recoverInterruptedSiteRestore(paths)`。
  - 未修改 `modules/sources/**`、`apps/web`、`docs/接口契约.md`、`docker/Dockerfile` 及未跟踪协作/Skill 文档。

### 改动文件

- `apps/server/src/db/connection-holder.ts`（新增：连接持有器与 sqlite/orm 动态 Proxy）
- `apps/server/src/modules/backups/site-format.ts`（新增：整站归档 tar/gzip 读写、清单校验、staging 解包、导出构建）
- `apps/server/src/modules/backups/site-backup.ts`（新增：整站导出/分析/恢复/自动备份还原、维护与调度控制、目录交换回滚、启动自愈）
- `apps/server/src/modules/backups/site-format.test.ts`（新增：容器与自愈单测）
- `apps/server/src/modules/backups/site-backup.test.ts`（新增：整站备份恢复集成单测）
- `apps/server/src/modules/backups/codes.ts`（新增 `BACKUP_RESTORE_FAILED`）
- `apps/server/src/modules/backups/service.ts`（新增 `getAutoBackupEntry`）
- `apps/server/src/modules/backups/routes.ts`（新增整站导出/分析/恢复路由与自动备份按 kind 分派）
- `apps/server/src/app.ts`（连接持有器代理、维护守卫在鉴权前注册、调度器注入站点服务、注册站点路由）
- `apps/server/src/index.ts`（启动自愈 `recoverInterruptedSiteRestore`、退出时由 `databaseHolder` 关闭当前连接）
- `packages/shared/src/backup-api.ts`（追加整站备份常量/清单/分析/恢复/自动备份类型）
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t5-03-site-backup-restore.md`

## 2026-12-18 01:51 测试角色回归与集成修正

- 分支：master
- 状态：已完成｜测试角色执行备份模块 4 个测试文件 37 项全部通过（站点格式 10 项、整站备份集成 9 项、T3-05 备份 18 项），服务端全量 37 个测试文件 324 项通过；修正 `site-format.test.ts` 双重 gzip 夹具错误；`@rinova/shared` 重建并登记 `BACKUP_RESTORE_FAILED`/`SITE_RESTORING` 错误码；接口契约补充整站备份归档格式、导出/分析/恢复与自动备份还原端点｜下一负责人：T5-04 前端
