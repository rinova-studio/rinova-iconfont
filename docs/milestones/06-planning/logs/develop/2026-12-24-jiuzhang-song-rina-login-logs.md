# 登录日志

- 角色：开发
- 人员：Rina
- 里程碑：06-planning
- 关联：第六期候选需求 04（登录日志）
- 跳过环节：设计（沿用平台管理既有左侧菜单、顶部筛选条、桌面表格与移动端卡片规范，无新增视觉语言）

## 2026-12-24 22:57 实现管理员专属登录日志与组合筛选

- 分支：master
- 状态：待验证｜开发实现、文档同步、类型检查、构建与增量单测自检全部通过｜正式测试与浏览器 E2E 验收待后续统一安排｜测试（按改动清单执行增量单测回归与 E2E 验收）

### 过程

1. 共享契约与数据模型：在 `packages/shared/src/login-logs.ts` 定义登录日志对象、查询参数 Zod 校验、90 天保留常量（`90 × 24` 小时滚动窗口）及逐字段独立解析客户端设备/操作系统/浏览器的 `parseLoginClientInfo`（无法识别项独立返回 `null`，展示为「未知」）；补充 `RATE_LIMITED` 错误码；新增数据库迁移 `0009_login_logs.sql`（`login_logs` 表及时间/账号/结果索引）。
2. 服务端记录、查询与自动清理：
   - 新增 `apps/server/src/modules/login-logs/service.ts` 与 `routes.ts`，提供 `GET /api/admin/login-logs`（经既有鉴权守卫严格限定仅管理员浏览器会话访问，未登录返回 401，普通成员与只读 Bearer PAT 返回 403）。
   - 在 `auth/service.ts` 与 `auth/routes.ts` 接入账号密码登录审计：仅在 `POST /api/auth/login` 通过参数校验进入认证后记录单次最终结果（成功在会话写入同一事务内记录；未知账号与密码错误记 `invalid_credentials`；停用账号密码错误仍记 `invalid_credentials`，密码正确后拒绝才记 `account_disabled`；仅在平台明确抛出限流错误 `429 / RATE_LIMITED` 时记 `rate_limited`，不新增限流策略也不做推测）。首次初始化、会话校验、退出、改密、令牌访问及参数格式无效请求均不记入。
   - 来源 IP 依据 Fastify 现有 `trustProxy` 配置读取并规范化（剥离 `::ffff:` 映射前缀，无法确定返回 `null`）；仅保存展示所需识别结果，不保存密码、密码散列、会话标识、Cookie、令牌、认证头、原始请求体、异常堆栈或原始 User-Agent；账号与昵称按登录时快照保存，不随后续改名或新建同名账号回填。
   - 接入 90 天滚动保留与自动清理调度器：满 90 天（`created_at <= now - 90d`）即不可查并清除；服务启动、定期调度（每 6 小时）与查询前执行清理，并与整站备份恢复联动启停；清理仅删 `login_logs`，不影响 `users` 或 `sessions`。
3. 平台管理前端界面：
   - 新增 `apps/web/src/api/login-logs.ts`（本地时区起止日期转闭开区间 `[开始日 00:00, 结束日次日 00:00)`、日期倒置拦截、账号去首尾空格转小写精确匹配、空态/未知展示格式化及 401/403 权限失效识别）与 `AdminLoginLogsPanel.vue`。
   - 在 `AdminView.vue` 左侧菜单最底部新增仅管理员可见的「登录日志」入口（`tab=login-logs`），支持账号、结果、起止日期单独及组合筛选、清空筛选、分页、加载失败保留筛选并重试、权限失效即停展示原列表及桌面 9 列表格 / 移动端卡片响应布局。
4. 文档同步：更新 `docs/接口契约.md`、`docs/架构设计.md`、`docs/milestones/06-planning/开发任务.md`、`docs/milestones/06-planning/README.md`。同时按用户指令只读检查评测了既有第六期登录页改动，未修改任何登录页代码。

### 改动文件

- `packages/shared/src/login-logs.ts`（新增）
- `packages/shared/src/login-logs.test.ts`（新增）
- `packages/shared/src/error-codes.ts`
- `packages/shared/src/index.ts`
- `apps/server/drizzle/0009_login_logs.sql`（新增）
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/src/db/schema.ts`
- `apps/server/src/modules/login-logs/service.ts`（新增）
- `apps/server/src/modules/login-logs/routes.ts`（新增）
- `apps/server/src/modules/login-logs/login-logs.test.ts`（新增）
- `apps/server/src/modules/auth/service.ts`
- `apps/server/src/modules/auth/routes.ts`
- `apps/server/src/app.ts`
- `apps/web/src/utils/format.ts`
- `apps/web/src/api/login-logs.ts`（新增）
- `apps/web/src/api/login-logs.test.ts`（新增）
- `apps/web/src/components/admin/AdminLoginLogsPanel.vue`（新增）
- `apps/web/src/views/AdminView.vue`
- `docs/接口契约.md`
- `docs/架构设计.md`
- `docs/milestones/06-planning/开发任务.md`
- `docs/milestones/06-planning/README.md`
- `docs/milestones/06-planning/logs/develop/2026-12-24-jiuzhang-song-rina-login-logs.md`（本日志）

### 检查结果

- `pnpm typecheck`（设置 `pnpm_config_manage_package_manager_versions=false` 避免沙箱写全局 pnpm 缓存）：全部包与前后端及 E2E 类型检查通过。
- `pnpm build`：全部共享包、服务端与前端生产构建通过（Vite 常规提示主包大于 500 kB）。

### 自检结果

- 增量单元测试：`pnpm test packages/shared/src/login-logs.test.ts packages/shared/src/auth.test.ts apps/server/src/modules/login-logs/login-logs.test.ts apps/server/src/modules/auth/auth.test.ts apps/server/src/app.test.ts apps/server/src/modules/backups/site-backup.test.ts apps/web/src/api/login-logs.test.ts apps/web/src/utils/format.test.ts` → **8 个测试文件、54 项用例全部通过**。
- 覆盖点：管理员/普通成员（含项目创建者）/未登录/只读 PAT 鉴权边界；仅账号密码登录记录（排除初始化、会话校验、退出、改密、MCP 令牌及格式无效请求）；未知账号、停用账号错密 vs 对密、显式限流（不推测）、快照不回填与隐私脱敏；`TRUST_PROXY` 开关与客户端缺失字段独立显示「未知」；账号精确匹配（去首尾空格转小写、不匹配昵称）、本地时区日界闭开区间、组合筛选、同毫秒稳定倒序与倒置时间拦截；90 天差 1 秒可查 / 满 90 天不可查且停机重启补清、不误删成员与有效会话；整站备份恢复迁移与调度器启停联动。
- 未执行全量单测与 E2E（按开发角色分工及用户指示，正式测试留待后续统一安排）。开工前工作区已存在其他并行未暂存改动（第五期设计清理、文件夹上传、首页搜索聚焦等），均未纳入本次提交。

## 2026-12-24 23:04 统一筛选栏日期格式为 YYYY-MM-DD

- 分支：master
- 状态：待验证｜筛选栏日期已替换为自研统一 `YYYY-MM-DD` 控件与纯中文月历弹窗，类型检查、构建与增量单测全部通过｜待正式测试验收｜测试（按改动清单复核日期输入与日历选择）

### 过程

原筛选栏使用浏览器原生 `<input type="date">`，在系统/浏览器语言环境下易呈现中英文混搭或非 `YYYY-MM-DD` 掩码。本次移除原生日期输入，基于项目统一的 `reka-ui` Popover 封装了 `RDateInput.vue` 与纯函数辅助模块 `date-input.ts`：

- 输入框与占位符统一显示为 `YYYY-MM-DD`（等宽数字字体），支持直接输入并在失焦或回车时将 `YYYY/M/D`、`YYYY.M.D`、`YYYYMMDD` 规范化为 `YYYY-MM-DD`，非法格式明确提示「请使用 YYYY-MM-DD」且不发起查询；未改值失焦不触发多余请求。
- 月历弹层使用 `YYYY-MM` 标题、纯中文星期（`一`–`日`）与纯中文「今天 / 清空」操作，消除中英文混搭，并纳入 `reka-ui` Portal 浮层与 Esc 关闭守卫体系。

### 改动文件

- `apps/web/src/components/base/AppIcon.vue`（补充 `calendar` 图标）
- `apps/web/src/components/base/date-input.ts`（新增）
- `apps/web/src/components/base/date-input.test.ts`（新增）
- `apps/web/src/components/base/RDateInput.vue`（新增）
- `apps/web/src/components/admin/AdminLoginLogsPanel.vue`
- `apps/web/src/api/login-logs.ts`
- `apps/web/src/api/login-logs.test.ts`
- `docs/milestones/06-planning/logs/develop/2026-12-24-jiuzhang-song-rina-login-logs.md`（本日志）

### 检查结果

- `pnpm typecheck`：通过。
- `pnpm build`：通过。

### 自检结果

- 增量单元测试：`pnpm test apps/web/src/components/base/date-input.test.ts apps/web/src/api/login-logs.test.ts apps/web/src/components/base/escape-guard.test.ts` → **3 个测试文件、17 项用例全部通过**。未执行全量测试与 E2E。
