# 第五期全站视觉交互定稿与登录设备管理开发

- 角色：开发
- 人员：Rina
- 里程碑：05-planning

## 2026-12-24 07:55 完成里程碑任务拆分与第一批后端会话/头像契约实现

- 分支：master
- 状态：进行中｜已完成 T5.1 共享契约、数据库迁移、登录设备接口、头像移除与上限对齐及 46 项受影响单测自检｜待推进 T5.2–T5.5 前端全站视觉交互接入｜开发角色继续

### 过程

1. 核对工作区现状与协作规范：保留工作区中产品与设计角色未提交的第五期设计规范、最终原型（`design/final-demo/`）与 26 张可编辑规格 SVG（`design/specs/`），确认不采用 `design-history/` 历史探索稿，也不引入原型离线演示控件。
2. 建立第五期里程碑开发文档 `docs/milestones/05-planning/README.md` 与 `docs/milestones/05-planning/开发任务.md`，将 F01–F41 按依赖拆分为 T5.1–T5.5 五批模块，并明确排除 §01 独立运维候选「Docker 按最新正式标签一键在线升级（F42）」。
3. 在 `@rinova/shared` 新增登录会话客户端摘要类型与 `sanitizeSessionUserAgent` / `parseUserAgentSummary` 解析器、错误码 `SESSION_NOT_FOUND` 与 `CANNOT_REVOKE_CURRENT_SESSION`、`AVATAR_UPLOAD_MAX_BYTES = 1_000_000`，并在 `adminCreateUserSchema` 支持可选合规初始密码 `password`。
4. 新增 SQLite 迁移 `0008_session_devices.sql`（为 `sessions` 表增加 `user_agent` 列），在初始化、登录、改密与有效会话访问时记录或回填客户端标识；实现 `GET /api/profile/sessions`、`DELETE /api/profile/sessions/:id`、`DELETE /api/profile/avatar`，将服务端头像上传上限对齐为裁剪压缩后的 `1,000,000` 字节，并同步更新 `docs/接口契约.md`。

### 改动文件

- `docs/milestones/README.md`
- `docs/milestones/05-planning/README.md`
- `docs/milestones/05-planning/开发任务.md`
- `docs/接口契约.md`
- `packages/shared/src/error-codes.ts`
- `packages/shared/src/auth.ts`
- `packages/shared/src/auth.test.ts`
- `packages/shared/src/auth-admin.test.ts`
- `apps/server/drizzle/0008_session_devices.sql`
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/src/db/schema.ts`
- `apps/server/src/plugins/auth-guard.ts`
- `apps/server/src/modules/auth/service.ts`
- `apps/server/src/modules/auth/routes.ts`
- `apps/server/src/modules/users/avatar.ts`
- `apps/server/src/modules/users/service.ts`
- `apps/server/src/modules/users/routes.ts`
- `apps/server/src/modules/users/users.test.ts`

### 检查结果

- 构建与类型检查：执行工作区 `packages/{shared,svg-engine,font-compiler}`、`apps/server`、`apps/web` 的 `tsc`、`vue-tsc --noEmit` 与 `vite build`，全部通过。
- 受影响单元测试：执行 `vitest run packages/shared/src/auth.test.ts packages/shared/src/auth-admin.test.ts apps/server/src/modules/auth/auth.test.ts apps/server/src/modules/users/avatar.test.ts apps/server/src/modules/users/users.test.ts`，5 个文件共 46 项测试全部通过（覆盖同一账号多会话列表与 `isCurrent` 唯一标识、同设备不同浏览器定向退出隔离、已退出重登与过期状态变化处理、禁退当前会话与跨用户会话保护、不撤销 PAT、头像 1 MB 上限与移除、创建成员指定初始密码）。
- E2E 测试：未执行（按协作规则由测试角色负责）。

### 自检结果

- 已核对写入范围仅限开发职责文档、代码与单元测试，产品和设计未提交资料原样保留。
- `docs/milestones/README.md` 含设计角色未提交的设计索引链接混合改动，按协作规则保留在工作区暂不纳入本次提交，其余本批开发文件与 `docs/接口契约.md` 一并本地提交。
