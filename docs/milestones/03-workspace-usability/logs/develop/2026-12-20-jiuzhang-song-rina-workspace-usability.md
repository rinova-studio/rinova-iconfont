# workspace-usability

- 角色：开发
- 人员：Rina
- 里程碑：03-workspace-usability
- 关联：T3-01–T3-09（需求 R01–R48）

## 2026-12-20 05:37 完成里程碑 3 全量开发、单元测试编写、契约同步与构建核验

- 分支：master
- 状态：已完成｜T3-01–T3-09 全部代码、7 份单元测试、`docs/接口契约.md` 与里程碑任务状态已完成，`pnpm typecheck` 与 `pnpm build` 全部通过（开发严格未执行任何测试）｜无阻塞｜交测试执行单元测试（`pnpm test`）与 E2E 测试（`pnpm test:e2e`）并输出测试报告

### 过程

1. **共享契约与数据库演进（T3-01）**：
   - 在 `packages/shared` 新增首页跨库检索（`home.ts`）、跨项目图标复用（`copy.ts`）、AI 图标服务与创作（`ai.ts`）、个人访问令牌与只读 MCP 工具（`mcp.ts`）Schema/类型及对应错误码；补充 `font-compiler` 字体接入产物说明。
   - 新增 Drizzle 迁移 `0007_api_tokens.sql` 与 `api_tokens` 表结构，升级整站备份格式兼容新表；改造 `auth-guard.ts` 支持只读 Bearer PAT（`Authorization: Bearer rin_...`）实时核验账号启用状态与令牌撤销状态，且严格限制只读令牌仅可访问 `/api/mcp` 与冻结版本包下载，其余路由一律返回 `403 FORBIDDEN`。

2. **后端核心能力（T3-02–T3-04）**：
   - 首页跨库检索：`GET /api/home/gallery` 仅查询已发布项目及其最新发布快照，支持按库信息与图标名称/标识/关键词/Unicode 跨库搜索并返还最多 7 枚代表/命中缩略图，绝不泄露草稿或未发布项目。
   - 跨项目图标复用：`POST /api/projects/:id/copy/analyze` 与 `commit` 支持从源项目草稿或指定历史版本批量复用到目标草稿，完整校验来源存在性、草稿乐观锁、目标项目归档/同项目拦截、SVG 安全与单色规则，以及重名/同批重名/历史占用/相同图形冲突，支持部分成功与失败原地重试。
   - AI 图标服务与创作：新增 `modules/ai`（`crypto.ts`、`validator.ts`、`provider.ts`、`service.ts`、`routes.ts`），密钥以 AES-256-GCM 加密落盘且绝不回显或泄露日志；支持管理员配置/测试/启用（改配置自动关闭并重置测试状态，测试区分连通性与 SVG 合规）、普通成员状态查询、单图标范围拦截与最多 4 枚单色 24×24 候选生成（含可选单图参考与有限次修复）、以及局部框选调整与选区外越界核验。
   - 个人只读访问令牌与 MCP 服务：新增 `modules/tokens`（`GET/POST /api/profile/tokens`、`DELETE /api/profile/tokens/:id`）与 `modules/mcp`（`GET/POST /api/mcp`，JSON-RPC 2.0 协议），实现 `list_libraries`、`list_releases`、`get_release`、`search_icons`、`get_icons`、`download_release` 六个只读工具，严格锁定版本快照、纯 SVG 不虚构字体、许可缺失标注 `unknown`、冻结 ZIP SHA-256 与 Web 下载一致。

3. **前端工作区重构与新交互（T3-05–T3-08）**：
   - 设计系统与全局框架：升级 `tokens.css` 与 `base.css`（AI 紫韵 `.ai-skin` 令牌、统一 `36px` 控件高度、`100dvh` 独立滚动与低高度回退、指针入点 `--hit`/`--wave` 径向波纹与 `2px` 焦点内框）；新增 `AppIcon.vue` 内置操作图标、`NearPopover.vue` 无蒙层就近确认/更多气泡、`ManualCopyModal.vue` 手动复制兜底弹窗；重构 `BrandLogo.vue`（稳定无悬停位移）、`Masthead.vue`（主导航实底色块、220px 非模态外观菜单、全局图标篮入口）、`AppLayout.vue`；新增按账号隔离去重的 `stores/basket.ts` 与 `IconBasketDrawer.vue`。
   - 首页与消费态使用页：新增 `HomeBrandStage.vue`（《聚焦成形》第二版 12.4s 四幕动效、减少动态静帧 7.35s、离页/切页停表）；重构 `HomeGalleryView.vue`（跨库搜项目与图标、7 枚缩略图直达检视、独立 ZIP 下载）；新增双入口共用组件 `IconSpecimenGrid.vue`、`IconInspectorPanel.vue`（无蒙层右栏连续检视 + 草稿四态保存守卫与三分支离页守卫）、`InstallGuideDrawer.vue`、`InlineBatchCopyBar.vue`；重构 `ProjectUsageView.vue`。
   - 项目管理、统一工作台与内嵌双栏创作台：重构 `ProjectsView.vue`（去装饰大标题、5 列整行直达工作台、5 枚缩略图直达草稿检视、就近更多菜单）；重构 `ProjectWorkbenchView.vue`；新增 `InlineCreatorView.vue`（`✦ AI 创作` 优先，含 24×24 交互画板整体拖动/方向键微调/局部框选 AI 修改/前后对比/撤回、导入 SVG、外部图标库、从其他项目导入与共用核对清单，已有图标支持 AI 调整与手动微调）；重构 `WorkbenchVersionsPanel.vue` 与 `WorkbenchSettingsPanel.vue`。
   - 平台管理与个人资料：重构 `AdminView.vue`（去重复大标题、四页签、`+ 添加成员` 仅在成员页右侧、5 列成员表防自停用、整站与单项目备份分区、离线同步精简单开关与失败重试）；新增紫韵 `AdminAiConfigPanel.vue`；在 `ProfileView.vue` 新增 MCP 只读访问令牌创建与撤销管理区。

4. **单元测试编写、契约同步与开发检查（T3-09）**：
   - 新增 7 份与源码同目录的单元测试文件（涵盖首页跨库检索与草稿隔离、跨项目复用冲突与部分成功、AI 加解密/配置重置/SVG 安全与越界拦截、PAT 令牌实时撤销与只读边界、MCP 六工具只读与版本锁定、前端图标篮账号隔离去重与指针入点波纹计算）。
   - 同步更新 `docs/接口契约.md`、`docs/milestones/03-workspace-usability/开发任务.md`、`docs/milestones/03-workspace-usability/README.md` 与 `docs/milestones/README.md`。
   - 执行开发检查：`pnpm typecheck` 与 `pnpm build` 全部通过（退出码 0）。严格遵守开发角色硬约束，未执行任何单元测试或 E2E 测试命令，留交测试角色执行。

### 改动文件

- `packages/shared/src/error-codes.ts`
- `packages/shared/src/icons.ts`
- `packages/shared/src/index.ts`
- `packages/shared/src/home.ts`
- `packages/shared/src/copy.ts`
- `packages/shared/src/ai.ts`
- `packages/shared/src/mcp.ts`
- `packages/font-compiler/src/artifacts.ts`
- `apps/server/drizzle/0007_api_tokens.sql`
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/src/app.ts`
- `apps/server/src/db/schema.ts`
- `apps/server/src/plugins/auth-guard.ts`
- `apps/server/src/modules/backups/format.ts`
- `apps/server/src/modules/projects/routes.ts`
- `apps/server/src/modules/projects/home-gallery.ts`
- `apps/server/src/modules/projects/home-gallery.test.ts`
- `apps/server/src/modules/icons/routes.ts`
- `apps/server/src/modules/icons/copy-service.ts`
- `apps/server/src/modules/icons/copy-service.test.ts`
- `apps/server/src/modules/ai/crypto.ts`
- `apps/server/src/modules/ai/validator.ts`
- `apps/server/src/modules/ai/provider.ts`
- `apps/server/src/modules/ai/service.ts`
- `apps/server/src/modules/ai/routes.ts`
- `apps/server/src/modules/ai/ai.test.ts`
- `apps/server/src/modules/tokens/service.ts`
- `apps/server/src/modules/tokens/routes.ts`
- `apps/server/src/modules/tokens/tokens.test.ts`
- `apps/server/src/modules/mcp/service.ts`
- `apps/server/src/modules/mcp/routes.ts`
- `apps/server/src/modules/mcp/mcp.test.ts`
- `apps/web/src/main.ts`
- `apps/web/src/api/projects.ts`
- `apps/web/src/api/ai.ts`
- `apps/web/src/api/tokens.ts`
- `apps/web/src/assets/tokens.css`
- `apps/web/src/assets/base.css`
- `apps/web/src/utils/error-messages.ts`
- `apps/web/src/utils/clipboard.ts`
- `apps/web/src/utils/pointer-wave.ts`
- `apps/web/src/utils/pointer-wave.test.ts`
- `apps/web/src/stores/basket.ts`
- `apps/web/src/stores/basket.test.ts`
- `apps/web/src/components/SvgGlyph.vue`
- `apps/web/src/components/base/AppIcon.vue`
- `apps/web/src/components/base/BrandLogo.vue`
- `apps/web/src/components/base/ManualCopyModal.vue`
- `apps/web/src/components/base/NearPopover.vue`
- `apps/web/src/components/layout/AppLayout.vue`
- `apps/web/src/components/layout/Masthead.vue`
- `apps/web/src/components/home/HomeBrandStage.vue`
- `apps/web/src/components/workbench/IconBasketDrawer.vue`
- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `apps/web/src/components/workbench/IconSpecimenGrid.vue`
- `apps/web/src/components/workbench/InlineBatchCopyBar.vue`
- `apps/web/src/components/workbench/InlineCreatorView.vue`
- `apps/web/src/components/workbench/InstallGuideDrawer.vue`
- `apps/web/src/components/workbench/WorkbenchSettingsPanel.vue`
- `apps/web/src/components/workbench/WorkbenchVersionsPanel.vue`
- `apps/web/src/components/admin/AdminAiConfigPanel.vue`
- `apps/web/src/views/HomeGalleryView.vue`
- `apps/web/src/views/ProjectUsageView.vue`
- `apps/web/src/views/ProjectsView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `apps/web/src/views/AdminView.vue`
- `apps/web/src/views/ProfileView.vue`
- `docs/接口契约.md`
- `docs/milestones/README.md`
- `docs/milestones/03-workspace-usability/README.md`
- `docs/milestones/03-workspace-usability/开发任务.md`
- `docs/milestones/03-workspace-usability/logs/develop/2026-12-20-jiuzhang-song-rina-workspace-usability.md`

## 2026-12-20 06:08 修复第 1 轮测试缺陷（DEF-M3-01～DEF-M3-06）与版本明细分页上限对齐

- 分支：master
- 状态：待验证｜已修复 DEF-M3-01（阻塞）、DEF-M3-02（重要）、DEF-M3-03（重要）、DEF-M3-04（重要）、DEF-M3-05（建议）、DEF-M3-06（建议），并顺带修复版本详情 `pageSize` 契约不一致（`WorkbenchVersionsPanel.vue` 传 `500` 而 `release-api.ts` 原限 `100`）；`pnpm typecheck`（6/6 workspace）、`pnpm build`（6/6 workspace）全部通过，静态扫描 `apps/web/src/` 原生表单控件 0 匹配｜未执行 `pnpm test` 与 `pnpm test:e2e`（按协作规范交测试角色执行）；`DEF-M3-07`（既有 V1.0/V1.1 E2E 选择器适配）属于测试角色写入范围，本步未改动｜下一负责人：测试（第 2 轮复验 DEF-M3-01～DEF-M3-06、重跑 `pnpm test` 并适配 `DEF-M3-07` 后执行全量 `pnpm test:e2e`）

### 过程

1. **DEF-M3-01（阻塞 · `copy/commit` 字体图标外键约束失败）**：
   - `apps/server/src/modules/icons/copy-service.ts`：调整事务内写入顺序——先插入 `projectIcons`（`unicode: null`），再调用 `allocateUnicodes` 写入 `project_unicodes` 并回填 `projectIcons.unicode`，消除外键 `project_unicodes.icon_id REFERENCES project_icons(id)` 违反，并保持 `UnicodeExhaustedError` 事务原子回滚。
2. **DEF-M3-02（重要 · 8 个文件 19 处原生表单控件回潮）**：
   - 将 `ProjectUsageView.vue`、`AdminAiConfigPanel.vue`、`WorkbenchSettingsPanel.vue`、`IconSpecimenGrid.vue`、`IconInspectorPanel.vue`、`IconBasketDrawer.vue`、`InlineBatchCopyBar.vue`、`InlineCreatorView.vue` 中全部 `<select>`、`input[type="checkbox"]`、`input[type="range"]` 替换为 `RSelect`、`RCheckbox`（支持 `indeterminate` 三态）、`RSlider`；静态扫描 `apps/web/src/` 归零。
   - 顺带将 `InlineCreatorView.vue` 的 `已发布 v{{ rel.version }}` 改为 `formatVersionLabel(rel.version)` 避免双 `v` 前缀。
3. **DEF-M3-03（重要 · 5 份单测 7 处失败） & `release-api.ts` 分页上限**：
   - `copy-service.test.ts`、`home-gallery.test.ts`、`mcp.test.ts`：将误写的 `/api/projects/:id/icons/import/commit` 修正为真实路由 `/api/projects/:id/imports/commit`。
   - `tokens.test.ts`：按契约 `auth-guard.ts` 白名单断言只读 PAT 调用 `POST /api/mcp`（`tools/list`）返回 200（撤销后 401）、调用 `GET /api/home/gallery` 返回 403。
   - `icons.test.ts`：将 `pageSize=101` 边界断言同步为 `pageSize=501`；同步更新 `packages/shared/src/release-api.ts`（`max(100)` → `max(500)` 以匹配 `WorkbenchVersionsPanel.vue`）及 `docs/接口契约.md` 两处 `pageSize` 上限（`1–100` → `1–500`）。
4. **DEF-M3-04（重要 · 新抽屉不支持 `Esc` 关闭）**：
   - `InstallGuideDrawer.vue`、`IconBasketDrawer.vue`：引入 `shouldCloseOverlayOnEscape` 并注册 `window` 捕获阶段 `keydown` 监听（`onBeforeUnmount` 成对清理），支持嵌套 `RSelect` / `NearPopover` 时逐层关闭。
5. **DEF-M3-05（建议 · MCP 令牌有效天数前后端上限不一致）**：
   - `ProfileView.vue`：将 `max="3650"` 对齐后端 `max="365"`，占位与悬浮提示同步注明最长 365 天。
6. **DEF-M3-06（建议 · 内嵌创作台页签缺少无障碍语义）**：
   - `InlineCreatorView.vue`：为添加与编辑两套 `.creator-tabs` 补齐 `role="tablist"`、`role="tab"` 与 `:aria-selected`。
7. 开发检查：`pnpm typecheck` 与 `pnpm build` 均退出码 0 通过。

### 改动文件

- `apps/server/src/modules/icons/copy-service.ts`
- `apps/server/src/modules/icons/copy-service.test.ts`
- `apps/server/src/modules/projects/home-gallery.test.ts`
- `apps/server/src/modules/mcp/mcp.test.ts`
- `apps/server/src/modules/tokens/tokens.test.ts`
- `apps/server/src/modules/icons/icons.test.ts`
- `packages/shared/src/release-api.ts`
- `docs/接口契约.md`
- `apps/web/src/views/ProjectUsageView.vue`
- `apps/web/src/views/ProfileView.vue`
- `apps/web/src/components/admin/AdminAiConfigPanel.vue`
- `apps/web/src/components/workbench/WorkbenchSettingsPanel.vue`
- `apps/web/src/components/workbench/IconSpecimenGrid.vue`
- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `apps/web/src/components/workbench/IconBasketDrawer.vue`
- `apps/web/src/components/workbench/InlineBatchCopyBar.vue`
- `apps/web/src/components/workbench/InlineCreatorView.vue`
- `apps/web/src/components/workbench/InstallGuideDrawer.vue`
- `docs/milestones/03-workspace-usability/logs/develop/2026-12-20-jiuzhang-song-rina-workspace-usability.md`

## 2026-12-20 06:51 修复第 3 轮残余项（DEF-M3-03、DEF-M3-08）

- 分支：master
- 状态：待验证｜已修复 DEF-M3-03（重要：`tokens.test.ts:113` 撤销令牌状态码断言由 `200` 修正为契约 `204`，并同步补充 `docs/接口契约.md`）与 DEF-M3-08（建议：`ProjectWorkbenchView.vue` 工作台草稿分组筛选按钮补齐 `role="tablist"` / `role="tab"` / `:aria-selected`）；`pnpm typecheck`（6/6 workspace）与 `pnpm build`（6/6 workspace）全部通过｜未执行 `pnpm test` 与 `pnpm test:e2e`（按协作规范交测试角色执行）｜**交接提醒**：`ProjectWorkbenchView.vue` 恢复 `role="tab"` 后，`tests/e2e/m1-acceptance.spec.ts:166` 中的 `page.getByRole('button', { name: /导航/ })` 需由测试角色同步改回 `page.getByRole('tab', { name: /导航/ })`｜下一负责人：测试（第 4 轮复验 `pnpm test` 629/629 与适配 `m1-acceptance.spec.ts:166` 后复跑 `pnpm test:e2e` 签收）

### 过程

1. **DEF-M3-03（重要 · `tokens.test.ts:113` 状态码断言）**：核对 `apps/server/src/modules/tokens/routes.ts:32` 确实返回 `reply.code(204).send()`，将 `tokens.test.ts:113` 期望值由 `200` 修正为 `204`，并在 `docs/接口契约.md` 补充 `DELETE /api/profile/tokens/:id` 成功响应 `204（无响应体）`。
2. **DEF-M3-08（建议 · 工作台分组筛选 Tab 无障碍语义）**：为 `ProjectWorkbenchView.vue` 的 `.wb-group-tabs` 补齐 `role="tablist" aria-label="分组筛选"`，为「全部」、自定义分组与「未分组」按钮补齐 `role="tab"` 与 `:aria-selected`。
3. 开发检查：`pnpm typecheck` 与 `pnpm build` 均退出码 0 通过。

### 改动文件

- `apps/server/src/modules/tokens/tokens.test.ts`
- `docs/接口契约.md`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `docs/milestones/03-workspace-usability/logs/develop/2026-12-20-jiuzhang-song-rina-workspace-usability.md`

## 2026-12-20 07:28 里程碑 03 开发侧收尾归档与根层基线合入

- 分支：master
- 状态：已完成（归档）｜依据 `测试报告.md` 第 4 轮「通过（最终签收）」（`pnpm build`、`pnpm typecheck`、单元测试 79/79 文件 629/629 用例、Playwright E2E 14/14 全部通过，DEF-M3-01–DEF-M3-08 全部闭环），已完成开发侧根层基线文档合入、`docs/接口契约.md` 重复 `204` 行清理与里程碑 03 归档｜本步仅文档变更，未改动代码、未执行测试

### 改动文件

- `docs/接口契约.md`（清理 `DELETE /api/profile/tokens/:id` 重复的一行 `204` 成功响应说明）
- `docs/milestones/03-workspace-usability/开发任务.md`（T3-01–T3-09 全部标记为 `已完成（已验收）`）
- `docs/milestones/03-workspace-usability/README.md`（状态置为 `已完成`、完成日期 `2026-12-20`、填入第 4 轮结论摘要与文档索引）
- `docs/milestones/README.md`（当前里程碑置为 `无`，标记 03 已完成）
- `docs/README.md`（合入最终稳定形态，无里程碑回链）
- `docs/架构设计.md`（同步后端 `ai`/`tokens`/`mcp`/`home-gallery`/`copy-service` 模块、Bearer PAT 白名单与前端新组件/Store）
- `docs/milestones/03-workspace-usability/logs/develop/2026-12-20-jiuzhang-song-rina-workspace-usability.md`

## 2026-12-22 06:49 · 开发 · Rina · master · 03 第 7 轮复核

跳过 产品 / 设计：Jove 要求直接核对 Selina 的最新报告，按已定契约修复真实缺陷。只读核对未提交的[测试报告](../../测试报告.md)、[测试用例](../../测试用例.md)、E2E 和已有测试日志，未找到另列的第 7 轮测试日志。

- DEF-M3-01 至 08 在第 6 轮已闭环，第 7 轮没有新增已确认的产品缺陷。原有选择器与现有「加入核对清单」「确认加入草稿」、ai-admin 和「添加服务商」不符，测试侧已有适配，未改测试侧文件。TC-M3-28、29 为报告当时的通过记录，当前版本仍需回归。
- 中途 TS2322 的原因是 UUID 模板类型推断过窄。当前 `apps/web/src/api/diagnostics.ts` 已显式定义 Trace.requestId 为 string，最新两项开发检查均通过。
- TC-M3-30 首稿遗漏 samples 模式必填数组，返回 400 符合契约。当前页面传入数组，测试侧已换成不需要该字段的 browse 模式。保持生产校验，更新 `apps/server/src/modules/sources/admin-routes.test.ts`，用模拟上游覆盖成员鉴权、错误输入、空样例数组、浏览、对比成功及来源不变。
- 已有图标局部调整在 AiWorkspace 内区分接受与保存，提交携带版本，服务端冲突返回 409。现有 ai-canvas.test.ts 和 icons.test.ts 有撤销、版本冲突用例。框选、接受、撤销和冲突的页面联动仍待 QA 验证。
- 同步本期 `开发任务.md` 及本日志。无对外契约变更。

待验证｜pnpm typecheck 和 pnpm build 通过，Vite 有分块体积提示｜开发未执行单测、E2E、真实模型或外网预览。报告中的最终复跑与签收仍未完成｜Selina 复测 TC-M3-30、已有图标交互及本轮增量，依授权范围完成剩余验证。

## 2026-12-22 13:07 · 开发 · Rina · master · 03 验收后增补收尾与正式版 1.0.0

跳过 产品 / 设计：Jove 确认 03 原范围及验收后增补开发完成，指定在原项目发布 1.0.0，授权提交、推送 master 及 v1.0.0 标签。仅同步开发基线，不新建里程碑，不改既有签收记录。

- 只读复核原四轮及 Selina 本地追加的第五至八轮报告、用例与 E2E。第八轮覆盖对话改版前的局部调整、五档选项、重连、请求标识与图库。未提交的两份测试文档、六份已修改和四份新增 E2E 由测试角色单独整理，保留原状，不纳入本次开发提交。本地 .claude 目录排除。
- 七份包清单和共享 APP_VERSION 均为 1.0.0。apps/server/src/modules/mcp/routes.ts 统一使用共享常量，mcp.test.ts 补充元信息与初始化版本一致性断言。docker/Dockerfile 标记运行镜像版本。未更改协议、数据库或项目版本。
- 更新 docs/README.md、接口契约.md、架构设计.md、develop/数据模型与存储.md、develop/核心引擎设计.md 与部署与离线运行.md，覆盖工作台与草稿边界、配置、身份恢复、诊断、图库、版本和部署。更新 docs/milestones/README.md、本期 README.md、开发任务.md 和本日志。
- 以原项目提交的源码、配置及本次版本改动在临时目录检查。首次 pnpm 在副本中因依赖目录自动重装要求交互而停止。沿用原依赖副本并关闭该次运行前的自动依赖检查后，pnpm typecheck、pnpm build 均通过。Vite 主包 714.62 kB，有体积提示。两份脚本 bash -n、文档链接、版本与变更范围静态核对通过。推送前核对原仓库、标签冲突及新增历史中的敏感路径和疑似凭据，命中项为单测模拟值。
- 待验证｜开发未运行测试、真实模型、制包或部署。请 Selina 适配对话界面后复核两类续改、分支、滚动与窄屏、取消与重连、接受与保存、MCP 版本及 Docker 双架构首装、升级、备份与恢复。第八轮结果不能代替正式版回归。
