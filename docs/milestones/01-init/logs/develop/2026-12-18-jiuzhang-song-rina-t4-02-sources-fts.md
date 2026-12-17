# T4-02 图标源数据模型与 FTS5 检索基础设施

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T4-02（R05、R16–R18）
- 跳过环节：产品、设计（后端数据模型与检索基础设施，无需求与界面变化）

## 2026-12-18 01:34 建立图标源表、FTS5 检索与统一适配器基础设施

- 分支：master
- 状态：已完成｜新增 `icon_sources`、`source_icons`、`source_icons_fts`（FTS5 虚拟表 + 同步触发器）、`user_search_scopes` 表与 `0006_sources` 迁移；实现统一 `IconSourceAdapter` 抽象与 `LocalFtsAdapter`；实现来源记录转换、配置解析、Iconify 元数据校验映射、来源范围与个人搜索范围辅助函数；编写迁移、FTS、适配器与辅助函数单元测试｜待办：测试执行新增测试并补充测试报告；T4-03 管理员图标源管理与自定义源接入；T4-04 跨源并行检索与个人范围端点；lead 在 `packages/shared/src/index.ts` 导出 `sources.ts` 并补充错误码；下一负责人：开发（T4-03/T4-04）或测试

### 过程

- 数据模型与迁移：
  - `apps/server/src/db/schema.ts` 末尾追加 `iconSources`（`icon_sources`：kind 枚举、code 唯一、enabled/is_default_scope 默认 false、config_json 默认 `'{}'`、local_synced 默认 false、active_snapshot_ver/icon_count 默认 0、sync_schedule_enabled 默认 false、last_sync_status 默认 idle、索引 `idx_icon_sources_enabled_default(enabled,is_default_scope)` 与 `idx_icon_sources_schedule(sync_schedule_enabled,next_sync_at)`）、`sourceIcons`（`source_icons`：`source_id` FK cascade、`UNIQUE(source_id,snapshot_ver,icon_key)`、`INDEX(source_id,snapshot_ver)`、`tags_text` 默认 `''`、license_override 可空）、`userSearchScopes`（`user_id` PK FK users cascade、use_team_default 默认 true、source_ids_json 默认 `'[]'`、updated_at）。
  - 使用 drizzle-kit generate 生成 `apps/server/drizzle/0006_sources.sql`、`meta/0006_snapshot.json`，并更新 `meta/_journal.json`（idx 6，tag `0006_sources`）。在 `0006_sources.sql` 末尾手工追加 `source_icons_fts` FTS5 虚拟表（`icon_key, display_name, tags_text, category, source_id UNINDEXED, snapshot_ver UNINDEXED, content='source_icons', content_rowid='rowid', tokenize='unicode61'`）与 `source_icons_ai/ad/au` 三个触发器（AFTER INSERT/UPDATE/DELETE，使用外部内容表 delete 命令保持索引与 `source_icons` 同步）；使用 `IF NOT EXISTS` 增强重复执行安全性。已用 better-sqlite3 按 journal 顺序从空库验证全部 7 个迁移 SQL 可执行，并验证触发器插入/更新/删除及 `integrity-check` 通过。
- 适配器与基础服务（`apps/server/src/modules/sources/`）：
  - `adapter.ts`：定义 `IconSourceAdapter`（`sourceId`/`kind`/`search`/`fetchIcons`/可选 `sync`）、`AdapterSearchRequest`/`AdapterSearchResult`/`AdapterFetchIconsRequest`/`AdapterSyncRequest`/`AdapterSyncResult`、`SourceAdapterError`、错误码常量 `SOURCE_ERROR_CODES`、`DEFAULT_SOURCE_TIMEOUT_MS = 5000` 与 `withSourceTimeout`（超时映射 `SOURCE_TIMEOUT`，外部取消/异常映射 `SOURCE_UNAVAILABLE`）。
  - `local-fts.ts`：`LocalFtsAdapter` 基于 `source_icons` + `source_icons_fts` 检索单个启用且已同步来源的 active snapshot；使用安全的 FTS5 前缀查询（按词提取字母/数字 token，`"token"* AND ...`）结合 `LIKE` 包含回退（支持中文词内包含、英文前缀与标签/分类；`%_\\` 转义），按 bm25 排序并支持 `start`/`limit` 分页与总数/hasMore；返回完整 `<svg xmlns ... viewBox width height>body</svg>`（`svg_body` 已是完整 `<svg>` 时原样返回）与来源许可元数据（license_override 覆盖、originalId、collectionName、sourceUrl 等）；`fetchIcons` 按 `source_id + active_snapshot_ver + icon_key` 取图，去重保序并返回缺失项 `SOURCE_ICON_NOT_FOUND`；停用抛 `SOURCE_DISABLED`，未同步抛 `SOURCE_NOT_SYNCED`，`custom_url` 抛 `SOURCE_NOT_SUPPORTED`，来源不存在抛 `SOURCE_NOT_FOUND`；不触发任何外网请求。另导出 `listLocalFtsSources`、`createLocalFtsAdapter(s)`、`isLocalFtsEligible`、`buildFtsQuery`。
  - `mapping.ts`：`parseSourceConfig`/`serializeSourceConfig`、`mapSourceRow`、`readConfigString`、`resolveSourcePrefix`、`resolveCollectionName`、`resolveOriginalId`、`resolveSourceUrl`、`buildSourceSvg`、`mapSourceIconRow`。
  - `repository.ts`：`getSourceById`/`getSourceByCode`/`listSources`/`listEnabledSources`、`createSourceRecord`（必填校验 + 唯一编码冲突 `409 SOURCE_CODE_TAKEN`）、`upsertIconifySource`（编码 `iconify:<prefix>`、校验作者/许可元数据、保留既有 enabled/isDefaultScope/localSynced/activeSnapshotVer 并合并 config）、`updateSourceRecord`。
  - `scope.ts`：`getUserSearchScope`（无记录或 `use_team_default=1` 时动态继承启用且默认的团队来源；个人范围过滤已停用来源）、`setUserSearchScope`（校验用户与来源存在，重复去重，upsert，校验失败返回 `400 SOURCE_NOT_FOUND` + `details.unknownSourceIds`）、`filterEnabledSourceIds`。
  - `iconify-metadata.ts`：基于 T4-01 `/collections` 结构实现 `collectIconifyMetadataIssues`（缺 `name`/`author.name`/`license.title` 报缺项）、`normalizeIconifyCollection`（缺项抛 `400 SOURCE_INVALID_METADATA` + `details.missingFields`）、`mapIconifyCatalogItem`、`assertIconifyMetadata`。
  - `types.ts` 与 `index.ts`：汇总导出。因 `packages/shared/src/index.ts` 尚未导出 `sources.ts`（lead 稍后处理），模块内 `types.ts` 暂时镜像了共享 `sources.ts` 中本任务使用的类型/枚举（字段语义完全一致，结构化兼容）；待 lead 导出后可将 `types.ts` 改为从 `@rinova/shared` 转发并删除镜像。`packages/shared/src/sources.ts` 本次未改动。
- 单元测试（仅编写，未执行）：`apps/server/src/modules/sources/migration.test.ts`（空库迁移/重复执行、三表列/索引/FK、FTS5 表与触发器、插入/更新/删除与级联删除后的 FTS 同步与完整性校验）；`local-fts.test.ts`（英文/中文前缀与包含、tags/category、来源隔离、仅 active snapshot、启用与同步守卫、分页、SVG 组装与许可映射、fetchIcons 成功/缺失/去重、本地来源列表与适配器过滤）；`sources.test.ts`（配置/行/SVG/图标映射、Iconify 元数据校验与目录映射、仓库方法、团队默认继承/个人自定义/禁用过滤/未知来源校验/用户删除级联、超时辅助函数）。
- 接线说明（供 lead/T4-03/T4-04）：
  - 迁移随现有 `runMigrations` 自动应用，无需手工连接数据库；无需修改 `apps/server/src/db/migrate.ts`。
  - 本任务未新增 HTTP 路由，未修改 `apps/server/src/app.ts`；后续模块可从 `modules/sources/index.ts` 导入服务/适配器，在 `buildApp` 中按现有模式注入 `{ sqlite, orm }` 并 `app.register(sourcesRoutes, ...)`。
  - 同步引擎（T5-01）写入 `source_icons` 时触发器会自动维护 `source_icons_fts`；清理旧快照直接按 `snapshot_ver` 删除即可同步清理 FTS。
  - T4-04 跨源检索可对每个有效来源构造 `LocalFtsAdapter`（`createLocalFtsAdapters`）或在线适配器，统一用 `Promise.allSettled` + `withSourceTimeout`，将 `SourceAdapterError` 映射为 `SourceSearchError`；`requested ∩ enabled` 可用 `getUserSearchScope` + `filterEnabledSourceIds` 计算，全部失效时返回 `ALL_SELECTED_SOURCES_DISABLED`。

### 开发检查

- `pnpm --filter @rinova/server exec tsc --noEmit -p tsconfig.typecheck.json`：本任务文件类型检查通过（01:33 全量通过）。随后同目录出现并行新增的 `online-adapters.ts`、`search-service.ts`（非本任务文件）；lead 导出 `sources.ts` 并重建 shared 后，全量 typecheck 仅剩上述并行文件的未使用导入/变量错误，本任务文件无报错。
- `pnpm --filter @rinova/server exec drizzle-kit check`：通过（Everything's fine）。
- 未运行任何 vitest / pnpm test / E2E。

### 错误码与契约建议

- 建议在 `packages/shared/src/error-codes.ts` 新增并纳入 `ERROR_CODES`：
  - `SOURCE_NOT_FOUND`（404，来源或搜索范围引用的来源不存在）
  - `SOURCE_CODE_TAKEN`（409，来源编码重复）
  - `SOURCE_DISABLED`（409，来源已停用）
  - `SOURCE_NOT_SYNCED`（409，来源未同步到本地）
  - `SOURCE_NOT_SUPPORTED`（400，来源类型不支持该操作）
  - `SOURCE_INVALID_METADATA`（400，`details.missingFields`）
  - `SOURCE_INVALID_CONFIG`（400，来源类型/配置非法）
  - `SOURCE_INVALID_RESPONSE`（502，外部源响应非法）
  - `SOURCE_UNAVAILABLE`（502/降级为 `sourceErrors`）
  - `SOURCE_TIMEOUT`（504/降级为 `sourceErrors`）
  - `SOURCE_ICON_NOT_FOUND`（单图标缺失条目失败码）
  - `SOURCE_SEARCH_FAILED`（502/降级为 `sourceErrors`）
  - `ALL_SELECTED_SOURCES_DISABLED`（409 或 400，选中来源全部停用）
- `packages/shared/src/index.ts` 需补充 `export * from './sources.js';`（并重建 shared），同时将 `AppError` 的模块错误码统一改为 `ERROR_CODES.*`。
- `接口契约.md` 建议补充：`GET /api/sources`、`GET/PUT /api/sources/my-scope`、`POST /api/sources/search`、`POST /api/sources/fetch-icons` 以及管理端来源/目录/同步/定时接口的请求响应结构，直接复用 `packages/shared/src/sources.ts` 已定义 Schema 与类型；`SourceIconItem` 中 `local` 标识是否来自本地快照、`originalId` 为 `prefix:iconKey`（Iconify）或 `iconKey`（本地源）。

### 改动文件

- `apps/server/src/db/schema.ts`
- `apps/server/drizzle/0006_sources.sql`
- `apps/server/drizzle/meta/0006_snapshot.json`
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/src/modules/sources/types.ts`
- `apps/server/src/modules/sources/adapter.ts`
- `apps/server/src/modules/sources/mapping.ts`
- `apps/server/src/modules/sources/repository.ts`
- `apps/server/src/modules/sources/scope.ts`
- `apps/server/src/modules/sources/local-fts.ts`
- `apps/server/src/modules/sources/iconify-metadata.ts`
- `apps/server/src/modules/sources/index.ts`
- `apps/server/src/modules/sources/migration.test.ts`
- `apps/server/src/modules/sources/local-fts.test.ts`
- `apps/server/src/modules/sources/sources.test.ts`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t4-02-sources-fts.md`
