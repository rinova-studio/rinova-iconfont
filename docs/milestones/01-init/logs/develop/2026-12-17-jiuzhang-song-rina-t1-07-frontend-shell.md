# T1-07 前端基础壳、设计令牌与认证/资料/成员页

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T1-07
- 跳过环节：产品（需求已由 T1-03/T1-04 与设计规范明确）；设计（T1-07 按已定稿的 `设计规范.md` 与 `rinova-foundry-web.html` 直接落地，无新增视觉变更）

## 2026-12-17 20:35 搭建 Vue 应用壳、反色令牌与基础组件，实现初始化/登录/个人资料/成员管理页

- 分支：master
- 状态：已完成｜`pnpm typecheck`、`pnpm build` 通过；浏览器实测完成初始化、反色切换、个人资料页、管理员创建成员并展示临时密码、退出登录后成员登录、普通成员隐藏平台管理且访问 `/admin` 被守卫重定向回 `/`；已编写 API 客户端与 auth store 单元测试（开发未执行，待测试角色执行）｜待办：测试执行 T1-07 前端单测与 E2E；`/`、`/projects`、`/library`、`/versions` 目前为占位页，待 T1-08 与后续里程碑替换｜下一负责人：开发，建议进入 T1-08（前端项目索引与字形标本基础工作台）

### 过程

- 依赖：`apps/web` 新增 `pinia`、`vue-router` 与开发依赖 `vitest`。
- 设计令牌与样式：
  - `assets/tokens.css` 落地浅色与 `body.invert` 全套语义变量（`--bg`～`--danger`、`--sans`、`--mono`、`--ease`、遮罩色），无硬编码语义色；
  - `assets/base.css` 落地 0px 直角、无模糊投影、1px 网格线、`:focus-visible` 克莱因蓝焦点环、按钮/标签/表单/顶栏/页面/弹层/Toast/认证分栏等设计系统基础样式，补充窄屏顶栏与页签滚动适配。
- 基础组件（`components/base`）：`RButton`（default/primary/danger、sm、block）、`RInput`（标签、错误态、提示、mono）、`RTag`（5 语义色）、`RModal`（520/680 两档、Esc/遮罩关闭、锁定滚动）、`RDrawer`（440px 右侧面板骨架）、`RToast`（右下角 2400ms 自动消失，danger 竖条）。
- 状态与接口层：
  - `api/client.ts` 封装 `apiRequest/apiGet/apiPost/apiPatch/apiDelete`，解析统一错误结构为 `ApiError`（含 `code/details`），401 `UNAUTHENTICATED` 在非认证接口触发全局失效回调；
  - `stores/auth.ts` 管理初始化状态、当前用户、启动引导、初始化/登录/登出与用户更新；`stores/theme.ts` 持久化 `rinova:invert` 并切换 `body.invert`；`stores/toast.ts` 管理轻提示。
- 路由与守卫（`router/index.ts`）：`/setup`、`/login`、`/`（嵌套 `AppLayout`）、`/projects`、`/library`、`/versions`、`/profile`、`/admin`；未初始化强制 `/setup`，已初始化访问 `/setup` 回 `/login`，已登录访问 `/login` 回 `/`，未登录访问受保护页跳 `/login?redirect=...`，非管理员访问 `/admin` 回 `/`。
- 布局与页面：
  - `Masthead`：10px 克莱因蓝标识 + `RINOVA ICONFONT / V1.0`、主导航（管理员额外显示平台管理，2px 克莱因蓝激活条）、`INVERT / LIGHT` 一键反色、成员菜单（个人资料与密码、退出登录），支持点击外部与 Esc 关闭；
  - `AuthShell` + `SetupView` / `LoginView`：左右分栏直角认证页，复用共享 Zod Schema 做行内校验，展示停用账号拦截与错误提示，成功后按 `redirect` 参数跳转；
  - `ProfileView`：头像预览与上传（校验 PNG/JPEG/WebP、2 MB，`POST /api/profile/avatar`）、只读登录名、昵称修改、改密表单（校验当前密码并轮换会话）；
  - `AdminView`：平台管理三页签（图标源与离线同步、成员账号管理、整站备份与恢复后两者为里程碑占位）；成员账号管理支持列表、创建成员（生成并一次性展示 12 位临时密码、可复制）、重置密码、停用/恢复启用确认弹窗、当前账号保护；
  - `PlaceholderView`：为 `/`、`/projects`、`/library`、`/versions` 提供统一样式占位页，T1-08 替换。
- 入口：`main.ts` 装配 Pinia、Router、主题初始化与 401 全局失效处理；`App.vue` 挂载路由视图与 `RToast`。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过（web 产物输出至 `apps/web/dist`）。
- 浏览器冒烟（本地后端 + Vite 开发服务器）：首次访问自动进入 `/setup`；填写并提交后进入 `/`，顶栏显示 5 个导航项与成员菜单；点击 `INVERT` 切换为暗色并写入本地存储，刷新后保持；进入 `/profile` 正常展示资料表单；进入 `/admin` 展示成员列表，创建成员 `linxi` 成功弹出临时密码；退出登录后进入 `/login`，使用临时密码登录为普通成员，主导航隐藏「平台管理」，直接访问 `/admin` 被重定向回 `/`。
- 未执行任何单元测试（测试角色负责）。

### 改动文件

- `apps/web/package.json`
- `pnpm-lock.yaml`
- `apps/web/src/assets/tokens.css`
- `apps/web/src/assets/base.css`
- `apps/web/src/api/client.ts`
- `apps/web/src/api/client.test.ts`
- `apps/web/src/stores/auth.ts`
- `apps/web/src/stores/auth.test.ts`
- `apps/web/src/stores/theme.ts`
- `apps/web/src/stores/toast.ts`
- `apps/web/src/router/index.ts`
- `apps/web/src/components/base/RButton.vue`
- `apps/web/src/components/base/RInput.vue`
- `apps/web/src/components/base/RTag.vue`
- `apps/web/src/components/base/RModal.vue`
- `apps/web/src/components/base/RDrawer.vue`
- `apps/web/src/components/base/RToast.vue`
- `apps/web/src/components/layout/AuthShell.vue`
- `apps/web/src/components/layout/AppLayout.vue`
- `apps/web/src/components/layout/Masthead.vue`
- `apps/web/src/views/SetupView.vue`
- `apps/web/src/views/LoginView.vue`
- `apps/web/src/views/ProfileView.vue`
- `apps/web/src/views/AdminView.vue`
- `apps/web/src/views/PlaceholderView.vue`
- `apps/web/src/App.vue`
- `apps/web/src/main.ts`
- `docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-07-frontend-shell.md`
