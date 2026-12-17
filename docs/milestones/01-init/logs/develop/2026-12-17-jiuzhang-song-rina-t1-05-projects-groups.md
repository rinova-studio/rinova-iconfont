# T1-05 共享项目与分组管理后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T1-05
- 跳过环节：设计（本任务为项目与分组后端接口，不涉及界面变化）

## 2026-12-17 20:27 实现共享项目与分组管理接口及数据表

- 分支：master
- 状态：已完成｜`pnpm typecheck`、`pnpm build` 通过；冒烟验证创建项目、按名称搜索、创建/重命名/删除分组、重名冲突 409、改名项目与表结构生成均符合契约；已编写共享包与项目/分组单元测试（开发未执行，待测试角色执行）｜待办：测试执行 T1-05 单测；`draftStatus` 的 `changed/synced` 精细判定待 T3 版本差异引擎补充｜下一负责人：开发，建议进入 T1-06（基础 SVG 安全净化与单枚导入/浏览后端）

### 过程

- 数据模型：`db/schema.ts` 新增 `projects`、`project_groups`（`UNIQUE(project_id, name)`、级联删除）、`project_icons`（含 `group_id` 可选外键 `ON DELETE SET NULL`、`UNIQUE(project_id, slug)` 及分组/图形指纹/Unicode 索引）；为支撑分组统计与删除归组，`project_icons` 基础表在 T1-05 提前完整建立，T1-06 直接在其上实现导入逻辑；使用 `drizzle-kit generate` 生成 `drizzle/0001_projects_groups.sql` 与快照。
- 共享包：新增 `projects.ts`，包含项目/分组名称与项目标识校验、`createProjectSchema`、`updateProjectSchema`、`listProjectsQuerySchema`、`createGroupSchema`、`updateGroupSchema`、`ProjectSummary`、`ProjectDetail`、`GroupItem`、`GroupsResponse`、`FontConfig` 与 `DEFAULT_FONT_CONFIG`；错误码新增 `PROJECT_NOT_FOUND`、`PROJECT_ARCHIVED`、`GROUP_NOT_FOUND`、`GROUP_NAME_TAKEN`。
- 项目模块（`modules/projects`）：
  - `GET /api/projects`：按 `q` 对名称/标识不区分大小写子串搜索（转义 `%`/`_`/`\`）、按 `status` 过滤，返回带实时图标数的 `ProjectSummary[]`，按更新时间/创建时间/ID 倒序；
  - `POST /api/projects`：全体成员可创建，记录创建者 ID 与显示名称快照，写入默认字体配置；未提供 `slug` 时由项目名推导（中文等无法推导时生成 `project-<6位随机>`）；
  - `GET /api/projects/:id`：详情含实时 `iconCount` 与 `draftStatus`（未发布无图标 `empty`、未发布有图标 `unreleased`）；
  - `PATCH /api/projects/:id`：仅未归档项目可改名，归档返回 `403 PROJECT_ARCHIVED`，不改 `slug` 与 `draftRevision`。
- 分组模块（`modules/groups`）：
  - `GET /api/projects/:id/groups`：按 `sortOrder` 返回分组及各自 `iconCount`，并返回 `ungroupedCount`；
  - `POST /api/projects/:id/groups`：名称项目内唯一（重名 `409 GROUP_NAME_TAKEN`），`sortOrder` 追加到末尾；
  - `PATCH /api/projects/:id/groups/:groupId`：重命名并校验组名唯一；
  - `DELETE /api/projects/:id/groups/:groupId`：在 `BEGIN IMMEDIATE` 事务内先将组内图标 `group_id` 置空（归入未分组）再删除分组，项目图标总数不变；
  - 全部写操作校验未归档并在同一事务中使项目 `draftRevision + 1`、刷新 `updatedAt`。
- 公共整理：`plugins/auth-guard.ts` 导出 `requireAuthUser` 供路由复用，用户路由改用它；`app.ts` 注册项目与分组服务及路由。
- 文档同步：`接口契约.md` 补充项目与分组全部接口、对象结构、草稿状态说明与错误码。

### 开发检查

- `pnpm typecheck`：通过（shared、server、web、tests/e2e）。
- `pnpm build`：通过。
- 冒烟运行服务：创建项目返回 `201` 与默认字体配置；按中文关键词搜索命中；创建分组返回 `201`，重命名返回 `200`，重名返回 `409 GROUP_NAME_TAKEN`，删除返回 `204`；项目改名返回 `200`；数据库生成 `projects`、`project_groups`、`project_icons` 表。
- 未执行任何单元测试（测试角色负责）。

### 改动文件

- `packages/shared/src/projects.ts`
- `packages/shared/src/projects.test.ts`
- `packages/shared/src/error-codes.ts`
- `packages/shared/src/index.ts`
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/drizzle/meta/0001_snapshot.json`
- `apps/server/drizzle/0001_projects_groups.sql`
- `apps/server/src/db/schema.ts`
- `apps/server/src/app.ts`
- `apps/server/src/plugins/auth-guard.ts`
- `apps/server/src/modules/users/routes.ts`
- `apps/server/src/modules/projects/service.ts`
- `apps/server/src/modules/projects/routes.ts`
- `apps/server/src/modules/projects/projects.test.ts`
- `apps/server/src/modules/groups/service.ts`
- `apps/server/src/modules/groups/routes.ts`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-05-projects-groups.md`
