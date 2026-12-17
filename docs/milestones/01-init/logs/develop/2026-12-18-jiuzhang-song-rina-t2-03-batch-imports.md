# T2-03 批量导入、冲突处理与历史标识复用后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T2-03
- 跳过环节：产品、设计（后端导入接口与数据表变更，无需求与界面变化）

## 2026-12-18 00:47 升级批量导入分析/提交，新增历史标识表与冲突/重图/复用确认逻辑

- 分支：master
- 状态：已完成｜新增 `project_slug_history` 表与迁移、`slug-history.ts` 记录/查询助手；`imports/analyze` 与 `imports/commit` 兼容单枚并新增批量模式，支持同批次标识重复拦截、草稿重名默认跳过/显式替换、相同图形检测（项目内与同批次）、空闲历史标识复用确认、多色默认仅 SVG 与批量原子事务；`pnpm typecheck`、`pnpm build` 通过并通过构建产物冒烟验证批量分析/提交、历史复用确认、显式替换与错误码；已编写批量导入单元测试（开发未执行，待测试角色执行）｜待办：测试执行 T2-03 单测；T2-04 接入 Unicode 分配与单色转换接口；T2-05 在删除/改名时调用 `recordSlugHistory` 写入历史并实现单图维护；T2-07 前端批量导入弹窗｜下一负责人：开发（T2-04 或 T2-05）

### 过程

- 数据模型：`db/schema.ts` 新增 `project_slug_history`（id、project_id、slug、last_unicode、last_mode、last_svg、fate、renamed_to_slug、recorded_by_name、recorded_at，索引 `(project_id, slug, recorded_at)`，项目级联删除）；使用 `drizzle-kit generate` 生成 `drizzle/0002_project_slug_history.sql` 与快照；新增 `modules/icons/slug-history.ts` 提供 `recordSlugHistory`（供 T2-05 删除/改名写入）与 `findLatestSlugHistory`（按 `recorded_at DESC, id DESC` 取最近记录）。
- 共享契约与错误码：`error-codes.ts` 新增 `BATCH_SLUG_CONFLICT`、`SLUG_HISTORY_CONFIRMATION_REQUIRED`、`DUPLICATE_GRAPHIC_CONFIRMATION_REQUIRED`；`icons.ts` 新增 `batchImportAnalyzeSchema`、`importBatchCommitSchema`、`importBatchItemSchema`，扩展 `importCommitSchema` 的 `replaceExisting`/`confirmHistoryReuse`/`allowDuplicateGraphic` 可选决策字段，扩展 `ImportAnalysis`（`isMulticolor`、`mode`、`candidateSlug`、`slugConflict`、`batchSlugConflict`、`duplicateGraphic`、`historyReuse`）及批量响应类型。
- 导入分析（`modules/icons/service.ts` + `routes.ts`）：
  - 单枚兼容请求仍返回 `{ analysis }`；含 `items` 数组的批量请求（1–500 项）返回 `{ items }`，逐项校验 SVG 并将内容错误体现在该项 `ok:false, error:{code,message}`；
  - 使用规范化 `computeGraphicHash` 比对项目草稿与同批次其他项，返回 `duplicateGraphic: { existingIcons, batchIndices }`；
  - 计算 `candidateSlug = slug ?? suggestedSlug`，返回草稿重名 `slugConflict`、同批次候选标识冲突 `batchSlugConflict`、空闲历史标识 `historyReuse`（最近记录），并按 `analyzeSvgColors` 给出 `isMulticolor` 与建议 `mode`。
- 导入提交（批量/单枚同事务逻辑）：
  - 批量请求在单个 `BEGIN IMMEDIATE` 事务内顺序处理；忽略 `skip` 项后同批次相同 `slug` 直接返回 `409 BATCH_SLUG_CONFLICT`（含 `conflicts` 明细），不写入任何数据；
  - 草稿重名：批量模式未传 `replaceExisting: true` 默认跳过（`SLUG_CONFLICT`），单枚模式返回 `409 ICON_SLUG_CONFLICT`；显式替换保留 id/slug/unicode/createdAt，更新图形、指纹、来源、可选元信息，重置变换并 `version + 1`；新图多色时 `mode = svg-only`、保留旧 `monochromeSvg` 并标记 `monochromeStale = 1`，新图单色时清除 `monochromeSvg/monochromeStale` 并沿用原 `mode`；
  - 空闲历史标识：未传 `confirmHistoryReuse: true` 时批量跳过（`HISTORY_REUSE_UNCONFIRMED`）并返回历史信息，单枚返回 `409 SLUG_HISTORY_CONFIRMATION_REQUIRED`；确认后导入为新图标（旧编码不转移）；
  - 相同图形：项目已有或同批次其他项指纹相同且未传 `allowDuplicateGraphic: true` 时批量跳过（`DUPLICATE_GRAPHIC`，返回 `duplicateOf`）或单枚 `409 DUPLICATE_GRAPHIC_CONFIRMATION_REQUIRED`；同批次重复图形按项确认，未确认项全部跳过，确认项独立创建；
  - 新建图标按多色检测设置 `mode/isMulticolor`，`unicode = null`、`monochromeSvg = null`、`transform` 默认；批量结果返回 `{ results, icons }`，`draftRevision` 按实际创建/替换项数递增（全跳过不改动项目）；任一 SVG 非法（`400` + `details.errors` 各项明细）、分组非法或归档状态均整批回滚。
- 文档与测试：`接口契约.md` 更新导入错误码、IconItem 初始状态说明、analyze/commit 批量请求响应与决策字段，以及变更记录；新增 `imports-batch.test.ts` 覆盖批量分析、默认跳过、显式确认、替换、原子回滚与单枚确认错误。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过。
- 构建产物冒烟：单枚提交/批量分析冲突与同批次重复/批量提交默认跳过（`SLUG_CONFLICT`、`DUPLICATE_GRAPHIC`）与创建成功、`BATCH_SLUG_CONFLICT` 409、`SLUG_HISTORY_CONFIRMATION_REQUIRED` 409、`DUPLICATE_GRAPHIC_CONFIRMATION_REQUIRED` 409、确认复用历史标识创建成功、多色替换保留 Unicode/version+1/置 `svg-only` 与 `monochromeStale = 1`、`draftRevision` 按写入数递增均符合预期。
- 未执行任何单元测试（`pnpm test` 由测试角色执行）。

### 改动文件

- `packages/shared/src/error-codes.ts`
- `packages/shared/src/icons.ts`
- `apps/server/src/db/schema.ts`
- `apps/server/drizzle/0002_project_slug_history.sql`
- `apps/server/drizzle/meta/0002_snapshot.json`
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/src/modules/icons/slug-history.ts`
- `apps/server/src/modules/icons/service.ts`
- `apps/server/src/modules/icons/routes.ts`
- `apps/server/src/modules/icons/imports-batch.test.ts`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t2-03-batch-imports.md`
