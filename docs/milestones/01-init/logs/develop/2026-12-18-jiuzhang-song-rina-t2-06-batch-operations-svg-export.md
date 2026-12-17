# T2-06 批量操作与草稿 SVG 按需下载后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T2-06
- 跳过环节：产品、设计（按既定需求与架构接口列表实现后端能力，无需求与界面变化）

## 2026-12-18 01:03 实现统一 selection 批量操作与草稿 SVG ZIP 导出

- 分支：master
- 状态：已完成｜新增统一 `IconSelection`（`ids` 精确选择与 `complement` 筛选补集）解析、批量移动分组、批量去重添加关键词、批量删除预检/执行、批量单色逐项预览/确认（仅保存成功项、编码不足整体回滚）与草稿 SVG 批量 ZIP 导出（调整后/原始、`-draft` 文件名、`NOTICE.txt` 来源许可声明）；新增 `fflate@0.8.2` 打包依赖与 `KEYWORD_LIMIT_EXCEEDED` 错误码；补充共享 Schema 与后端单测并更新接口契约；`pnpm typecheck`、`pnpm build` 通过并通过构建产物冒烟验证｜待办：测试执行 T2-06 单测；T2-07 前端抽屉/导入/字体配置弹窗；T2-08 前端跨分页批量操作条与 M2 E2E｜下一负责人：测试（或由用户安排继续 T2-07/T2-08）

### 过程

- 共享包（`packages/shared`）：
  - `icons.ts`：抽出 `iconFilterSchema`（`q`、`groupId`）供列表与筛选补集共用；新增 `iconSelectionSchema`：`{ mode: "ids", ids }`（去重后 1–10000 项）或 `{ mode: "complement", filter?, excludeIds? }`（筛选条件同列表搜索，`excludeIds` 去重最多 10000 项）；新增 `batchMoveGroupSchema`（`groupId` 支持 `null`/空串归入未分组）、`batchAddKeywordsSchema`（1–20 个、单个 1–30 字符、trim 并去重保序）、`batchDeleteSchema`、`batchMonochromePreviewSchema`、`batchMonochromeConfirmSchema`、`draftSvgExportSchema`（`variant` 默认 `adjusted`）；补充 `BatchMoveResult`、`BatchDeletePreview`、`BatchMonochromePreviewResult`、`BatchMonochromeConfirmResult` 等结果类型与输入类型。
  - `error-codes.ts`：新增 `KEYWORD_LIMIT_EXCEEDED`（400）。
- 批量选择解析（`apps/server/src/modules/icons/service.ts`）：
  - `loadSelectionRows`：`ids` 模式按项目内 ID 查询，任一 ID 缺失返回 `404 ICON_NOT_FOUND`（`details.missingIds`）；`complement` 模式复用列表同一 `q`（文本 + Unicode 解析）与 `groupId`（含 `ungrouped`、不存在分组 `404 GROUP_NOT_FOUND`）条件并排除 `excludeIds`；结果按 `createdAt` 降序、`id` 降序；空结果返回 `400 VALIDATION_ERROR`（`details: [{ path: "selection", message: "未匹配到任何图标" }]`）。
  - 抽离 `buildIconSearchCondition` 供列表与补集选择共用；写操作在单个 `BEGIN IMMEDIATE` 事务内解析并执行，仅更新实际变化项；新增 `incrementProjectRevision` 按实际变更数量递增 `draftRevision`。
- 批量操作服务与路由（`apps/server/src/modules/icons`）：
  - `POST /api/projects/:id/icons/batch/move-group`：校验归档与目标分组；仅移动 `groupId` 与目标不一致的图标，`version + 1`、刷新修改人与时间；返回 `{ total, updated, unchanged }`；归档 `403`，目标分组缺失 `404 GROUP_NOT_FOUND`。
  - `POST /api/projects/:id/icons/batch/add-keywords`：按输入顺序为每个选中图标追加去重后的关键词（保留已有关键词顺序）；全部已存在时不写库；任一图标追加后超 20 个时整批回滚并返回 `400 KEYWORD_LIMIT_EXCEEDED`（`details.icons: [{ id, slug, count }]`）。
  - `POST /api/projects/:id/icons/batch/delete-preview`：只读（已归档可用）返回 `{ total, icons, invalidReferences }`；`icons` 摘要含 `className`（字体图标为当前配置 `prefix + slug`，`svg-only` 为 `null`）；`invalidReferences` 仅列字体图标的 Class、`unicode` 与 `U+E001` 形式 `unicodeLabel`；无任何副作用。
  - `POST /api/projects/:id/icons/batch/delete`：事务内逐图标写入 `fate = "deleted"` 历史记录、调用 `detachUnicodeFromIcon` 保留码位占用（`icon_id = NULL`）、删除图标行并按删除数递增 `draftRevision`；返回 `{ total, deleted }`。
  - `POST /api/projects/:id/icons/batch/monochrome-preview`：只读（已归档可用）逐项返回 `items` 状态 `ready`（含 `previewSvg`、`monochromeStale`、`hasMonochrome`）/`skipped`（`NOT_MULTICOLOR`）/`failed`（`MONOCHROME_CONVERSION_FAILED` 及原因）与 `convertible/skipped/failed` 计数；单项失败不影响其他项，不写库不占编码。
  - `POST /api/projects/:id/icons/batch/monochrome-confirm`：事务内逐项转换；非多色跳过、转换失败记失败且不写库不占编码；成功项写入 `monochromeSvg`、`monochromeStale = false`、`mode = "font"`，沿用已有编码，需新编码项统一调用 `allocateUnicodes` 批量分配，码位不足返回 `409 UNICODE_EXHAUSTED`（`details = { requested, available, missing, range }`）并整体回滚；`version + 1` 并刷新修改人；`draftRevision` 按 `confirmed` 递增；返回 `{ total, confirmed, skipped, failed, results }`，`results` 保持选择解析顺序，前端仅提交确认项（如 `ids`）。
  - `POST /api/projects/:id/svg-export`：按 `selection` 与 `variant`（默认 `adjusted`）打包草稿 SVG；`adjusted` 通过 `applyTransformToSvg` 烘焙已保存微调并保留多色/渐变，`original` 返回当前 `originalSvg`；单文件命名 `svg/<slug>-draft.svg` / `svg/<slug>-draft-original.svg`，压缩包名 `<projectSlug>-draft-svgs.zip` / `<projectSlug>-draft-original-svgs.zip`；根目录包含 UTF-8 `NOTICE.txt`（项目名/标识、共享草稿来源、图形类型、导出时间、文件数、逐图标来源类型/来源/许可与文件路径）；只读不触发发布，已归档项目仍可导出。
- 依赖与契约：`apps/server/package.json` 与 `pnpm-lock.yaml` 增加 `fflate@0.8.2`（纯 JS ZIP 打包/解包，用于导出与单测校验）；`接口契约.md` 新增 `IconSelection`、六个批量端点、`svg-export`、`KEYWORD_LIMIT_EXCEEDED`、共享导出与 T2-06 变更记录。
- 测试（仅编写，未执行）：
  - 新增 `apps/server/src/modules/icons/batches.test.ts`：精确 ID 与筛选补集移动分组（含 Unicode 搜索、排除、空选择、缺失 ID/分组、归档）、关键词去重与上限回滚、删除预检与执行（历史/编码保留/归档只读预检）、单色逐项预览（跳过/失败/无副作用/归档）、单色确认（仅确认成功项/复用编码/归档/缺失/空选择）、编码不足批量回滚与单个补确认、草稿 SVG 导出（调整后/原始 ZIP 内容、文件名、`NOTICE.txt`、补集选择、错误与归档/未登录）。
  - 更新 `packages/shared/src/icons.test.ts`：`iconSelectionSchema`、`iconFilterSchema` 及批量操作 Schema 校验。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过。
- 构建产物冒烟：批量移动分组返回 200；删除预检返回 `className: icon-home`、`unicodeLabel: U+E001`；批量单色预览 `convertible=1/skipped=1`；批量确认成功分配 `57346` 且 `mode=font`；`svg-export` 返回 `attachment; filename="smoke-draft-svgs.zip"` 且 ZIP 含 `NOTICE.txt`、`svg/badge-draft.svg`、`svg/home-draft.svg`；批量添加关键词返回 200。
- 未执行任何单元测试（`pnpm test` 由测试角色执行）。

### 改动文件

- `packages/shared/src/error-codes.ts`
- `packages/shared/src/icons.ts`
- `packages/shared/src/icons.test.ts`
- `apps/server/package.json`
- `pnpm-lock.yaml`
- `apps/server/src/modules/projects/service.ts`
- `apps/server/src/modules/icons/service.ts`
- `apps/server/src/modules/icons/routes.ts`
- `apps/server/src/modules/icons/batches.test.ts`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t2-06-batch-operations-svg-export.md`
