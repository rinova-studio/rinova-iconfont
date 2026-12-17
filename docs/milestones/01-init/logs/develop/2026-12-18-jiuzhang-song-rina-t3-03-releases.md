# T3-03 发布编排、互斥锁与历史版本交付后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T3-03
- 跳过环节：产品、设计（后端发布与版本交付接口实现，无需求与界面变化）

## 2026-12-18 01:30 实现发布预检、发布编排、历史版本查询下载与按需 SVG 导出

- 分支：master
- 状态：已完成｜新增 `releases`/`release_icons` 表与 `0005_releases` 迁移；实现发布预检（差异/失效引用/推荐版本号/草稿修订号）、发布提交（`expectedDraftRevision` 防漂移、`isPublishing` 互斥与启动残留锁自愈、失效引用二次确认、版本号校验、冻结快照、异步编译、`tmp` 原子重命名、失败回滚清理、写入版本与版本图标并清空草稿待发删除）、版本列表/详情内搜索分页/ZIP 下载/历史版本按需 SVG 导出；单图与批量删除接入 `project_draft_deletions` 追踪；补充共享 API Schema/类型、单测与接口契约｜待办：测试执行新增测试并补充测试报告；T3-05 单项目备份/T3-06 前端发布向导与版本页；T3-07 前端归档/删除/备份；T3-04 前端接入；下一负责人：开发（T3-05/T3-06）或测试

### 过程

- 数据模型与共享契约：
  - `apps/server/src/db/schema.ts` 新增 `releases`（含 `seqNo`、发布人快照、字体配置/格式、图标统计、`changesJson`、`breakingChangesJson`、ZIP 相对路径/大小/SHA-256）与 `release_icons`（版本图标完整快照与 `lastModifiedByName/At`），生成 `drizzle/0005_releases.sql` 与快照。
  - 新增 `packages/shared/src/release-api.ts`：`publishReleaseSchema`、`releaseDetailQuerySchema`、`releaseSvgExportSchema`/`releaseIconSelectionSchema` 与 `ReleaseSummary`/`ReleaseDetail`/`ReleaseIconItem`/`ReleasePreviewResponse`/`ReleaseListResponse`/`ReleaseDetailResponse`/`ReleasePublishResponse` 类型；错误码新增 `DRAFT_CHANGED`、`VERSION_ALREADY_EXISTS`、`RELEASE_NOT_FOUND`、`BREAKING_REFERENCES_CONFIRMATION_REQUIRED`、`EMPTY_RELEASE`、`NO_RELEASE_CHANGES`、`RELEASE_COMPILE_FAILED`。
- 发布服务（`apps/server/src/modules/releases/service.ts` / `routes.ts`）：
  - `previewRelease`：校验项目存在且未归档，读取最新版本 `release_icons`、当前草稿、分组与 `project_draft_deletions`，调用共享 `computeReleaseDiff`/`recommendNextVersion`，返回 `draftRevision`、`recommendedVersion`、`latestRelease` 与完整 `diff`。
  - `publishRelease`：第一阶段 `BEGIN IMMEDIATE` 事务校验归档、`isPublishing`、`expectedDraftRevision`（`409 DRAFT_CHANGED` `details.currentDraftRevision`）、版本号格式/唯一性（`400 VALIDATION_ERROR`/`409 VERSION_ALREADY_EXISTS`）、非空图标（`400 EMPTY_RELEASE`）、无变更拦截（`409 NO_RELEASE_CHANGES`）、失效引用确认（`409 BREAKING_REFERENCES_CONFIRMATION_REQUIRED` `details.breakingChanges`），冻结项目/图标/配置/差异快照并置 `isPublishing = true`；第二阶段调用 `@rinova/font-compiler` 编译，失败或落盘异常时清理临时与目标 ZIP、恢复 `isPublishing = false`，单图标失败映射 `422 RELEASE_COMPILE_FAILED`（`details.failures`）；成功后以 `tmp/` 写入并原子 `rename` 至 `storage/releases/<projectId>/<releaseId>.zip`，在单一事务内写入 `releases`（`changes_json` 保存图标+配置变更、`breaking_changes_json` 保存失效引用）、逐行写入 `release_icons`、清空 `project_draft_deletions`、更新 `latestReleaseId`/`releaseCount`/`isPublishing`/`updatedAt`；服务启动时在 `buildApp` 中复位残留 `is_publishing = 1`（无 `projects` 表时跳过兼容空库测试）。
  - 删除追踪：`icons/service.ts` 单图删除与批量删除在事务内按最新版本 `release_icons.draft_icon_id` 查找被删版本图标并调用 `recordDraftDeletions`；仅未发布过的草稿图标不记录。
  - `listReleases`、`getRelease`（`q` 支持 slug/显示名称/关键词/Unicode 文本解析，分页与版本图标分页）、`downloadReleaseZip`（路径越界检查、`X-Content-SHA256`、归档允许）、`exportReleaseSvgs`（`ReleaseIconSelection` 精确/补集 + 分组/搜索排除、调整后/原始 SVG 文件名含版本号、附带 `THIRD_PARTY_LICENSES.txt`、归档允许）。
- 路由与依赖：注册 `/api/projects/:id/releases/preview`、`/releases`、`/releases/:releaseId`、`/download`、`/svg-export`；`apps/server` 增加 `@rinova/font-compiler` 工作区依赖；`app.ts` 注入数据路径与发布服务。
- 测试（仅编写/随集成由测试角色执行）：`apps/server/src/modules/releases/releases.test.ts` 覆盖首次发布与 ZIP 内容/清单/详情搜索分页、二次发布/失效引用确认/版本递增/草稿漂移/重复版本/空项目/无变更、删除追踪与发布后清理、单图编译失败回滚与锁/临时文件清理、历史版本按需导出调整后/原始/补集选择与归档只读下载；修正 `packages/shared/src/releases.test.ts` 超长版本号测试输入（`9` 重复 64 次使递增结果超过 64 字符上限）。
- 接口契约：新增「发布与版本历史」章节（版本对象、5 个发布接口）、发布错误码、`@rinova/font-compiler`/`releases`/`release-api` 共享导出说明，变更记录追加 T3-01、T3-03。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、font-compiler、server、web、tests/e2e）。
- `pnpm build`：通过（包含 font-compiler/server/web 构建）。
- 全量单元测试集成运行：`pnpm test` 41 文件 340 用例全部通过（含 T3-01 字体编译、T3-02 差异引擎、T3-03 发布与版本、T3-04 归档删除、T2-08 批量前端单测）。

### 改动文件

- `packages/shared/src/error-codes.ts`
- `packages/shared/src/release-api.ts`
- `packages/shared/src/index.ts`
- `packages/shared/src/releases.test.ts`
- `apps/server/src/db/schema.ts`
- `apps/server/drizzle/0005_releases.sql`
- `apps/server/drizzle/meta/0005_snapshot.json`
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/package.json`
- `pnpm-lock.yaml`
- `apps/server/src/app.ts`
- `apps/server/src/modules/icons/service.ts`
- `apps/server/src/modules/releases/service.ts`
- `apps/server/src/modules/releases/routes.ts`
- `apps/server/src/modules/releases/releases.test.ts`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t3-03-releases.md`
