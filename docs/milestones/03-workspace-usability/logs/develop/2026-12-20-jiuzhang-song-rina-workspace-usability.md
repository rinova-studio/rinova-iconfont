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
