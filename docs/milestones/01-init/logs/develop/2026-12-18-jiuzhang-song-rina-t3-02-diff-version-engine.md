# T3-02 草稿差异、失效引用与版本号引擎

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T3-02
- 跳过环节：产品、设计（按既定需求与核心引擎设计实现共享算法、数据表与后端辅助，无新增需求与界面变化）

## 2026-12-18 01:25 实现草稿变更明细、失效引用判定与默认版本号引擎

- 分支：master
- 状态：已完成｜新增 `packages/shared/src/releases.ts` 纯引擎（8 类变更明细对比、5 类失效引用判定、默认版本号递增与版本号校验）并从 `index.ts` 导出；`db/schema.ts` 追加 `project_draft_deletions` 表并通过 drizzle-kit 生成 `0004_project_draft_deletions` 迁移及快照；新增 `modules/releases/deletion-tracking.ts` 删除追踪辅助；编写共享包与服务端单元测试（开发未执行，待测试角色执行）；`pnpm typecheck`、`pnpm build` 通过｜待办：测试执行 T3-02 单测；T3-03 接入 releases/release_icons 表、发布编排与快照映射；T3-06 消费差异/失效引用/推荐版本号类型；T3-07 补写接口契约｜下一负责人：开发（T3-03）

### 过程

- 共享包纯引擎（`packages/shared/src/releases.ts`，由 `index.ts` 导出）：
  - 类型：`FontConfigSnapshot`、`FontConfigField`、`FONT_CONFIG_FIELDS`、`FONT_CONFIG_FIELD_LABELS`、`RELEASE_CHANGE_CATEGORIES`、`ReleaseIconChangeCategory`、`ReleaseChangeCategory`、`ICON_CHANGE_CATEGORIES`、`RELEASE_CHANGE_CATEGORY_LABELS`、`ReleaseMetadataField`、`ReleaseIconSnapshot`、`DraftIconSnapshot`、`ProjectDraftDeletionRecord`、`ProjectSnapshotInput`、`ReleaseChangeItem`、`ReleaseConfigChangeItem`、`InvalidReferenceType`、`InvalidReferenceItem`、`ReleaseIconStats`、`ReleaseDiffResult`、`ReleaseVersionErrorCode`、`ReleaseVersionValidation`、`RecommendedVersionSource`、`RecommendVersionInput`、`RecommendedVersion` 及辅助函数 `formatUnicodeLabel`、`iconClassName`、`iconHtmlReference`。
  - 变更明细 `computeReleaseDiff`：按 `draftIconId` 关联 `baseIcons`（最近成功发布快照）与 `draftIcons`（草稿）；`graphicHash` 变化判替换（双方均有 hash 时比较 hash，否则回退 `originalSvg` 比较；替换优先于图形调整），`graphicHash` 未变但 `transform` 规范化比较变化判图形调整，`slug` 变化判英文标识变更，`mode` 切换判用途变化，仅 `displayName`/`keywords`/分组（base 有 `groupId` 时按 `groupId`，否则回退 `groupName`）变化判属性修改；草稿新增为新增，首次发布全部归新增；删除项优先用 `draftDeletions`（按 `releaseIconId`，回退 `slug`）取删除人名称与时间，缺失时操作人为 `null`；图标类变更操作人与时间取草稿 `updatedByName`/`updatedAt`。输出按类别顺序平铺 `changes`（added、replaced、transformed、renamed、metadata_updated、mode_changed、deleted），`configChanges` 单独列出 `fontName`/`baseClass`/`prefix`/`fontDir`/`fileName`/`formats` 字段变化与配置修改人/时间（`formats` 按数组逐项比较），`counts` 汇总 8 类，另含 `isFirstRelease`、`hasChanges`、`hasBreakingChanges`、`iconStats`（基础/草稿/字体/仅 SVG 数量）。
  - 失效引用 `breakingChanges`：`font_icon_deleted`（原字体图标删除，原 Class/Unicode 均失效并保留编码）、`font_changed_to_svg_only`（字体改仅 SVG，给出 `svg/<slug>.svg` 新写法）、`icon_slug_changed`（仅当新旧均为字体图标，原 Class 失效并给出新 Class/HTML 引用，Unicode 保留有效不列失效）、`font_config_changed`（草稿存在字体图标且 `baseClass` 或 `prefix` 变化，列出旧/新规则与示例）、`class_reassigned`（原字体图标 slug 被删除或改名后由另一枚字体图标复用，给出新旧图形、Class、Unicode 及 `oldUnicodeInvalid` 判定）；仅改显示名称、关键词、分组、图形或微调不触发二次确认。
  - 版本号：`releaseVersionSchema` 校验去空白后 1–64 位 `^[A-Za-z0-9][A-Za-z0-9._-]*$`；`validateReleaseVersion` 返回规范化版本、格式错误或 `VERSION_ALREADY_EXISTS` 冲突信息（`RELEASE_VERSION_CONFLICT_CODE` 常量暂放 releases.ts，未改动 `error-codes.ts`）；`recommendNextVersion` 首次发布 `v1`，可识别尾段数字用 `BigInt` 只增最后一段并保留前缀（`v9`→`v10`、`2.5.0`→`2.5.1`、`v009`→`v10`），不可识别回退 `v{lastSeqNo+1}`（缺省 `releaseCount+1`），返回 `nextSeqNo`、`conflict`、`errorCode`、`message`，冲突不自动跳过版本号。
- 服务端数据模型与迁移：
  - `apps/server/src/db/schema.ts` 仅追加 `projectDraftDeletions`（`project_draft_deletions`：id、project_id FK cascade、release_icon_id、slug、display_name、unicode 可空、mode、last_svg、deleted_by 可空 FK users set null、deleted_by_name、deleted_at，索引 `idx_project_draft_deletions_project_id`）；未创建 `releases`/`release_icons` 表，避免与 T3-03 冲突。
  - 使用 `drizzle-kit generate` 生成 `apps/server/drizzle/0004_project_draft_deletions.sql`、`meta/0004_snapshot.json` 并追加 `meta/_journal.json`（idx 4）。
- 服务端删除追踪辅助（`apps/server/src/modules/releases/deletion-tracking.ts`）：
  - 类型 `DraftDeletionReleaseIcon`、`RecordDraftDeletionInput`、`RecordDraftDeletionsInput`；函数 `recordDraftDeletion`、`recordDraftDeletions`（按 `releaseIconId` 去重、同项目同 `releaseIconId` 旧记录先删后插实现覆盖、使用 ULID 与传入/当前时间、同批共享操作人与时间）、`listProjectDraftDeletions`（按 `deletedAt DESC, slug ASC`，返回结构与共享 `ProjectDraftDeletionRecord` 兼容，可直接作为 `ProjectSnapshotInput.draftDeletions`）、`clearProjectDraftDeletions`（仅清目标项目并返回删除行数）、`toProjectDraftDeletionRecord`。
  - T3-03 接入约定：在删除图标（单图 DELETE 与批量删除）事务中，先用 `release_icons` 按 `latest_release_id` 与 `draft_icon_id` 查出命中上一版的图标，映射为 `DraftDeletionReleaseIcon`（`releaseIconId = release_icons.id`、`lastSvg` 取该版原始/当前保存 SVG），仅对命中项调用 `recordDraftDeletion(s)`；草稿中新增且未发布过的图标删除时不传；发布成功后在同一事务调用 `clearProjectDraftDeletions`；预览发布时以 `listProjectDraftDeletions` 传入 `computeReleaseDiff`；`ReleaseIconSnapshot` 映射 `release_icons` 行时建议 `releaseIconId = id`、`draftIconId = draft_icon_id`，`graphicHash` 可留空（引擎回退比较 `originalSvg`）或由服务端按需补充。
- 测试（仅编写，未执行）：
  - `packages/shared/src/releases.test.ts`：辅助格式化、首次发布全新增、替换/图形调整/回退指纹比较、改名、属性修改（含无 `groupId` 回退 `groupName`）、用途切换、删除取删除人时间、配置变更字段与数组比较、多类别叠加、类别顺序；5 类失效引用含旧/新 Class 与 Unicode 保留、中文原因与建议、无失效场景（仅属性/图形/微调、仅 SVG 删除/改名、无字体图标配置变化）；版本号 schema、唯一冲突、`v1`/`v9`→`v10`/`2.5.0`→`2.5.1`/大整数/`v009`、不可识别回退与 `lastSeqNo`、推荐冲突与非法参数。
  - `apps/server/src/modules/releases/deletion-tracking.test.ts`：空库自动迁移建表列/索引、单条与批量记录字段、项目隔离、批内去重与重复覆盖、空数组、`deleted_by` SET NULL、项目级联删除、清理范围与计数。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、font-compiler、server、web、tests/e2e）。首次运行因并行任务 `apps/web` 尚未收口出现 `apps/web/src/api/projects.test.ts` 未使用参数报错，重试后通过（未修改他人文件）。
- `pnpm build`：通过（shared、svg-engine、font-compiler、server、web）。
- 未执行任何单元测试（`pnpm test` 由测试角色执行）。

### 接口契约补充建议（未改 `接口契约.md`）

- 待 T3-03/T3-06 补充 `POST /api/projects/:id/releases/preview` 与 `POST /api/projects/:id/releases` 契约时：新增错误码 `VERSION_ALREADY_EXISTS`（409，版本号已存在，提示修改并保留历史版本）；说明 `changes`（8 类含 `configChanges` 单独字段）、`counts`、`breakingChanges`、`recommendedVersion = { version, source, nextSeqNo, conflict, errorCode, message }`；确认 `changes_json` 保存 `changes`，`breaking_changes_json` 保存 `breakingChanges`；补充项目草稿删除记录表 `project_draft_deletions` 与删除追踪接入点；在「共享包导出」补充 `computeReleaseDiff`、`recommendNextVersion`、`validateReleaseVersion`、`releaseVersionSchema`、`formatUnicodeLabel`、`iconClassName`、`iconHtmlReference` 及相关类型。

### 改动文件

- `packages/shared/src/releases.ts`
- `packages/shared/src/releases.test.ts`
- `packages/shared/src/index.ts`
- `apps/server/src/db/schema.ts`
- `apps/server/drizzle/0004_project_draft_deletions.sql`
- `apps/server/drizzle/meta/0004_snapshot.json`
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/src/modules/releases/deletion-tracking.ts`
- `apps/server/src/modules/releases/deletion-tracking.test.ts`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t3-02-diff-version-engine.md`
