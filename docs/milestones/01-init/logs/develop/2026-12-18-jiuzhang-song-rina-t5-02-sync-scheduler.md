# T5-02 单集独立定时同步调度器与管理接口

- 角色：开发
- 人员：Rina
- 分支：master
- 里程碑：01-init
- 关联：T5-02（R20）
- 跳过环节：产品、设计（后端调度器与管理接口，无需求与界面变化）

## 2026-12-18 01:41 实现单集独立定时同步调度器与同步管理接口

- 状态：已完成｜新增调度器 `apps/server/src/jobs/sync-scheduler.ts`；扩展 `apps/server/src/modules/sources/sync-service.ts` 的 `updateSchedule`/`getSyncStatus`/`listDueSources` 与状态查询辅助；在 `sync-routes.ts` 实现定时同步开关/频率与同步状态接口；编写调度器与定时接口单元测试 `apps/server/src/jobs/sync-scheduler.test.ts`（及 T5-01 日志列出的 `sync-schedule.test.ts`/`sync-routes.test.ts`）｜待办：测试执行新增单测；lead 在 `apps/server/src/app.ts` 注册路由并启动/停止调度器；T5-04 前端接入；下一负责人：测试或开发（T5-04）

### 过程

- 调度器（`apps/server/src/jobs/sync-scheduler.ts`）：
  - `createSyncScheduler({ orm, syncService, intervalMs? = 60000, now?, onError? })` 返回 `{ start(), stop(), runDue(now?), isRunning() }`。
  - 扫描条件复用 `listDueSyncSources(orm, now)`：`kind = 'iconify' AND local_synced = 1 AND sync_schedule_enabled = 1 AND next_sync_at IS NOT NULL AND next_sync_at <= now`，按 `next_sync_at`、`code`、`id` 升序逐个串行执行，单集失败不影响其他来源；`runDue(now?)` 返回 `SyncRunSummary[]`（`{ sourceId, success, error, nextSyncAt, skipped }`），测试直接传入 `now` 驱动，不依赖真实等待。
  - 每集同步完成（成功或失败）后，在来源仍启用定时同步时按 `next_sync_at = 基准时间 now + 频率间隔` 推进并写回（即使失败也推进，避免每分钟重复触发）；若同步期间管理员关闭了定时或删除了来源则不改写；对正在同步中的来源（`isSyncing` 或服务抛 `409 SYNC_IN_PROGRESS`）记录 `skipped: true` 并跳过，不推进其 `next_sync_at`（由进行中的同步完成后按自身策略推进）；对 unexpected 异常捕获并尽量记录 `last_sync_status = 'failed'`、`last_sync_error` 并推进 `next_sync_at`。
  - `start()` 创建 `setInterval` 并调用 `unref()`（不阻塞进程退出），`start()` 幂等；`stop()` 清理定时器并幂等；间隔到期才触发首次扫描（`intervalMs` 后可配置），`ticking` 防重叠；`isRunning()` 反映定时器状态。
  - 频率约定：`hourly` / `daily` / `weekly`（复用 `@rinova/shared` 的 `sourceScheduleFrequencySchema`）；保存于 `icon_sources.config_json.syncFrequency` 与 `icon_sources.sync_cron_expr`（等价 cron：`0 * * * *`、`0 0 * * *`、`0 0 * * 0`）；`next_sync_at` 为毫秒时间戳，计算规则统一为 `基准时间 + 3,600,000 / 86,400,000 / 604,800,000`（从开启或本次执行时刻起算，便于测试断言）；未显式指定频率且无历史记录时默认 `daily`。
- 服务层定时能力（`sync-service.ts`）：
  - `updateSchedule(sourceId, { enabled, frequency? }, now?)`：来源不存在 `404 SOURCE_NOT_FOUND`；非 `iconify` 返回 `400 SOURCE_NOT_SUPPORTED`；非法频率返回 `400 SOURCE_INVALID_CONFIG`；开启时要求 `local_synced = 1` 且 `active_snapshot_ver > 0`，否则 `400 SYNC_SCHEDULE_NOT_ALLOWED`（`details.reason = 'not_synced'`）；频率沿用 `config_json.syncFrequency`（其次 `sync_cron_expr`，再次默认 `daily`），写入 `config_json.syncFrequency`、`sync_cron_expr`、`sync_schedule_enabled = 1`、`next_sync_at = now + 间隔`、`updated_at = now`；关闭时置 `sync_schedule_enabled = 0`、`next_sync_at = NULL`，保留本地副本与频率记录（`config_json.syncFrequency` 与 `sync_cron_expr`），不改变 `local_synced`/`active_snapshot_ver`/`icon_count`，关闭后仍可手动同步；返回最新 `IconSourceItem`。
  - `getSyncStatus(sourceId)`：来源不存在 `404 SOURCE_NOT_FOUND`；返回 `SourceSyncStatusResponse`：`sourceId/sourceCode/sourceName/sourceKind/enabled/localSynced/activeSnapshotVer/iconCount/lastSyncStatus/lastSyncAt/lastSyncError/syncScheduleEnabled/frequency/syncCronExpr/nextSyncAt/isSyncing/updatedAt`。`frequency` 由 `config_json.syncFrequency` 或 `sync_cron_expr` 反推，可为 `null`；关闭定时后保留已保存频率。
  - `listDueSources(now?)` 与导出函数 `listDueSyncSources(orm, now)`、`buildSyncStatus`、`computeNextSyncAt`、`resolveScheduleFrequency` 供调度器与管理路由复用。
  - 手动同步成功/失败时的 `next_sync_at` 策略：仅在开启定时同步且 `next_sync_at` 为空或已到期时按 `now + 间隔` 推进；未到期则保持原值。
- 管理接口（`sync-routes.ts`，独立 Fastify 插件；全局 `/api/admin/*` 已由 `registerAuthGuard` 校验管理员，普通成员 403）：
  - `PUT /api/admin/sources/:id/schedule`：请求体 `{ enabled: boolean, frequency?: 'hourly'|'daily'|'weekly' }`（`updateSourceScheduleSchema`，非法返回 `400 VALIDATION_ERROR`）；成功 `200 { source: IconSourceItem }`；不存在 `404 SOURCE_NOT_FOUND`、非 iconify `400 SOURCE_NOT_SUPPORTED`、未同步开启 `400 SYNC_SCHEDULE_NOT_ALLOWED`、非法频率 `400 SOURCE_INVALID_CONFIG`。
  - `GET /api/admin/sources/:id/sync-status`：成功 `200 SourceSyncStatusResponse`；不存在 `404 SOURCE_NOT_FOUND`。
  - 与 T4-03 的 `PATCH /api/admin/sources/:id` 路径与方法均不冲突；未修改 T4-03 文件与 `app.ts`。
- 单元测试（仅编写，未执行）：
  - `apps/server/src/jobs/sync-scheduler.test.ts`：`runDue(now)` 仅处理到期的 iconify 已同步且开启定时的集合、按 hourly/daily/weekly 推进 `next_sync_at`、未来/关闭定时/未同步/非 iconify 不处理、再次运行不重复触发；单集失败不阻塞其他集合并推进失败集 `next_sync_at` 防死循环；关闭定时不执行但仍可手动同步且保留本地副本；正在同步中（`isSyncing` 与 `409 SYNC_IN_PROGRESS`）跳过且不影响其他源；unexpected 异常记录失败并推进；`start`/`stop`/`isRunning` 幂等生命周期（unref 定时器）。
  - 定时接口与状态测试见 `sync-schedule.test.ts`、`sync-routes.test.ts`（见 T5-01 日志）。
- 接线说明（供 lead）：
  - `apps/server/src/app.ts` 中创建 `syncService` 后 `app.register(syncRoutes, { syncService })`；创建 `const syncScheduler = createSyncScheduler({ orm, syncService })`；服务监听后调用 `syncScheduler.start()`，在 `app.addHook('onClose', async () => { syncScheduler.stop(); })` 或进程退出时 `stop()`。示例代码见 T5-01 日志。维护模式（T5-03）恢复/暂停可调用 `stop()`/`start()`。
  - `packages/shared/src/index.ts` 追加 `export * from './sync-api.js';` 并重建 shared；`sync-service.ts` 内镜像类型/常量可随之改为导入。
- 遗留与注意：未运行任何测试；shared 导出待 lead 处理。

### 改动文件

- `apps/server/src/jobs/sync-scheduler.ts`
- `apps/server/src/jobs/sync-scheduler.test.ts`
- `apps/server/src/modules/sources/sync-service.ts`（定时调度、状态查询与下次同步计算）
- `apps/server/src/modules/sources/sync-routes.ts`（定时与状态接口）
- `apps/server/src/modules/sources/sync-schedule.test.ts`
- `apps/server/src/modules/sources/sync-routes.test.ts`
- `packages/shared/src/sync-api.ts`（同步状态/调度频率类型与常量）
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t5-02-sync-scheduler.md`

### 开发检查

- `pnpm --filter @rinova/server exec tsc --noEmit -p tsconfig.typecheck.json`：最终全量通过（期间并行 T4-03 的 `admin-service.test.ts` 曾报 `RequestInfo` 错误，已由并行任务修复）。
- 未运行任何 vitest / pnpm test / E2E；未 git add / commit / push。
