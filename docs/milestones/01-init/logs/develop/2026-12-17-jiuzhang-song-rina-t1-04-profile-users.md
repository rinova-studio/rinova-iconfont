# T1-04 个人资料与管理员成员管理后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T1-04
- 跳过环节：设计（本任务为后端接口与存储，不涉及界面变化）

## 2026-12-17 20:25 实现个人资料、头像上传、改密与管理员成员管理接口

- 分支：master
- 状态：已完成｜`pnpm typecheck`、`pnpm build` 通过；冒烟验证创建成员、非管理员访问 `/api/admin/*` 返回 403、成员列表、昵称修改、头像上传与读取、改密轮换旧会话失效、停用账号会话删除与重置密码均符合契约；已编写共享包与 users 模块单元测试（开发未执行，待测试角色执行）｜待办：测试执行 T1-04 单测｜下一负责人：开发，建议进入 T1-05（共享项目与分组管理后端）

### 过程

- 共享包：`auth.ts` 新增 `roleSchema`、`updateProfileSchema`、`changePasswordSchema`、`adminCreateUserSchema`、`setUserStatusSchema`、`AdminUser` 类型；`error-codes.ts` 新增 `INVALID_CURRENT_PASSWORD`、`USER_NOT_FOUND`、`USERNAME_TAKEN`、`CANNOT_DISABLE_SELF`、`INVALID_AVATAR`、`AVATAR_TOO_LARGE`。
- 服务端公共：抽取 `validation.ts`（`parseInput` 统一 Zod 校验与 `VALIDATION_ERROR` details）；抽取 `modules/auth/cookies.ts` 共用会话 Cookie 写入/清除；`modules/auth/service.ts` 导出 `insertSession` 供改密复用；`plugins/auth-guard.ts` 增加 `/api/admin/*` 管理员角色校验，非管理员返回 `403 FORBIDDEN`。
- 个人资料（`modules/users`）：
  - `PATCH /api/profile` 修改显示昵称并返回最新 `AuthUser`；
  - `POST /api/profile/avatar` 接入 `@fastify/multipart@10.1.10`（字段 `avatar`，上限 2 MB），`avatar.ts` 按文件魔数识别 PNG/JPEG/WebP，写入 `storage/avatars/<userId>-<sha256 前 16 位>.<ext>`，更新 `avatar_path` 并删除旧头像；`GET /api/avatars/:filename` 校验安全文件名后读取并返回对应图片类型；
  - `POST /api/profile/password` 校验当前密码（`400 INVALID_CURRENT_PASSWORD`），在 `BEGIN IMMEDIATE` 事务内更新哈希、删除该用户全部旧会话并签发新会话，响应写入新 Cookie；
  - 管理员创建或重置密码时生成 12 位随机临时密码（排除易混淆字符），仅响应返回一次。
- 管理员成员管理：
  - `GET /api/admin/users` 按创建时间升序返回 `AdminUser[]`（不含密码哈希）；
  - `POST /api/admin/users` 校验登录名/昵称/角色，登录名重复返回 `409 USERNAME_TAKEN`；
  - `PATCH /api/admin/users/:id/status` 在 `BEGIN IMMEDIATE` 事务内启停账号，停用时即时删除目标全部会话；禁止停用当前登录账号（`400 CANNOT_DISABLE_SELF`）；
  - `POST /api/admin/users/:id/reset-password` 在同一事务内重置密码并删除目标全部会话。
- 文档同步：`接口契约.md` 补充个人资料与管理端全部接口、`AdminUser`、头像规则与错误码。

### 开发检查

- `pnpm typecheck`：通过（shared、server、web、tests/e2e）。
- `pnpm build`：通过。
- 冒烟运行服务：初始化管理员后创建成员返回 201 与 12 位临时密码；成员访问 `/api/admin/users` 返回 `403`；管理员列表返回 2 个账号；成员改昵称生效；上传 PNG 头像返回 `avatars/<id>-<hash>.png` 且 `GET /api/avatars/...` 返回 `200 image/png` 且字节一致；改密返回 `200` 与新 Cookie，旧会话 `401`、新会话 `200`；停用成员后其会话返回 `401`；重置密码返回新临时密码。
- 未执行任何单元测试（测试角色负责）。

### 改动文件

- `packages/shared/src/auth.ts`
- `packages/shared/src/error-codes.ts`
- `packages/shared/src/auth-admin.test.ts`
- `apps/server/package.json`
- `pnpm-lock.yaml`
- `apps/server/src/app.ts`
- `apps/server/src/validation.ts`
- `apps/server/src/plugins/auth-guard.ts`
- `apps/server/src/modules/auth/cookies.ts`
- `apps/server/src/modules/auth/routes.ts`
- `apps/server/src/modules/auth/service.ts`
- `apps/server/src/modules/users/avatar.ts`
- `apps/server/src/modules/users/avatar.test.ts`
- `apps/server/src/modules/users/service.ts`
- `apps/server/src/modules/users/routes.ts`
- `apps/server/src/modules/users/users.test.ts`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-04-profile-users.md`
