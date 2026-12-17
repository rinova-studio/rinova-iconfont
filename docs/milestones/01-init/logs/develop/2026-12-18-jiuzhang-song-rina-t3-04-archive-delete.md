# T3-04 项目归档、解除归档与永久删除后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T3-04
- 跳过环节：产品、设计（后端项目管理接口实现，无需求与界面变化）

## 2026-12-18 01:26 实现归档/解除归档权限与互斥校验及管理员永久删除

- 分支：master
- 状态：已完成｜新增 `POST /api/projects/:id/archive`、`POST /api/projects/:id/unarchive`（创建者或管理员、与发布中互斥、幂等、刷新 `updatedAt` 不改草稿修订号）、`DELETE /api/projects/:id`（仅管理员、仅已归档、精确项目名确认、事务级联删除、提交后清理发布目录）；补充 `deleteProjectSchema` 与错误码与单测，更新接口契约｜待办：测试执行 T3-04 单测；T3-06/T3-07 前端接入归档/删除入口与只读横幅｜下一负责人：测试或 T3-03 后续任务

### 过程

- 共享包：新增 `deleteProjectSchema`（`confirmName` trim 1–60 字符）与 `DeleteProjectInput` 类型；错误码新增 `PROJECT_PUBLISHING`（409）、`PROJECT_NOT_ARCHIVED`（409）、`PROJECT_NAME_MISMATCH`（400）。
- 服务端（`modules/projects/service.ts` / `routes.ts` / `app.ts`）：
  - `archiveProject` / `unarchiveProject`：`BEGIN IMMEDIATE` 事务内校验项目存在、当前用户为管理员或项目创建者（否则 `403 FORBIDDEN`）、`isPublishing` 为真返回 `409 PROJECT_PUBLISHING`；目标状态已达成时幂等返回且不刷新 `updatedAt`；状态切换仅更新 `status` 与 `updatedAt`，不改变 `draftRevision`；归档后复用现有 `assertProjectActive` 统一拦截草稿写操作，只读接口不受影响。
  - `deleteProject`：先校验管理员权限（`403 FORBIDDEN`）；事务内校验项目存在、`status = "archived"`（否则 `409 PROJECT_NOT_ARCHIVED`）、`confirmName.trim() === project.name`（否则 `400 PROJECT_NAME_MISMATCH`）后删除 `projects` 行；外键级联清理分组、图标、Unicode 占用、历史标识与草稿待发删除记录；事务提交后移除 `DATA_DIR/storage/releases/<projectId>/` 目录，其他项目资源不变。
  - `app.ts` 通过 `getDataPaths(config.dataDir).releasesDir` 注入发布目录。
- 测试（仅编写，未执行）：新增 `apps/server/src/modules/projects/archive.test.ts`，覆盖创建者/管理员/其他成员权限、归档后只读拦截、发布中归档/解除归档互斥、幂等、归档与解除归档、永久删除前置条件（非管理员/未归档/名称缺失/不一致）、级联清理、发布目录清理与其他项目目录保留、未登录访问。
- 接口契约：新增三个项目归档/删除端点文档、错误码与共享 `deleteProjectSchema` 导出说明，变更记录追加 T3-04。

### 开发检查

- 并行 T3-02 任务收口时 `pnpm typecheck`、`pnpm build` 通过（包含本步服务端/shared 改动）；开发未执行测试（`pnpm test` 由测试角色执行）；正式合并检查将在并行任务收口后再次运行。

### 改动文件

- `packages/shared/src/error-codes.ts`
- `packages/shared/src/projects.ts`
- `apps/server/src/modules/projects/service.ts`
- `apps/server/src/modules/projects/routes.ts`
- `apps/server/src/modules/projects/archive.test.ts`
- `apps/server/src/app.ts`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t3-04-archive-delete.md`
