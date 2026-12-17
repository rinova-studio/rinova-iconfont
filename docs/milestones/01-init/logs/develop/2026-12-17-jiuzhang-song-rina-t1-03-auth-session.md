# T1-03 认证、会话与首次初始化后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T1-03
- 跳过环节：设计（本任务为认证与会话后端接口，不涉及界面变化）

## 2026-12-17 20:22 实现首次管理员初始化、登录登出、会话 Cookie 与全局鉴权守卫

- 分支：master
- 状态：已完成｜`pnpm typecheck`、`pnpm build` 通过；冒烟验证初始化、重复初始化 409、`/api/auth/me` 鉴权、登出失效、重新登录均符合契约；Drizzle 迁移已生成 `users`/`sessions`/`system_settings` 表；已编写共享包与认证模块单元测试（开发未执行，待测试角色执行）｜待办：测试执行 T1-03 单测；RBAC 管理员守卫与成员管理接口待 T1-04｜下一负责人：开发，建议进入 T1-04（个人资料与管理员成员管理后端）或并行 T1-05（共享项目与分组管理后端）

### 过程

- 共享包 `packages/shared`：新增 `createUlid`（26 位 Crockford Base32、按时间有序）、认证 Zod Schema（`usernameSchema`、`displayNameSchema`、`passwordSchema`、`setupSchema`、`loginSchema`）与 `AuthUser`/`UserRole` 类型、通用错误码常量；引入 `zod@4.6.7` 与 `vitest@5.1.2`，编译库加入 DOM 以支持浏览器/Node 同构随机数。
- 数据模型与迁移：在 `db/schema.ts` 定义 `users`、`sessions`（`token_hash` 唯一、`user_id` 外键级联、用户索引）、`system_settings`；使用 `drizzle-kit generate` 生成 `drizzle/0000_init_auth.sql` 与快照，服务端启动自动迁移建表；`db/client.ts` 改为命名空间导入 schema。
- 密码与会话：`modules/auth/password.ts` 实现 `crypto.scrypt`（N=16384, r=8, p=1，16 字节随机盐，64 字节派生密钥）哈希与 `timingSafeEqual` 校验，存储格式 `scrypt$N$r$p$salt$hash`；`modules/auth/session.ts` 生成 32 字节随机 Token 并仅存 SHA-256。
- 认证服务与路由：`modules/auth/service.ts` 与 `routes.ts` 实现：
  - `GET /api/auth/status` 返回 `{ initialized }`；
  - `POST /api/auth/setup` 在 `BEGIN IMMEDIATE` 事务内校验初始化标记，原子创建首个管理员并写入初始化标记与会话，返回 `201` 及 `Set-Cookie`，重复/并发仅一个成功，其余 `409 ALREADY_INITIALIZED`；
  - `POST /api/auth/login` 校验账号密码（`401 INVALID_CREDENTIALS`）与停用态（`403 ACCOUNT_DISABLED`），成功后清理过期会话并新建会话；
  - `POST /api/auth/logout` 删除当前会话并清除 Cookie（`204`）；
  - `GET /api/auth/me` 返回当前登录用户。
- Cookie：接入 `@fastify/cookie@11.1.6`，Cookie 名 `rinova_session`，`HttpOnly`、`SameSite=Lax`、`Path=/`，`Max-Age` 等于 `SESSION_TTL_HOURS * 3600`，`PUBLIC_ORIGIN` 为 HTTPS 或请求为 HTTPS 时附加 `Secure`。
- 全局鉴权守卫：`plugins/auth-guard.ts` 通过 `onRequest` 钩子默认保护全部 `/api/*` 路由，白名单路由以路由配置 `public: true` 标记（健康检查、认证状态、初始化、登录）；每次请求解析 Cookie 并实时校验会话未过期与 `users.is_active = 1`，失效返回 `401 UNAUTHENTICATED`，停用返回 `401 ACCOUNT_DISABLED`；未匹配路由保持 `404 NOT_FOUND`。
- 文档同步：`接口契约.md` 补充会话 Cookie、`AuthUser`、五个认证端点及鉴权错误码；更新现有 `app.test.ts` 中测试路由为 `public` 以适配全局守卫。

### 开发检查

- `pnpm typecheck`：通过（shared、server、web、tests/e2e）。
- `pnpm build`：通过。
- 冒烟运行服务：`/api/auth/status` 初始 `initialized: false`；`POST /api/auth/setup` 返回 `201` 与 `rinova_session` Cookie（`Max-Age=604800; Path=/; HttpOnly; SameSite=Lax`）；`/api/auth/me` 带 Cookie 返回用户、无 Cookie 返回 `401 UNAUTHENTICATED`；再次 setup 返回 `409 ALREADY_INITIALIZED`；logout 返回 `204` 后旧会话 `401`；登录成功返回 `200`；未知路由未登录仍返回 `404 NOT_FOUND`；数据库生成 `users`、`sessions`、`system_settings` 表。
- 未执行任何单元测试（测试角色负责）。

### 改动文件

- `packages/shared/package.json`
- `packages/shared/tsconfig.json`
- `packages/shared/src/index.ts`
- `packages/shared/src/auth.ts`
- `packages/shared/src/auth.test.ts`
- `packages/shared/src/error-codes.ts`
- `packages/shared/src/id.ts`
- `packages/shared/src/id.test.ts`
- `apps/server/package.json`
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/drizzle/meta/0000_snapshot.json`
- `apps/server/drizzle/0000_init_auth.sql`
- `apps/server/src/app.ts`
- `apps/server/src/app.test.ts`
- `apps/server/src/db/client.ts`
- `apps/server/src/db/schema.ts`
- `apps/server/src/routes/health.ts`
- `apps/server/src/modules/auth/password.ts`
- `apps/server/src/modules/auth/password.test.ts`
- `apps/server/src/modules/auth/session.ts`
- `apps/server/src/modules/auth/service.ts`
- `apps/server/src/modules/auth/routes.ts`
- `apps/server/src/modules/auth/auth.test.ts`
- `apps/server/src/plugins/auth-guard.ts`
- `pnpm-workspace.yaml`
- `pnpm-lock.yaml`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-03-auth-session.md`
