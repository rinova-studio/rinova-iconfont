# T2-04 Unicode 按需永久分配与多色转换后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T2-04
- 跳过环节：产品、设计（后端编码分配与单色转换接口实现，无需求与界面变化）

## 2026-12-18 00:51 实现永久 Unicode 分配器、单色预览/确认与用途切换接口

- 分支：master
- 状态：已完成｜新增 `project_unicodes` 表与迁移、`unicode-allocator.ts`（`E001–F8FF` 共 6399 个码位、最小空闲分配、耗尽报缺口、解绑保留占用）；导入提交为 `font` 新图标按序分配编码、替换保留/补分配；新增单色预览（无副作用）、单色确认（分配/沿用编码）与用途切换接口（`expectedVersion` 乐观锁 409 `ICON_CONFLICT`、保留原编码）；多色替换标记 `monochrome_stale`；`pnpm typecheck`、`pnpm build` 通过并通过构建产物冒烟验证｜待办：测试执行 T2-04 单测；T2-05 单图维护/替换/删除接入 `detachUnicodeFromIcon` 并使用乐观锁；T2-06 批量操作复用分配器与单色转换；T2-07 前端抽屉接入新接口｜下一负责人：开发（T2-05）

### 过程

- 数据模型与分配器：
  - `db/schema.ts` 新增 `project_unicodes`（`project_id` + `codepoint` 联合主键、`icon_id` 可空外键 `ON DELETE SET NULL`、`first_slug`、`allocated_at`，索引 `(project_id, icon_id)`）；生成 `drizzle/0003_project_unicodes.sql` 与快照；
  - `modules/icons/unicode-allocator.ts`：`allocateUnicode` 按项目取最小空闲码位插入占用记录，`allocateUnicodes` 批量分配，`detachUnicodeFromIcon` 将 `icon_id` 置空但保留占用，`UnicodeExhaustedError` 携带 `requested/available/missing`；范围 `0xE001..0xF8FF`（6399 个）。
- 导入分配集成（`modules/icons/service.ts`）：`processCommit` 在事务内创建 `mode = "font"` 的新图标先插入图标行再分配 Unicode 并回写 `unicode`，`svg-only` 不占编码；替换已有图标保留原 `unicode`，若替换后仍为字体且原无编码则补分配；批量按输入顺序分配；耗尽时抛出 `409 UNICODE_EXHAUSTED`（details `{ requested, available, missing, range: "E001–F8FF" }`）并整体回滚。
- 单色预览/确认与用途切换：
  - `previewMonochrome`（`POST /api/projects/:id/icons/:iconId/monochrome-preview`）：仅多色图标可调用（否则 `400 ICON_NOT_MULTICOLOR`），基于 `originalSvg` 调用 `convertToMonochrome` 返回 `{ previewSvg, isMulticolor, monochromeStale }`，不写库、不分配编码、不递增版本与 `draftRevision`；转换异常返回 `422 MONOCHROME_CONVERSION_FAILED`；
  - `confirmMonochrome`（`POST /api/projects/:id/icons/:iconId/monochrome-confirm`）：校验未归档、多色、`expectedVersion`（不匹配返回 `409 ICON_CONFLICT`，`details.current` 为最新 `IconItem`）；转换失败不覆盖已有 `monochromeSvg`；成功后写入 `monochromeSvg`、`monochromeStale = false`、`mode = "font"`，无编码时分配（已有编码沿用），`version + 1` 并递增项目 `draftRevision`；
  - `setIconMode`（`POST /api/projects/:id/icons/:iconId/mode`）：`font → svg-only` 保留原 `unicode`/`monochromeSvg`/`monochromeStale` 并 `version + 1`；`svg-only → font` 要求多色图标具备已确认未过期的 `monochromeSvg`（否则 `400 MONOCHROME_CONFIRMATION_REQUIRED`），沿用或按需分配 Unicode；目标用途与当前一致（且字体已有编码）时幂等返回不改库不增版本；写入操作均校验归档与乐观锁并递增项目 `draftRevision`；
  - 多色原图替换标记 `monochromeStale = true` 并保留旧单色结果（T2-03 导入替换逻辑与 T2-04 测试覆盖），重新确认后以新原图结果覆盖并清除过期标记，码位沿用。
- 共享包与契约：`IconItem` 增加 `monochromeSvg`/`monochromeStale` 暴露；错误码新增 `ICON_CONFLICT`、`ICON_NOT_MULTICOLOR`、`MONOCHROME_CONVERSION_FAILED`、`MONOCHROME_CONFIRMATION_REQUIRED`、`UNICODE_EXHAUSTED`；新增 `monochromeConfirmSchema`、`setIconModeSchema`、`MonochromePreview` 类型；`接口契约.md` 更新导入字体图标分配说明、IconItem 示例与三个新接口文档、变更记录。
- 测试：新增 `unicode-allocator.test.ts` 与 `unicodes.test.ts`（按需分配顺序、批量分配顺序、预览无副作用、确认/切换/冲突、转换失败保留旧单色、多色替换 stale 与复确认复用编码、并发乐观锁、编码耗尽仍可导入 svg-only 与复用旧码）；同步更新 `icons.test.ts` 与 `imports-batch.test.ts` 因导入分配编码而变化的断言。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过。
- 构建产物冒烟：单色/多色导入依次获得 `E001`、`E002`/`null`；多色预览不写库；确认后 `mode = font`、`unicode = E003`、`version = 2`；切换 `svg-only` 保留 `E003`、切回 `font` 复用 `E003`；后续导入获得 `E004`；对单色图标调用确认返回 `400 ICON_NOT_MULTICOLOR`。
- 未执行任何单元测试（`pnpm test` 由测试角色执行）。

### 改动文件

- `packages/shared/src/error-codes.ts`
- `packages/shared/src/icons.ts`
- `apps/server/src/db/schema.ts`
- `apps/server/drizzle/0003_project_unicodes.sql`
- `apps/server/drizzle/meta/0003_snapshot.json`
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/src/modules/icons/unicode-allocator.ts`
- `apps/server/src/modules/icons/unicode-allocator.test.ts`
- `apps/server/src/modules/icons/service.ts`
- `apps/server/src/modules/icons/routes.ts`
- `apps/server/src/modules/icons/unicodes.test.ts`
- `apps/server/src/modules/icons/icons.test.ts`
- `apps/server/src/modules/icons/imports-batch.test.ts`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t2-04-unicodes-monochrome.md`
