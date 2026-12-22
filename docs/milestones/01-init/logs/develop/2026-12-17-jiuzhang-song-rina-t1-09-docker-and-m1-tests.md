# T1-09 单容器 Docker 部署与 M1 单元测试/契约

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T1-09
- 跳过环节：产品、设计（本任务为部署配置、测试补齐与契约收口，无需求与界面变化）

## 2026-12-17 20:41 完成生产态静态托管、多阶段 Dockerfile 与 M1 单元测试/契约收口

- 分支：master
- 状态：已完成｜`pnpm typecheck`、`pnpm build` 通过；生产态静态托管冒烟通过（`/`、`/setup` 返回前端 HTML，`/assets/*` 返回构建资源，`/api/health` 正常，`/api/*` 与缺失 `/assets/*` 保持 JSON 404）；多阶段 Dockerfile 与 `.dockerignore` 已编写，生产依赖筛选安装命令已在临时目录验证可用，但本机 Docker daemon 不可用，未实际构建/运行镜像；M1 共享包、引擎与后端单元测试已补齐（开发未执行，待测试角色执行）；契约已收口｜待办：测试角色执行 M1 单元测试与 E2E 并出具测试报告；Docker 镜像需在可用 Docker 环境中完成构建与容器启动/持久化实测；`AGENTS.md` 协作配置中的单测/E2E/检查命令待按计划同步｜下一负责人：测试（M1 验收）

### 过程

- 生产态静态托管：
  - `config.ts` 新增 `webDistDir`（默认解析至 `apps/web/dist`，源码与编译产物同深度可正确定位）；
  - `app.ts` 引入 `@fastify/static@11.0.0`：存在 `webDistDir/index.html` 时以 `/` 为前缀注册静态托管（`wildcard: false`）；未匹配的 `GET` 非 `/api`、非 `/assets/*` 请求回退返回 `index.html`；`/api/*` 与缺失的 `/assets/*` 保持统一 JSON `404 NOT_FOUND`；鉴权守卫仅作用于 `/api/*`，静态资源无需登录。
- 单容器部署：
  - 新建 `docker/Dockerfile`（`node:22-alpine` 多阶段）：`builder` 阶段安装 python3/make/g++ 与 `pnpm@11.18.0`，以 `--frozen-lockfile` 安装全部依赖并执行 `pnpm build`；`prod-deps` 阶段通过 `pnpm install --prod --frozen-lockfile --filter @rinova/server...` 仅安装服务端与共享包生产依赖并移除构建工具与全局 pnpm；`runtime` 阶段仅拷贝生产依赖、共享包 `dist`、服务端 `dist` 与 `drizzle/` 迁移目录、前端 `apps/web/dist`，创建非 root 用户 `rinova`，声明 `VOLUME ["/data"]`、`EXPOSE 3000`、默认环境 `NODE_ENV=production`/`PORT=3000`/`HOST=0.0.0.0`/`DATA_DIR=/data`、`HEALTHCHECK` 与启动命令 `node apps/server/dist/index.js`；
  - 新建根 `.dockerignore`，排除依赖、构建产物、文档、Git/日志、本地数据与临时文件。
- 测试补齐与配置：
  - 新增 `src/static.test.ts`（静态资源、SPA 回退、API/缺失资源 404、无前端构建时回退 JSON 404）与 `src/modules/auth/session.test.ts`（Cookie 名、32 字节随机 Token、SHA-256 哈希）；`config.test.ts` 补充 `webDistDir` 默认值断言；
  - 根 `vitest.config.ts` 为 `@rinova/shared`、`@rinova/svg-engine` 配置指向 `src` 的解析别名，测试无需预先构建子包即可解析源码；M1 现有单元测试覆盖共享包（认证 Schema、项目/图标 Schema、ULID）、SVG 引擎（净化/安全拦截/空画布/指纹）、服务端（配置、存储路径与密钥、SQLite 迁移与事务、应用装配与静态托管、认证与密码、个人资料与头像、成员管理、项目与分组、图标导入与浏览）以及前端（API 客户端、auth store、预览工具）。
- 文档收口：`接口契约.md` 补充 M1 端点总览表、静态资源与 SPA 回退规则、单容器默认运行环境，并记录 T1-09 变更。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过。
- 静态托管冒烟（`node apps/server/dist/index.js` + 临时 `DATA_DIR`）：`GET /` 与 `GET /setup` 返回 `200 text/html` 及前端 `index.html`；`GET /assets/<构建文件名>` 返回 `200` 对应资源；`GET /api/health` 返回 `{"status":"ok","db":"ok"}`；`GET /api/nope` 与 `GET /assets/missing.js` 返回 `404`。
- 临时目录模拟 `prod-deps` 阶段执行 `pnpm install --prod --frozen-lockfile --filter @rinova/server...`：安装成功，生成根与子包生产依赖（`fastify`、`drizzle-orm`、`better-sqlite3`、`@rinova/shared`、`@rinova/svg-engine` 等，约 80 MB）。
- `docker build` / `docker run` 未执行：本机 Docker daemon 不可用（`docker daemon unavailable`）。
- 未执行任何单元测试与 E2E（测试角色负责）。

### 改动文件

- `docker/Dockerfile`
- `.dockerignore`
- `apps/server/package.json`
- `apps/server/src/app.ts`
- `apps/server/src/config.ts`
- `apps/server/src/config.test.ts`
- `apps/server/src/static.test.ts`
- `apps/server/src/modules/auth/session.test.ts`
- `pnpm-lock.yaml`
- `vitest.config.ts`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-09-docker-and-m1-tests.md`


<!-- collab:docs-3.3 -->
### Collab 3.3

- L12 · 原配置记录保留。现行配置在 `.collab/settings.json`，修改后用 Collab 重新生成 `AGENTS.md`。
