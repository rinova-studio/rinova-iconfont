# T5-01 Iconify 按集双版本原子离线同步引擎

- 角色：开发
- 人员：Rina
- 分支：master
- 里程碑：01-init
- 关联：T5-01（R19、R20）
- 跳过环节：产品、设计（后端同步引擎，无需求与界面变化）

## 2026-12-18 01:41 实现 Iconify 按集双版本原子同步引擎

- 状态：已完成｜新增共享同步契约 `packages/shared/src/sync-api.ts`；实现原子同步服务 `apps/server/src/modules/sources/sync-service.ts` 与 `sync-routes.ts` 手动同步端点；在 `apps/server/src/modules/sources/index.ts` 追加新文件导出；编写同步引擎单元测试 `sync-service.test.ts`、`sync-schedule.test.ts`、`sync-routes.test.ts`｜待办：测试执行新增单测；lead 在 `packages/shared/src/index.ts` 导出 `sync-api.ts`、在 `app.ts` 注册同步服务与路由；T5-02 调度器与管理接口；下一负责人：开发（T5-02）或测试

### 过程

- 共享契约（`packages/shared/src/sync-api.ts`，新建；未改 `index.ts`/`sources.ts`/`error-codes.ts`）：
  - 错误码常量 `SYNC_ERROR_CODES`：`SYNC_IN_PROGRESS`、`SYNC_SCHEDULE_NOT_ALLOWED`、`SYNC_COUNT_MISMATCH`、`SYNC_SVG_INVALID`、`SYNC_FAILED`、`SOURCE_NOT_FOUND`、`SOURCE_NOT_SUPPORTED`、`SOURCE_INVALID_METADATA`、`SOURCE_INVALID_CONFIG`、`SOURCE_UNAVAILABLE`、`SOURCE_TIMEOUT`、`SOURCE_INVALID_RESPONSE`。
  - 复用 `sources.ts` 的 `sourceScheduleFrequencySchema` / `updateSourceScheduleSchema`，以新名 `updateSourceSyncScheduleSchema` 导出，避免 `index.ts` 合并导出时重名冲突。
  - 类型：`IconSourceSyncResult`、`TriggerSourceSyncResponse`、`UpdateSourceSyncScheduleResponse`、`SourceSyncStatusResponse`、`SyncRunSummary`、`UpdateSourceSyncScheduleInput`；常量 `SYNC_SCHEDULE_FREQUENCY_MS`（hourly 3,600,000 / daily 86,400,000 / weekly 604,800,000）、`SYNC_SCHEDULE_CRON_EXPR`（`0 * * * *` / `0 0 * * *` / `0 0 * * 0`）。
  - 服务端由于 shared `index.ts` 尚未导出 `sync-api.ts`，在 `sync-service.ts` 内镜像了同名类型与常量，结构完全一致；lead 导出并重建 shared 后可改为从 `@rinova/shared` 导入。
- 原子同步服务（`apps/server/src/modules/sources/sync-service.ts`）：
  - 工厂 `createSyncService({ sqlite, orm, config, apiBaseUrl?, timeoutMs?, batchSize?, maxRetries?, retryDelayMs?, fetchImpl?, now? })`，默认 `apiBaseUrl = https://api.iconify.design`（亦支持来源 `config.apiBaseUrl` 覆盖）、`timeoutMs = 15000`、`batchSize = 200`、`maxRetries = 1`（总尝试 2 次）、`retryDelayMs = 200`、默认 `globalThis.fetch`；服务方法 `syncIconifySource(sourceId)`、`getSyncStatus(sourceId)`、`updateSchedule(sourceId, input, now?)`、`listDueSources(now?)`、`isSyncing(sourceId)`。
  - 入口校验：来源不存在抛 `404 SOURCE_NOT_FOUND`；`kind !== 'iconify'` 抛 `400 SOURCE_NOT_SUPPORTED`；同一来源进程内正在同步时抛 `409 SYNC_IN_PROGRESS`（`Set<sourceId>` 防重，不同来源互不阻塞）；同步前先把 `last_sync_status = 'syncing'`、`last_sync_error = NULL`、`updated_at = now`，不改 `enabled`/`is_default_scope`/`active_snapshot_ver`/`local_synced`/`last_sync_at`。
  - 拉取：`config.offlineMode` 时零请求直接记录失败 `SOURCE_UNAVAILABLE`（`离线模式下无法同步图标集（SOURCE_UNAVAILABLE）`）；校验来源 `name`/`author`/`license` 非空（缺项失败 `SOURCE_INVALID_METADATA`，`details.missingFields` 语义体现在错误信息中）；`prefix` 由 `resolveSourcePrefix` 解析（`config.prefix` 优先，其次 `code` 的 `iconify:<prefix>`）。先 `GET {base}/collection?prefix=<prefix>` 取 `uncategorized`、`categories` 各数组、`hidden` 去重合并为规范名清单（忽略 `aliases` 非规范名；`aliases` 在批次响应中按 `parent` 递归解析），校验响应 `prefix` 与请求一致、`total` 合法且不超过清单条数、清单非空；再按 `batchSize` 分批 `GET {base}/{prefix}.json?icons=a,b,...`，逐批解析 `icons`/`aliases` 与 `width`/`height`（默认 24，单图标可覆盖），拼装 `<svg xmlns viewBox width height>body</svg>` 并调用 `sanitizeSvg`；每批请求独立超时并仅对网络错误、超时、HTTP 429/5xx 重试 1 次，总耗时受 `(maxRetries + 1) × (timeoutMs + retryDelayMs)` 约束；出站仅带 `Accept`/固定 `User-Agent`、`credentials: 'omit'`，不带 Cookie/业务数据/项目信息；缺项返回 `SYNC_COUNT_MISMATCH`（`details.missingIcons`），净化失败返回 `SYNC_SVG_INVALID`，均使本次同步失败。
  - 双版本写入：`nextVer = active_snapshot_ver + 1`；全部拉取净化成功后，按 `batchSize` 分块在 `BEGIN IMMEDIATE` 事务中写入 `source_icons(snapshot_ver = nextVer)`（第一批先清理该 `nextVer` 残留，FTS5 触发器自动同步）；随后单个 `BEGIN IMMEDIATE` 事务内校验 `source_icons` 实际条数等于清单条数，更新 `icon_sources`：`local_synced = 1`、`active_snapshot_ver = nextVer`、`icon_count = N`、`last_sync_status = 'success'`、`last_sync_at = now`、`last_sync_error = NULL`、`updated_at = now`；若开启定时同步且 `next_sync_at` 为空或已到期则按频率计算 `next_sync_at`；同一事务内删除 `snapshot_ver <> nextVer` 的旧快照行（FTS 随触发器清理）。
  - 失败路径：任何网络/解析/校验/净化/DB 异常均清理 `source_icons(snapshot_ver = nextVer)` 残留（事务删除），保持原 `active_snapshot_ver`、旧 `source_icons`/FTS、`local_synced`、`icon_count`、`last_sync_at` 不变；写入 `last_sync_status = 'failed'`、`last_sync_error = 中文原因（错误码）`、`updated_at = now`；若开启定时同步且 `next_sync_at` 为空或已到期则推进到 `now + 频率间隔` 防每分钟死循环；返回 `{ source, success: false, error }`（失败结果不抛异常，HTTP 200 便于管理端展示；来源不存在/非 iconify/并发中仍抛 AppError）。
  - 同步不修改项目、历史版本、用户搜索范围、`enabled`、`is_default_scope`；停用来源仍可由管理员手动同步。
- 管理路由（`apps/server/src/modules/sources/sync-routes.ts`，独立 Fastify 插件，未改 `app.ts`）：
  - `POST /api/admin/sources/:id/sync`：调用 `syncIconifySource`，返回 `200 { source, success, error }`（同步失败已记录时为 200 且 `success: false`、`error` 为中文原因含错误码）；`404 SOURCE_NOT_FOUND`、`400 SOURCE_NOT_SUPPORTED`、`409 SYNC_IN_PROGRESS` 由统一错误处理返回。
  - `PUT /api/admin/sources/:id/schedule`、`GET /api/admin/sources/:id/sync-status` 属 T5-02，见对应日志。
  - 依赖全局鉴权守卫对 `/api/admin/*` 的登录与管理员校验（`registerAuthGuard`），非管理员 403、未登录 401。
- 单元测试（仅编写，未执行）：
  - `apps/server/src/modules/sources/sync-service.test.ts`：首次同步成功（请求参数/credentials、`snapshot_ver=1`、`local_synced=1`、`icon_count`、分类、FTS 检索）；别名解析与单图标尺寸；更新切换 `active_snapshot_ver=2`、旧行与旧 FTS 清理；网络错误重试成功；首次失败保持 `local_synced=0` 且无 nextVer 残留；更新第二批失败保留旧快照/旧 FTS/`last_sync_at`、清理 nextVer 残留；SVG 净化失败保留旧副本；元信息缺失零请求失败；`offlineMode` 零请求记录失败（已同步旧副本保持、首次仍为 0）；缺项条数不一致失败；清单 prefix 不一致失败；同源并发 409 防重与释放后可再次同步；不同来源互不阻塞；停用来源同步不改启用/默认范围；404/非 iconify 400。
  - `apps/server/src/modules/sources/sync-schedule.test.ts`：定时开通前置校验（未同步/非 iconify/不存在/非法频率）、频率设置与继承、关闭保留频率并清空 `next_sync_at`、手动同步可用、`listDueSyncSources` 过滤与边界排序、失败与成功时 `next_sync_at` 推进策略。
  - `apps/server/src/modules/sources/sync-routes.test.ts`：独立 Fastify 实例注册插件并映射 `AppError`，覆盖手动同步成功/离线 200 失败/404/400、定时接口校验与状态查询、关闭定时。
- 接线说明（供 lead）：
  - `packages/shared/src/index.ts` 追加 `export * from './sync-api.js';` 并重建 shared（`pnpm --filter @rinova/shared build`）。
  - `apps/server/src/app.ts` 建议接线：
    ```ts
    import { createSyncScheduler } from './jobs/sync-scheduler.js';
    import { createSyncService, syncRoutes } from './modules/sources/index.js';
    const syncService = createSyncService({ sqlite, orm, config });
    app.register(syncRoutes, { syncService });
    const syncScheduler = createSyncScheduler({ orm, syncService });
    syncScheduler.start();
    app.addHook('onClose', async () => { syncScheduler.stop(); });
    ```
    测试可向 `createSyncService` 传入 `apiBaseUrl`/`fetchImpl`；维护模式（T5-03）可通过 `syncScheduler.stop()`/`start()` 暂停与重启调度。
  - `app.ts` 当前未改；同步路由与既有 T4-03 `PATCH /api/admin/sources/:id` 路径无冲突。
- 遗留与注意：`sync-service.ts` 暂镜像 shared `sync-api.ts` 的类型与错误码常量，待 lead 导出 shared 后可改为统一导入。

### 改动文件

- `packages/shared/src/sync-api.ts`
- `apps/server/src/modules/sources/sync-service.ts`
- `apps/server/src/modules/sources/sync-routes.ts`
- `apps/server/src/modules/sources/index.ts`（仅追加 `sync-service`/`sync-routes` 导出）
- `apps/server/src/modules/sources/sync-service.test.ts`
- `apps/server/src/modules/sources/sync-routes.test.ts`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t5-01-iconify-sync.md`

### 开发检查

- `pnpm --filter @rinova/server exec tsc --noEmit -p tsconfig.typecheck.json`：最终全量通过（期间并行 T4-03 的 `admin-service.test.ts` 曾报 `RequestInfo` 错误，已由并行任务修复）。
- 未运行任何 vitest / pnpm test / E2E；未 git add / commit / push。
