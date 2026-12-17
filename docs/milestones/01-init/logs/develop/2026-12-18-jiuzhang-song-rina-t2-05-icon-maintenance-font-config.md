# T2-05 单图维护、光学微调与字体配置后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T2-05
- 跳过环节：产品、设计（按既定需求与接口约定实现后端能力，无需求与界面变化）

## 2026-12-18 00:55 实现单图维护、替换、光学微调、单图下载与字体配置接口

- 分支：master
- 状态：已完成｜新增单图 PATCH/DELETE/替换/微调保存与重置/调整后与原始 SVG 下载接口、字体配置 `PUT /api/projects/:id/font-config` 与路径/文件名/格式校验、图标列表 Unicode 多格式搜索；补充共享 Schema 与后端/共享包单测；`pnpm typecheck`、`pnpm build` 通过并通过构建产物冒烟验证｜待办：测试执行本轮单测；T2-06 批量操作与草稿批量下载；T2-07 前端抽屉与字体配置弹窗接入｜下一负责人：测试或开发（由用户安排）

### 过程

- 共享包（`packages/shared`）：
  - `icons.ts`：新增 `expectedVersionSchema`（与 `monochromeConfirmSchema` 等价）、`deleteIconQuerySchema`、`updateIconSchema`、`replaceIconSchema`、`transformIconSchema`、`transformResetSchema`、`downloadSvgQuerySchema` 及对应输入类型；`updateIconSchema` 要求至少提供 `slug`/`displayName`/`keywords`/`groupId` 之一，`groupId` 支持 `null`/空字符串归入未分组，`keywords` 去重保序；新增 `parseUnicodeQuery`，支持裸十六进制 `E001`/`e001`、`U+E001`、`0xE001`、`\e001`、`\uE001`、`\xE001`、`&#xE001;`、十进制 `&#57345;`/`57345`，结果限定 `0..0x10FFFF`。
  - `projects.ts`：新增 `fontNameSchema`、`baseClassSchema`、`classPrefixSchema`、`normalizeFontDir`、`fontDirSchema`、`fontFileNameSchema`、`fontFormatSchema`、`fontConfigSchema` 与 `FontConfigInput`；`fontDir` 允许空或包内相对目录（单段 `[A-Za-z0-9][A-Za-z0-9._-]*`，拒绝绝对路径、外部协议/`//`、`.`/`..`、反斜杠与空段），非空自动补 `/`；`fileName` 仅允许 `^[a-zA-Z0-9][a-zA-Z0-9._-]*$`；`formats` 规范排序为 `woff2, woff, ttf` 并去重。
- 单图维护服务与路由（`apps/server/src/modules/icons`）：
  - 新增 `updateIcon`（`PATCH /api/projects/:id/icons/:iconId`）：校验未归档、图标存在与 `expectedVersion` 乐观锁；支持修改 `displayName`（空串清空）、`keywords`（空数组清空）、`groupId`（`null`/空串移入未分组，否则校验分组属于项目）、`slug` 改名（重复标识 `409 ICON_SLUG_CONFLICT`；目标空闲但存在历史记录时未确认返回 `409 SLUG_HISTORY_CONFIRMATION_REQUIRED` 及 `details.history`）。改名保留 `id`/`unicode`/原图与单色结果，并为旧标识追加 `fate = "renamed"`、`renamedToSlug = 新标识` 的历史记录（含旧编码、旧用途、旧图与操作人名快照），`project_unicodes.first_slug` 不变；字段无变化时幂等返回且不递增版本/`draftRevision`；实际写入时 `version + 1` 并递增项目 `draftRevision`。
  - 新增 `deleteIcon`（`DELETE /api/projects/:id/icons/:iconId?expectedVersion=`）：校验乐观锁；先记录 `fate = "deleted"` 历史，再调用 `detachUnicodeFromIcon` 将 `project_unicodes.icon_id` 置空（码位永久保留、不释放），删除图标行并递增项目 `draftRevision`；返回 `204`。复用旧标识确认后新图标获得下一个空闲码位，不转移旧编码。
  - 新增 `replaceIcon`（`POST /api/projects/:id/icons/:iconId/replace`）：先按导入 SVG 安全管线校验、净化、计算指纹与多色检测；事务内校验归档与乐观锁；保留 `id`/`slug`/`displayName`/`keywords`/`groupId`/`unicode`，更新原图、指纹、多色标记与来源信息并重置 `transform` 为默认值；多色新图切为 `svg-only`、保留旧 `monochromeSvg`（若有）并标记 `monochromeStale = true`；单色新图清除单色结果并沿用原 `mode`，字体图标尚无编码时补分配；`version + 1` 并递增项目 `draftRevision`。
  - 新增 `updateTransform` / `resetTransform`（`POST /api/projects/:id/icons/:iconId/transform`、`/transform/reset`）：校验归档与 `expectedVersion`，仅更新 `transform_json`（重置写默认值），不修改 `originalSvg`、`monochromeSvg`、`monochromeStale`、`slug`、`mode` 或 `unicode`；`version + 1` 并递增项目 `draftRevision`。
  - 新增 `getIconSvg`（`GET /api/projects/:id/icons/:iconId/svg?variant=adjusted|original`）：`adjusted` 用 `applyTransformToSvg` 烘焙当前微调（保留多色与渐变，默认变换原样返回），`original` 返回 `originalSvg`；响应 `image/svg+xml; charset=utf-8` 与 `Content-Disposition: attachment; filename="<slug>-draft.svg"` / `"<slug>-draft-original.svg"`；归档项目允许下载。
  - `listIcons` 搜索：`q` 在原有 slug/显示名称/关键词子串匹配基础上，增加 `parseUnicodeQuery` 解析出的码位与 `project_icons.unicode` 相等匹配（OR 关系）。
- 字体配置服务与路由（`apps/server/src/modules/projects`）：
  - 新增 `updateFontConfig` 与 `PUT /api/projects/:id/font-config`：全量覆盖六项配置；校验项目未归档；项目当前含任一 `mode = "font"` 图标时 `formats` 不可为空（`400 VALIDATION_ERROR`，`details` 定位 `formats`），全部为 `svg-only` 或无图标时允许空格式；写入 `font_config_json`、`font_config_updated_by/name/at`，递增 `draftRevision` 与 `updatedAt`，返回 `{ project }`；读取继续通过项目详情/列表的 `fontConfig`。
- 接口契约：`接口契约.md` 新增字体配置、单图 PATCH/DELETE/替换/微调保存与重置/SVG 下载接口说明，补充 Unicode 搜索格式与共享包导出，变更记录追加 T2-05。
- 测试（仅编写，未执行）：
  - 新增 `apps/server/src/modules/icons/maintenance.test.ts`：元数据/分组/改名与历史复用确认、无变化幂等、乐观锁与归档拦截；删除后历史记录、码位永久占用与复用不转移编码；替换保留标识/编码、重置微调、多色/单色切换与单色 stale；微调保存/重置不改原图与单色结果、非法参数与冲突；调整后/原始 SVG 下载响应头与内容、归档下载；Unicode 多格式与文本搜索。
  - 新增 `apps/server/src/modules/projects/font-config.test.ts`：鉴权、全量更新与规范化/编辑元数据、非法路径/文件名/格式/请求体不落库、字体图标存在时格式必选与纯 SVG 允许空格式、归档与不存在项目。
  - 更新 `packages/shared/src/icons.test.ts` 与 `projects.test.ts`：维护 Schema、Unicode 查询解析、字体配置规范化与非法输入校验。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过（shared、svg-engine、server、web）。
- 构建产物冒烟：导入单色图标获得 `E001`（57345）；PATCH 显示名称与关键词成功且版本递增；保存微调后默认 SVG 下载返回 `attachment; filename="home-draft.svg"` 且包含 `<g transform="matrix(`；字体配置更新返回 `fontDir = "assets/fonts/"`、`formats = ["woff2","ttf"]` 并递增 `draftRevision`；`q=U+E001` 命中 1 条；删除返回 `204` 且 `project_unicodes` 保留 `codepoint = 57345, icon_id = null`；删除后微调重置返回 `404`。
- 未执行任何单元测试（`pnpm test` 由测试角色执行）。

### 改动文件

- `packages/shared/src/icons.ts`
- `packages/shared/src/icons.test.ts`
- `packages/shared/src/projects.ts`
- `packages/shared/src/projects.test.ts`
- `apps/server/src/modules/icons/service.ts`
- `apps/server/src/modules/icons/routes.ts`
- `apps/server/src/modules/icons/maintenance.test.ts`
- `apps/server/src/modules/projects/service.ts`
- `apps/server/src/modules/projects/routes.ts`
- `apps/server/src/modules/projects/font-config.test.ts`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t2-05-icon-maintenance-font-config.md`
