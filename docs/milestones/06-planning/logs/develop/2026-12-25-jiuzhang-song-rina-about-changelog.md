# 11 关于 Rinova Iconfont

- 角色：开发
- 人员：Rina
- 里程碑：06-planning
- 关联：第六期候选需求 11 关于 Rinova Iconfont
- 跳过环节：产品（需求与五条验收条件已记录于本期需求文档第 11 项及用户指令）；设计（沿用个人中心既有左栏分页、卡片规范、语义标签与顶栏头像区样式，无新增视觉语言）

## 2026-12-25 19:40 新增个人中心「关于 Rinova Iconfont」与升级后首次登录小红点提醒

- 分支：master
- 状态：待验证｜已完成共享更新日志、按用户/版本持久化已读迁移、服务端接口、顶栏头像小红点、个人中心关于页及文档同步，类型检查、构建与增量单测自检全部通过｜尚未在真实浏览器执行端到端验证，正式测试后续统一安排｜测试（核验普通成员与管理员均可进入「关于 Rinova Iconfont」、版本号与固定发布日期展示、按版本独立切换与三类用户可读文案、首次登录小红点在仅打开个人中心/查看旧版本/加载失败时保留、查看当前版本更新后消失且再次登录不重现、甲乙用户隔离与升级新版本后重新提醒）

### 过程

1. 共享更新日志模型与文案校验（`packages/shared/src/about.ts`）：
   - 维护各正式版本（`1.1.0` 发布于 `2026-12-23`、`1.0.0` 发布于 `2026-12-22`）的固定实际发布日期（不取安装或升级当天日期）与面向普通使用者的简洁中文更新日志，按「新增功能」「体验优化」「问题修复」归类，逐条说明具体可用能力、提效步骤或已解决问题，不含开发术语、AI 提示词、内部编号或提交记录。
   - 提供 `normalizeVersionTag`、`findReleaseNote`、`hasReleaseEntries`、`resolveInitialAboutVersion` 与 `canMarkCurrentVersionRead`（严格保证仅在更新内容加载成功且当前选中即为平台当前版本时才允许标记已读）。
2. 数据库迁移与服务端接口：
   - 新增迁移 `apps/server/drizzle/0010_user_release_reads.sql` 创建 `user_release_reads` 表（`PRIMARY KEY (user_id, version)`，级联外键关联 `users.id`）。
   - 新增 `apps/server/src/modules/about/service.ts` 与 `routes.ts`，提供 `GET /api/about/status`、`GET /api/about` 与 `POST /api/about/read`（面向管理员与普通成员的有效浏览器会话，未登录 401，只读 PAT 返回 403）。服务端幂等写入 `(user_id, version)` 并始终按当前平台版本号重算 `hasUnreadUpdate`，确保仅标记旧版本已读不会清除当前版本的未读红点；支持通过 `BuildAppOptions` 注入版本与日志覆盖以便模拟平台升级测试。
3. 前端状态管理与界面：
   - 新增 `apps/web/src/api/about.ts` 与 `apps/web/src/stores/about.ts`，在 `AppLayout.vue` 中随 `auth.user?.id` 自动绑定与重置（切号或登出立即清空状态），通过单调序贯防护阻止慢速状态探测覆盖已确认的已读结果；加载更新日志失败时保留未读红点并给出重试入口。
   - 更新 `Masthead.vue`：当存在当前版本未读更新时在顶栏头像右上角（及移动端导航菜单个人中心入口）展示小红点，并补充无障碍标签提示。
   - 新增 `ProfileAboutPanel.vue` 并在 `ProfileView.vue` 侧栏新增「关于 Rinova Iconfont」入口（未读时侧栏入口同步显示红点）。默认进入个人中心仍停留在「个人资料」不触发已读；进入「关于 Rinova Iconfont」后展示当前版本号、实际发布日期和按版本独立切换的更新日志（支持 `?version=...` 查看历史旧版本并保留红点），仅在当前版本更新内容加载成功并展示后调用 `POST /api/about/read` 消除红点。
4. 同步更新 `docs/接口契约.md`、`docs/架构设计.md`、`docs/milestones/06-planning/开发任务.md` 与 `docs/milestones/06-planning/README.md`。

### 改动文件

- `packages/shared/src/about.ts`（新增）
- `packages/shared/src/about.test.ts`（新增）
- `packages/shared/src/index.ts`
- `apps/server/drizzle/0010_user_release_reads.sql`（新增）
- `apps/server/drizzle/meta/_journal.json`
- `apps/server/src/db/schema.ts`
- `apps/server/src/modules/about/service.ts`（新增）
- `apps/server/src/modules/about/routes.ts`（新增）
- `apps/server/src/modules/about/about.test.ts`（新增）
- `apps/server/src/app.ts`
- `apps/web/src/api/about.ts`（新增）
- `apps/web/src/stores/about.ts`（新增）
- `apps/web/src/stores/about.test.ts`（新增）
- `apps/web/src/components/layout/AppLayout.vue`
- `apps/web/src/components/layout/Masthead.vue`
- `apps/web/src/components/profile/ProfileAboutPanel.vue`（新增）
- `apps/web/src/components/profile/ProfileAboutPanel.test.ts`（新增）
- `apps/web/src/views/ProfileView.vue`
- `docs/接口契约.md`
- `docs/架构设计.md`
- `docs/milestones/06-planning/开发任务.md`
- `docs/milestones/06-planning/README.md`
- `docs/milestones/06-planning/logs/develop/2026-12-25-jiuzhang-song-rina-about-changelog.md`（本日志）

### 检查结果

- `pnpm typecheck`（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）：全部工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过。
- `pnpm build`：全部工作区构建通过（Vite 常规提示前端主包大于 500 kB）。

### 自检结果

- 增量单元测试：`pnpm test packages/shared/src/about.test.ts apps/server/src/modules/about/about.test.ts apps/server/src/modules/auth/auth.test.ts apps/server/src/modules/users/users.test.ts apps/server/src/app.test.ts apps/server/src/modules/backups/site-backup.test.ts apps/web/src/stores/about.test.ts apps/web/src/stores/auth.test.ts apps/web/src/components/profile/ProfileAboutPanel.test.ts` → **9 个测试文件、87 项用例全部通过**。
- 覆盖点：当前版本匹配与固定 `YYYY-MM-DD` 发布日期校验、用户文案防开发术语/内部编号/空泛文案检查、未登录 401 与只读 PAT 403 边界、普通成员与管理员双身份可读、标记旧版本已读保留当前版本红点、未知版本号 400 拒绝、甲乙用户已读隔离、同版本重登不重现、模拟升级至 `1.2.0` 后全员重新触发提醒、加载更新日志失败保留红点及慢速状态响应防竞态、整站备份恢复迁移回归。
- 未执行全量单测与 E2E（按开发分工及用户指示，正式测试后续统一安排）。开工前工作区已存在无关未暂存文件（第五期设计归档清理），未纳入本次提交。

## 2026-12-25 21:55 第六期 QA06-01

- 开发 Rina，master。跳过 产品 / 设计：恢复第 11 项已约定行为，无视觉或接口变化。
- 临时 Vue 父子挂载单测使用真实 about store 与模拟网络，修复前只收到 /api/about/status，修复后收到 /api/about。临时用例未入库。apps/web/src/components/layout/AppLayout.vue 将用户绑定提前至 onBeforeMount，保留切号监听。apps/web/src/components/profile/ProfileAboutPanel.test.ts 加强挂载顺序源码断言，同步本期开发任务.md。
- 自检通过。ProfileAboutPanel、about 和 auth 三文件 30 项通过，前端 typecheck 和 build 通过，仍有分块超过 500 kB 提示。未执行 E2E。交测试复验当前版刷新、旧版直达、重试和已读隔离。
- QA06-02 核查历史明细。新建分组使用 aria-label，首页卡片悬浮框是自身 1.5px 内阴影，旧脚本检查文字与伪元素。旧创作台、图库入口定位及样本、Toast 和串行依赖交测试隔离复验，暂未证实其他产品缺陷。保留并发设计与测试改动。
- AI 只读核查 provider.ts 和 service.ts。Anthropic 协议仅 MiniMax-M4 四案预算 16384，其余 4096。建议先在流式与非流式供应商接口评估适配，保留截断分类及 SVG 校验。未调用收费模型或引入依赖。

## 2026-12-25 22:23 第六期 QA06-03 第二轮修复

- 开发 Rina，master。跳过 产品 / 设计：恢复已有异常处理约定，无接口变化。同步本期开发任务.md。
- apps/web/src/stores/about.ts 在详情成功后才让较早的状态响应失效。about.test.ts 新增状态先回与详情先失败两例，修前均失败，修后通过。交测试复验直达、刷新遇 503、重试、旧版保留红点和当前版已读。
- 两项合并自检通过，增量单测 7 文件 49 项（含未入库的临时分页模拟 2 项），前端 build 含类型检查通过，既有分块超过 500 kB 提示。未执行 E2E，未动测试角色及其他并发改动。
