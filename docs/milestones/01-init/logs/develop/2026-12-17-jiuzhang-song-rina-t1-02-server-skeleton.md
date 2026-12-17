# T1-02 服务端骨架与 SQLite 持久化层

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T1-02
- 跳过环节：设计（本任务为服务端基础设施与健康检查接口，不涉及界面变化）

## 2026-12-17 20:19 实现 Fastify 服务端骨架、数据目录初始化与 SQLite 持久化层

- 分支：master
- 状态：已完成｜`pnpm typecheck`、`pnpm build` 通过；冒烟启动服务后 `GET /api/health` 返回 `200 {"status":"ok","db":"ok"}`，未知路由返回统一 `404 NOT_FOUND` 结构；`/data` 子目录、SQLite WAL 文件与 0600 权限 `.secret` 均自动创建；已编写配置、数据目录、密钥、数据库迁移/事务与错误处理单元测试（开发未执行，待测试角色执行）｜待办：测试执行 T1-02 单测；鉴权白名单守卫待 T1-03 接入｜下一负责人：开发，建议进入 T1-03（认证、会话与首次初始化后端）

### 过程

- 安装服务端依赖：`fastify@5.12.10`、`zod@4.6.7`、`better-sqlite3@13.2.0`、`drizzle-orm@0.45.4`、`drizzle-kit@0.31.11`、`@types/better-sqlite3@9.6.0`、`vitest@5.1.2`，并在 `pnpm-workspace.yaml` 允许 `better-sqlite3` 构建脚本。
- `config.ts`：使用 Zod 解析环境变量 `PORT`、`HOST`、`DATA_DIR`、`SESSION_SECRET`、`SESSION_TTL_HOURS`、`OFFLINE_MODE`、`TRUST_PROXY`、`PUBLIC_ORIGIN`、`MAX_UPLOAD_MB`，提供架构文档中的默认值、空字符串按未设置处理、非法值输出带变量名的中文错误；`DATA_DIR` 解析为绝对路径，`migrationsDir` 定位内置 `drizzle/` 目录。
- `storage/paths.ts`：按数据模型布局创建 `db/`、`storage/{avatars,releases,sources}/`、`auto-backups/{projects,site}/`、`tmp/`，每次启动清空并重建 `tmp/` 残留，保留持久化目录内容。
- `storage/secret.ts`：优先使用环境变量 `SESSION_SECRET`；否则读取或生成 32 字节随机 hex 密钥并持久化至 `DATA_DIR/.secret`（`0600` 权限），文件为空时重新生成。
- `db/client.ts`、`db/migrate.ts`、`db/transaction.ts`：`better-sqlite3` 连接开启 `journal_mode = WAL`、`foreign_keys = ON`、`busy_timeout = 5000`；Drizzle ORM 实例与 `drizzle/` 自动迁移（空基线 `meta/_journal.json`，T1-03 起追加迁移）；提供 `withImmediateTransaction` 封装 `BEGIN IMMEDIATE` 事务。
- `errors.ts`、`app.ts`、`routes/health.ts`、`index.ts`：Fastify 5 实例装配（`trustProxy`、`bodyLimit` 按 `MAX_UPLOAD_MB` 设置）；统一错误处理将 `AppError`、校验错误、4xx 框架错误分别映射为 `{ error: { code, message, details? } }`，5xx 仅返回 `INTERNAL_ERROR` 不泄露内部信息；统一 404；`GET /api/health` 探测 SQLite 可用性；入口完成配置加载、目录/密钥初始化、迁移、监听与 SIGINT/SIGTERM 优雅关闭。
- 文档同步：新建本期 `接口契约.md`（通用响应约定、统一错误结构、健康检查），并在里程碑 `README.md` 文档索引登记。

### 开发检查

- `pnpm typecheck`：通过（shared、server、web、tests/e2e）。
- `pnpm build`：通过。
- 冒烟运行 `DATA_DIR=<临时目录> PORT=31099 node apps/server/dist/index.js`：`GET /api/health` 返回 `200 {"status":"ok","db":"ok"}`；`GET /api/nope` 返回 `404 {"error":{"code":"NOT_FOUND","message":"资源不存在"}}`；临时目录生成 `.secret`（权限 600）、`db/rinova.db`（含 `-wal`/`-shm`）及 `storage/`、`auto-backups/`、`tmp/`。
- 未执行任何单元测试（测试角色负责）。

### 改动文件

- `apps/server/package.json`
- `apps/server/tsconfig.typecheck.json`
- `apps/server/drizzle.config.ts`
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/src/index.ts`
- `apps/server/src/config.ts`
- `apps/server/src/config.test.ts`
- `apps/server/src/errors.ts`
- `apps/server/src/app.ts`
- `apps/server/src/app.test.ts`
- `apps/server/src/routes/health.ts`
- `apps/server/src/db/schema.ts`
- `apps/server/src/db/client.ts`
- `apps/server/src/db/migrate.ts`
- `apps/server/src/db/transaction.ts`
- `apps/server/src/db/client.test.ts`
- `apps/server/src/storage/paths.ts`
- `apps/server/src/storage/paths.test.ts`
- `apps/server/src/storage/secret.ts`
- `apps/server/src/storage/secret.test.ts`
- `pnpm-workspace.yaml`
- `pnpm-lock.yaml`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/README.md`
- `docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-02-server-skeleton.md`
