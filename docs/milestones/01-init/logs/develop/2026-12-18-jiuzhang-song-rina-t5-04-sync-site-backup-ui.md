# T5-04 前端离线同步/整站备份 UI 与 M5 单测/契约

- 角色：开发
- 人员：Rina
- 分支：master
- 里程碑：01-init
- 关联：T5-04（R19、R20、R24）
- 跳过环节：产品、设计（沿用既有需求文档、接口契约与全局状态横幅设计规范，无需求与视觉规范变更）

## 2026-12-18 01:56 接入管理员同步/定时控制、整站备份恢复与离线/维护全局横幅

- 状态：已完成｜在 `/admin` 图标源页签为 Iconify 来源补齐「同步到本地/手动更新」、同步状态详情与有限轮询、单集定时同步开关/频率、离线模式提示；将 `/admin` 备份页签的 `.site-backup-placeholder` 替换为整站备份导出、上传分析、确认恢复与整站自动备份还原面板；`GET /api/sources` 增加 `offlineMode`，前端新增 runtime store 与全局离线/维护横幅；编写 M5 前端单元测试（仅编写未执行）；`vue-tsc`、server `tsc`、shared `build` 通过｜待办：测试角色执行新增/回归单测与 E2E 验收，核对 M1 既有选择器兼容｜下一负责人：测试/lead

### 过程

- 共享与服务端小改：
  - `packages/shared/src/sources.ts` 新增导出 `MemberSourcesResponse`（`sources`、`scope`、`offlineMode`）。
  - `apps/server/src/modules/sources/search-service.ts` 改为引用共享 `MemberSourcesResponse`，`listMemberSources` 返回 `offlineMode: config.offlineMode`；未改 `search.test.ts`（既有断言仅检查 `sources`/`scope`，新增字段为加法变更不破坏兼容），未改其他后端模块。
  - `docs/milestones/01-init/接口契约.md` 仅更新「GET /api/sources」说明与成功响应示例补充 `offlineMode`，并在变更记录追加 T5-04 行；其他契约章节未改。
- 前端 API 与纯逻辑：
  - `apps/web/src/api/sources.ts`：`MemberSourcesResponse` 改用共享类型；新增 `adminSyncSource(id)`（`POST /api/admin/sources/:id/sync`）、`adminGetSyncStatus(id)`（`GET .../sync-status`）、`adminUpdateSchedule(id, input)`（`PUT .../schedule`）。
  - `apps/web/src/api/client.ts`：新增 `setMaintenanceHandler`，`apiRequest` 与下载请求统一拦截 `503` 且 `error.code === 'SITE_RESTORING'`（或响应体包含 `SITE_RESTORING`）时通知维护态开启，任意 2xx/204 成功响应（含下载）通知清除；新增 `apiDownloadWithMeta` 返回 `{ blob, filename, headers }` 与 `parseDownloadFilename`（支持 `filename="..."`、无引号及 `filename*=UTF-8''`），既有 `apiDownload` 返回值保持 `{ blob, filename }` 兼容；保留既有 401 处理与 `ApiError` 解析。
  - 新增 `apps/web/src/api/site-backup.ts`：`exportSiteBackup`（POST 二进制下载，读取 `Content-Disposition` 文件名、`X-Content-SHA256`、`X-Backup-Size`，缺省用 `rinova-site-backup-<UTC时间戳>.tar.gz`）、`analyzeSiteBackup(file)`（multipart 字段 `backup`）、`restoreSiteBackup(file)`（multipart 字段 `backup`）、`listSiteAutoBackups()`（`GET /api/admin/auto-backups?kind=site`，`SiteAutoBackupEntry[]`）、`restoreSiteAutoBackup(id)`（`POST /api/admin/auto-backups/:id/restore`）；类型直接使用 `@rinova/shared`。
  - 新增 `apps/web/src/stores/runtime.ts`：`offlineMode`/`offlineLoaded`/`maintenance` 状态，`refreshOfflineStatus()` 调用 `GET /api/sources` 读取 `offlineMode`（失败保留旧值），`setOffline`/`setMaintenance`/`reset`。
  - 新增 `apps/web/src/utils/sync.ts`：频率标签与选项（hourly 每小时/daily 每天/weekly 每周）、cron 回退、时间格式化、同步状态标签/配色、`isSyncStatusPending`/`isSourceSyncBusy`、`mapSyncError`（`SOURCE_OFFLINE_UNAVAILABLE` 统一前缀「离线模式不可外网同步」、`SYNC_SCHEDULE_NOT_ALLOWED`/`SOURCE_INVALID_CONFIG`/`SOURCE_NOT_SUPPORTED`/`SYNC_IN_PROGRESS`/`SITE_RESTORING`/`FORBIDDEN` 中文映射）、`describeSyncFailure`（离线失败/超时/校验失败等原始 error 展示与离线前缀）、`describeScheduleSummary`（开启/关闭、频率、cron、下次同步时间）。
  - 新增 `apps/web/src/utils/site-backup.ts`：整站备份错误码中文映射（`INVALID_BACKUP_FORMAT`/`BACKUP_CORRUPTED`/`BACKUP_UNSUPPORTED_SCHEMA`/`BACKUP_TOO_LARGE`/`AUTO_BACKUP_NOT_FOUND`/`AUTO_BACKUP_FAILED`/`BACKUP_RESTORE_FAILED`/`BACKUP_EXPORT_FAILED`/`SITE_RESTORING`/`UNAUTHENTICATED`/`FORBIDDEN` 等）、自动备份 reason/项目状态标签、时间/sha256 摘要格式化、缺省文件名、计数项列表，以及登录页恢复提示的 `sessionStorage` 读写清理（`rinova.site-restore.notice.v1`）。
- `/admin`「图标源与离线同步」页签：
  - 新增 `apps/web/src/components/admin/SourceSyncControls.vue`，仅在 `kind === 'iconify'` 来源展示：主按钮本地未同步为「同步到本地」、已同步为「手动更新」，请求中/`isSyncing`/`lastSyncStatus === 'syncing'` 禁用并显示「同步中...」；同步返回后更新来源并重新拉取 `GET /sync-status`，成功/失败 Toast 明确文案，失败展示 `error`（离线、超时、条数校验失败等），失败原因行展示 `lastSyncError`。
  - 同步状态详情：本地已同步/仅在线标签、同步中/成功/失败标签、本地图标数、快照版本、上次成功时间 `lastSyncAt`、失败原因、下次同步时间 `nextSyncAt`、定时频率与 cron 行内摘要；页面加载及各来源挂载即拉取；对 `isSyncing`/`lastSyncStatus === 'syncing'`/本页触发同步中的来源按 2.5s、最多 20 次有限轮询，组件卸载清理定时器，轮询结束通知父组件刷新来源列表。
  - 单集定时同步：开关 + 频率下拉（每小时/每天/每周），`PUT /schedule` body `{ enabled, frequency }`；未 `localSynced` 时开关与频率均禁用并提示需先同步到本地；关闭保留副本与频率；显示后端返回的 `nextSyncAt` 与频率/cron；`SYNC_SCHEDULE_NOT_ALLOWED`/`SOURCE_INVALID_CONFIG`/`SOURCE_NOT_SUPPORTED` 等错误同时 Toast 与行内展示；各来源独立组件状态互不影响。
  - `AdminSourcesPanel.vue` 保留原有启停、团队默认范围、改名、Iconify 目录启用与添加自定义源功能；来源行增加 `data-source-id`/`data-source-kind`，Iconify 行挂载同步面板；管理员离线模式提示（`runtime.offlineMode`）；目录查询/启用/更新与 `AddSourceModal.vue` 在线 URL 遇 `SOURCE_OFFLINE_UNAVAILABLE` 均显示「离线模式不可外网同步」提示，不显示成功。
- `/admin`「整站备份与恢复」页签：
  - 新增 `apps/web/src/components/admin/AdminSiteBackupPanel.vue` 并在 `AdminView.vue` 替换 `.site-backup-placeholder`；原有单项目自动备份列表与还原弹窗保持不变。
  - 导出：按钮「导出整站备份（.tar.gz）」调用 `POST /site-backup/export`，按响应头文件名下载并展示导出中/成功摘要/失败原因。
  - 上传分析：`input[type=file][accept=".tar.gz,.tgz,application/gzip"]` + 「上传并分析备份」调用 `POST /site-backup/analyze`（字段 `backup`）；展示备份生成时间、来源平台版本、schemaVersion、format、9 项 counts、包含项目列表（名称/slug/状态/图标数/版本数）、当前站点影响范围（`currentInitialized`/`currentSummary` 账号/项目/版本/图标源及项目列表，明确整体替换与恢复前自动备份/回滚/重新登录提示）；错误按错误码映射与后端中文消息展示，失败不改变站点。
  - 确认恢复：分析后需勾选确认复选框，提交按钮「确认恢复整站（整体替换）」才可用；提交调用 `POST /site-backup/restore`（字段 `backup`），期间显示维护提示「站点正在恢复，暂停业务请求」，处理 `503 SITE_RESTORING`；成功后展示恢复结果（restored、autoBackupId、restoredFromAutoBackupId、projectCount、counts、restoredAt、backupMeta）并提示重新登录/刷新；会话失效（401）时写入登录页提示并引导登录页。
  - 整站自动备份列表：`GET /api/admin/auto-backups?kind=site` 展示时间、大小、reason、triggeredByName、backupExportedAt/sourceAppVersion、restoreCount、lastRestoredAt、sha256（及 DB SHA-256）摘要；提供刷新、加载、空态、错误重试；每条「从此自动备份还原」经二次确认弹窗（`POST /api/admin/auto-backups/:id/restore`），成功同整站恢复结果提示，失败展示 `BACKUP_CORRUPTED`/`AUTO_BACKUP_NOT_FOUND`/`AUTO_BACKUP_FAILED`/`BACKUP_RESTORE_FAILED` 等中文原因。
- 全局离线/维护横幅：
  - `apps/web/src/main.ts` 注册 `setMaintenanceHandler` 将客户端维护拦截同步到 `useRuntimeStore`。
  - `apps/web/src/components/layout/AppLayout.vue` 挂载时刷新离线状态；顶栏下方展示通栏横幅（`9px 32px` 内边距、`var(--bg-3)` 底色、左侧 `4px` 竖条）：离线为 `--warn`、文案「离线模式：未同步的在线图标源不可用，本地库与已同步副本仍可搜索、导入、发布」；维护态为 `--danger`、文案「站点正在恢复备份，部分请求暂不可用」+「刷新重试」按钮（`location.reload()`）；移动端内边距 `9px 16px`；与项目归档只读横幅互不影响。
  - `apps/web/src/views/LibraryView.vue` 加载来源时同步 `offlineMode` 并在来源区展示重复离线提示（不替代全局横幅）；`apps/web/src/views/LoginView.vue` 读取并展示整站恢复后的登录提示（一次性）。
- 单元测试（仅编写，未执行；未新增 E2E）：
  - 新增 `apps/web/src/utils/sync.test.ts`：频率/标签/cron 回退、状态标签与待处理/忙碌判断、同步错误码映射、离线失败描述、定时摘要。
  - 新增 `apps/web/src/utils/site-backup.test.ts`：整站备份错误码映射、reason/项目状态/时间/sha256/缺省文件名/counts 项、恢复提示存储读写清理。
  - 新增 `apps/web/src/api/site-backup.test.ts`：整站导出响应头与文件名回退、分析/恢复 multipart `backup` 字段与不设 JSON Content-Type、统一 `ApiError`、整站自动备份列表与还原端点。
  - 新增 `apps/web/src/stores/runtime.test.ts`：`offlineMode` 加载、缺省与失败保留旧值、维护态切换与重置。
  - 扩展 `apps/web/src/api/client.test.ts`：503 `SITE_RESTORING` （含非 JSON 响应体）触发维护通知、后续成功/204/下载清除维护、非维护 503 不触发、`apiDownloadWithMeta` 响应头与 `parseDownloadFilename` 各格式；既有断言保持不变。
  - 扩展 `apps/web/src/api/sources.test.ts`：新增管理员同步、同步状态与定时策略端点路径/方法/请求体断言。

### 开发检查

- `pnpm --filter @rinova/shared build`：通过。
- `pnpm --filter @rinova/server exec tsc --noEmit -p tsconfig.typecheck.json`：通过。
- `pnpm --filter @rinova/web exec vue-tsc -p tsconfig.json --noEmit`：通过。
- 未运行任何 vitest / pnpm test / Playwright / `pnpm build` / E2E；未执行 git add / commit / push。

### E2E 参考选择器

- 全局横幅：`.offline-banner` / `[data-testid="offline-banner"]`、`.maintenance-banner` / `[data-testid="maintenance-banner"]`（含按钮「刷新重试」）；登录页恢复提示 `.site-restore-notice`。
- 图标源同步：来源行 `.source-admin-row[data-source-kind="iconify"]`、同步面板 `.source-sync-panel`、主按钮 `.sync-primary-btn`（文案「同步到本地」/「手动更新」/「同步中...」）、详情 `.sync-detail`、失败行 `.sync-error-line`、状态错误 `.sync-status-error` 与重试 `.sync-status-retry-btn`、定时开关 `.schedule-enabled-toggle`（标签「单集定时同步」）、频率下拉 `.schedule-frequency-select`（`aria-label="定时同步频率"`）、定时摘要 `.sync-schedule-summary`、定时错误 `.schedule-error-line`、离线提示 `.offline-notice`。
- 整站备份：导出 `.site-backup-export-btn`、导出信息 `.site-backup-export-info`、文件 `.site-backup-file-input`（`#site-backup-file`）、分析 `.site-backup-analyze-btn`、分析摘要 `.site-analysis`/`.site-count-grid`/`.site-project-row`、确认复选框 `.site-restore-confirm-checkbox`、恢复提交 `.site-restore-submit-btn`、维护提示 `.site-restore-maintenance`、恢复结果 `.site-restore-result`（含「前往登录」`.site-restore-relogin-btn`、「刷新页面」`.site-restore-reload-btn`）；整站自动备份区 `.site-auto-backup-section`、刷新 `.site-auto-backup-refresh-btn`、行 `.site-auto-backup-row[data-auto-backup-id]`、还原按钮 `.site-auto-backup-restore-btn`、二次确认 `.site-auto-restore-confirm-btn`。

### 改动文件

- `packages/shared/src/sources.ts`（导出 `MemberSourcesResponse`，含 `offlineMode`）
- `apps/server/src/modules/sources/search-service.ts`（成员来源响应返回 `offlineMode`）
- `apps/web/src/api/client.ts`（维护态拦截/清除、`apiDownloadWithMeta`、`parseDownloadFilename`）
- `apps/web/src/api/sources.ts`（同步/定时/状态 API 与共享 `MemberSourcesResponse`）
- `apps/web/src/api/site-backup.ts`（新增）
- `apps/web/src/stores/runtime.ts`（新增）
- `apps/web/src/utils/sync.ts`（新增）
- `apps/web/src/utils/site-backup.ts`（新增）
- `apps/web/src/components/admin/SourceSyncControls.vue`（新增）
- `apps/web/src/components/admin/AdminSiteBackupPanel.vue`（新增）
- `apps/web/src/components/admin/AdminSourcesPanel.vue`（接入同步面板、离线提示与选择器属性）
- `apps/web/src/components/admin/AddSourceModal.vue`（离线模式提示）
- `apps/web/src/components/layout/AppLayout.vue`（全局离线/维护横幅与 runtime 刷新）
- `apps/web/src/views/AdminView.vue`（备份页签接入整站备份面板，移除占位卡片）
- `apps/web/src/views/LibraryView.vue`（离线模式同步与重复提示）
- `apps/web/src/views/LoginView.vue`（恢复后登录提示）
- `apps/web/src/main.ts`（注册维护态处理器）
- `apps/web/src/utils/sync.test.ts`（新增）
- `apps/web/src/utils/site-backup.test.ts`（新增）
- `apps/web/src/api/site-backup.test.ts`（新增）
- `apps/web/src/stores/runtime.test.ts`（新增）
- `apps/web/src/api/client.test.ts`（扩展维护拦截与下载元数据测试）
- `apps/web/src/api/sources.test.ts`（扩展管理员同步端点测试）
- `docs/milestones/01-init/接口契约.md`（`GET /api/sources` 补充 `offlineMode` 与变更记录）
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t5-04-sync-site-backup-ui.md`

### 遗留与注意事项

- 未修改后端 `search.test.ts`（`offlineMode` 为新增响应字段，原有断言不受影响）；如测试角色希望在服务端单测中固化 `offlineMode`，可在 `apps/server/src/modules/sources/search.test.ts` 追加断言。
- 整站恢复成功后不会自动再次请求自动备份列表（旧会话可能已失效并触发 401 跳转），由结果面板与登录页提示引导使用备份中管理员重新登录；刷新页面后会重新读取整站自动备份列表。
- 恢复空站点时后端仍会创建恢复前自动备份（仅含初始管理员等已有初始化数据），界面按 `autoBackupId` 展示。
- 未触碰既有未提交改动（`docker/Dockerfile`、`docs/milestones/01-init/测试用例.md`）及未跟踪协作文档/配置；未提交、未 push。

## 2026-12-18 01:57 测试角色增量验证与构建

- 分支：master
- 状态：已完成｜全量单测 67 个测试文件 600 项全部通过；`pnpm --filter @rinova/shared build`、服务端 typecheck、`vue-tsc` 与 `pnpm build` 全量构建通过（前端构建仅 chunk 体积提示，无错误）｜下一负责人：测试（E2E 与里程碑验收）
