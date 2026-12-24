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

## 2026-12-24 08:06 完成第二批点阵品牌字标、三色盘昼夜联动、顶栏认证壳层与全局 Toast 升级

- 分支：master
- 状态：进行中｜已完成 T5.2 点阵品牌体系、主题去紫联动、顶栏/认证壳层与支持动作撤销的左色条 Toast 及单测自检｜待推进 T5.3 首页磁印与浏览检视模块｜开发角色继续

### 过程

1. 接入第五期 7 尺寸透明背景 `apps/web/public/favicon.ico` 并在 `apps/web/index.html` 配置多尺寸图标声明与安全区视口属性。
2. 对齐 `tokens.css` 与 `base.css` 中雾蓝石青、陶土柔砂、鼠尾草玉三套色盘的日夜语义令牌（含 `--button` 高对比按钮字色、桌面 `40px` / 窄屏 `44px` 触控高度、响应式模态弹窗/底抽屉），彻底取消 AI 模块独立紫色覆写并统一跟随当前主题 `--accent` / `--soft`。
3. 升级 `BrandLogo.vue` 与新增 `BrandPlateIllustration.vue`：顶栏直接使用 `rinova-b-matrix.svg` 完整点阵字标（单枚点阵 `R`，不再重复文字）；登录与首次初始化页使用正面点阵 `R` 拼接 `INOVA ICONFONT` 并配齐密码显隐开关（`RInput.vue`）。
4. 重构 `Masthead.vue`：桌面 `66px` / 手机 `56px` 顶栏高度，右侧账号按钮带左分割线与对称内边距、展示真实头像或首字并直达 `/profile`；非模态外观浮层右对齐且连续切换色盘（`1/2/3`）与夜间模式（`Shift+D`）保持展开；`≤ 760px` 提供非模态站点导航菜单。
5. 升级 `stores/toast.ts` 与 `RToast.vue`：支持左侧 `4px` 语义色条、反色底、普通 `3.6s` / 带动作 `6s` 停留、手动关闭及对底部操作栏、图标篮与 AI 工作区的自动避让，并补齐 `theme.test.ts` 与 `toast.test.ts`。

### 改动文件

- `docs/milestones/05-planning/开发任务.md`
- `apps/web/index.html`
- `apps/web/public/favicon.ico`
- `apps/web/src/assets/tokens.css`
- `apps/web/src/assets/base.css`
- `apps/web/src/composables/useSlidingTabBar.ts`
- `apps/web/src/stores/theme.ts`
- `apps/web/src/stores/theme.test.ts`
- `apps/web/src/stores/toast.ts`
- `apps/web/src/stores/toast.test.ts`
- `apps/web/src/components/base/AppIcon.vue`
- `apps/web/src/components/base/BrandLogo.vue`
- `apps/web/src/components/base/BrandPlateIllustration.vue`
- `apps/web/src/components/base/RInput.vue`
- `apps/web/src/components/base/RModal.vue`
- `apps/web/src/components/base/RToast.vue`
- `apps/web/src/components/layout/Masthead.vue`
- `apps/web/src/components/layout/AuthShell.vue`
- `apps/web/src/views/LoginView.vue`
- `apps/web/src/views/SetupView.vue`

### 检查结果

- 构建与类型检查：执行 `vue-tsc -p apps/web/tsconfig.json --noEmit` 与 `vite build apps/web`，通过。
- 受影响单元测试：执行 `vitest run apps/web/src/stores/theme.test.ts apps/web/src/stores/toast.test.ts apps/web/src/components/base/escape-guard.test.ts`，3 个文件共 11 项测试全部通过。
- E2E 测试：未执行（由测试角色负责）。

### 自检结果

- 已核对无独立紫色残留，点阵字标无双 `R` 叠排，工作区未提交的产品与设计材料保持未暂存原貌。

## 2026-12-24 08:14 完成第三批首页第四版「磁印」舞台、CSS Subgrid 检视器、主动多选条与非模态图标篮

- 分支：master
- 状态：进行中｜已完成 T5.3 首页磁印动画与搜索优先布局、CSS Subgrid 检视器步进、主动多选操作条、非模态图标篮抽屉及单测自检｜待推进 T5.4 工作台独立整页 AI 创作与四项添加图标弹窗｜开发角色继续

### 过程

1. 实现首页第四版「磁印」动画组件与纯函数算法（`magnetic-mark.ts` + `HomeBrandStage.vue`）：3 层铭牌顺序归位、384 枚点阵分 5 批汇聚、32 秒/周恒俯角旋转、桌面指针靠近按 `240ms` 缓速并产生高斯推开（`1.4 · exp(-d²/1080)`）、移开按 `580ms` 恢复、点击/键盘比例倒带重播、`prefers-reduced-motion` 静态完成态落定及卸载时彻底清理帧循环与监听。
2. 升级 `HomeGalleryView.vue`：左列优先呈现主搜索框（支持 `/` 聚焦与一键清空）和 3 项指标，右列承载磁印舞台（搜索与换色不重播）；补齐平铺 / 列表布局切换以及项目卡片代表图标点击直达项目消费检视器。
3. 升级 `IconSpecimenGrid.vue`、`IconInspectorPanel.vue`、`SelectionDock.vue`、`InlineBatchCopyBar.vue` 与 `ProjectUsageView.vue`：
   - 桌面采用 CSS Subgrid 令图标集工具条与检视器头部共用首行轨道，长显示名完整换行增高且两侧底线交汇于唯一 `1px` 分割线；检视器补齐上一个/下一个图标步进（支持左右方向键，首尾禁用）及两列 `44px` 操作区（`svg-only` 自动隐藏复制 HTML 且第 3 按钮通栏）；
   - 仅显式点击「多选」才展示左上勾选框，桌面悬停呈现径向光晕与 `4px` 浮起快捷复制/加篮动作；浮动批量操作条置于主滚动区外，支持安全区留白与右端退出多选按钮。
4. 重构 `IconBasketDrawer.vue`、`stores/basket.ts` 与 `utils/svg-zip.ts`：改为无暗色阻塞遮罩的非模态右侧抽屉（`560px` / `100vw`），默认单选、显式切换多选与三态全选；移除与行内二次确认清空均提供 6 秒「撤销」Toast 恢复；支持前端打包导出 SVG ZIP、内联跨项目复制预检及 `Esc` 逐层回退。

### 改动文件

- `docs/milestones/05-planning/开发任务.md`
- `apps/web/src/components/home/magnetic-mark.ts`
- `apps/web/src/components/home/magnetic-mark.test.ts`
- `apps/web/src/components/home/HomeBrandStage.vue`
- `apps/web/src/views/HomeGalleryView.vue`
- `apps/web/src/views/ProjectUsageView.vue`
- `apps/web/src/components/workbench/IconSpecimenGrid.vue`
- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `apps/web/src/components/workbench/SelectionDock.vue`
- `apps/web/src/components/workbench/InlineBatchCopyBar.vue`
- `apps/web/src/components/workbench/IconBasketDrawer.vue`
- `apps/web/src/stores/basket.ts`
- `apps/web/src/stores/basket.test.ts`
- `apps/web/src/utils/svg-zip.ts`
- `apps/web/src/utils/svg-zip.test.ts`

### 检查结果

- 构建与类型检查：执行 `vue-tsc -p apps/web/tsconfig.json --noEmit` 与 `vite build apps/web`，通过。
- 受影响单元测试：执行 `vitest run apps/web/src/components/home/magnetic-mark.test.ts apps/web/src/utils/svg-zip.test.ts apps/web/src/stores/basket.test.ts apps/web/src/components/workbench/selection.test.ts apps/web/src/utils/pointer-wave.test.ts`，5 个文件共 9 项测试全部通过。
- E2E 测试：未执行（由测试角色负责）。

### 自检结果

- 已核对磁印组件卸载清理、Subgrid 交线、主动多选与非模态图标篮撤销链路，未引入任何演示专用控件。


## 2026-12-24 08:30

- 负责人：Jiuzhang-Song-Rina
- 分支：`master`
- 状态：进行中｜已完成 T5.4 工作台独立整页 AI 多轮创作、四项添加图标非模态菜单与单层导入弹窗及单测自检｜待推进 T5.5 平台管理四栏细节、个人中心头像裁剪压缩与登录设备管理｜开发角色继续

### 过程

1. 重构 `ProjectWorkbenchView.vue` 与 `InlineBatchCopyBar.vue`：
   - 将 AI 多轮创作与「添加图标」彻底解耦：工作台顶栏提供独立「AI 创作」按钮（随平台 AI 总开关显隐）进入整页多轮创作与单图标「AI 调整」，并在离开前快照、返回时完整恢复草稿分组、搜索词、预览尺寸、深浅底、多选状态、检视项、焦点与滚动位置；
   - 草稿主工作区升级为左纵向分组栏（窄屏折叠为顶部横排）+ 中连续标本墙（支持 `24/32/40/48 px` 预览尺寸与 `/` 搜索快捷键）+ 右 CSS Subgrid 对齐检视器（支持左右步进与未保存守卫），底部浮动批量栏外置并补充「更多操作」就近非模态菜单（导出 SVG、复制到项目、追加关键词、转换为单色）；
   - 「添加图标」按钮就近展开四项非模态菜单，严格依次提供 `导入 SVG`、`外部图库`、`从其他项目导入`、`自定义图库`，不再重复包含 AI 创作。
2. 升级整页 AI 创作工作区（`AiWorkspace.vue`、`AiConversation.vue`、`ai-workspace.css`、`ai-selection.ts`）：移除深色画布残余固定蓝色覆写以实现三套主题日夜全联动，空画布接入品牌点阵插画，补齐错误就近「重试 / 重新连接」动作、退出多选回退当前单项预览，以及 `≤ 760px` 窄屏「画布 / 对话记录」双页签切换（输入栏 `44px` 固定首屏可达）。
3. 实现并升级四项单层导入弹窗与纯函数状态机（`import-modals-state.ts`、`ImportSvgModal.vue`、`ExternalLibraryModal.vue`、`CrossProjectImportModal.vue`、`CustomLibraryModal.vue`、`project-source.ts`）：
   - `ImportSvgModal.vue`：支持批量/粘贴 SVG 安全预检、多色保留或自动转单色、重名/同形/历史标识处理、内联新建分组及单图标「替换 SVG」模式，不含任何示例填充按钮；
   - `ExternalLibraryModal.vue`：打开即加载首个可用图库首屏图标；桌面左栏筛库并展示真实服务器副本版本/失败保留状态（仅管理员可见触发同步按钮，不含模拟限流开关），窄屏折叠切库；默认单选（两击直入未分组）与显式多选、内联新建分组（重名保留已选图标）及快速切库令牌防串台；
   - `CrossProjectImportModal.vue`：同窗选择可读来源项目、已发布版本或草稿及目标分组，支持按来源分组与关键词找图；切换来源项目或版本立即清空失效选择，接入真实复制预检、改名避让及目标分组归入；
   - `CustomLibraryModal.vue`：提供在线 JSON 服务根地址、本地 JSON、本地 SVG ZIP 三入口（不含填入示例控件），校验失败保留原输入，注册成功后不直接写入项目并提供 Toast 快捷跳转外部图库查看。

### 改动文件

- `docs/milestones/05-planning/开发任务.md`
- `apps/web/src/stores/toast.ts`
- `apps/web/src/components/base/RToast.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `apps/web/src/components/workbench/InlineBatchCopyBar.vue`
- `apps/web/src/components/workbench/AiWorkspace.vue`
- `apps/web/src/components/workbench/AiConversation.vue`
- `apps/web/src/components/workbench/ai-workspace.css`
- `apps/web/src/components/workbench/ai-selection.ts`
- `apps/web/src/components/workbench/ai-selection.test.ts`
- `apps/web/src/components/workbench/project-source.ts`
- `apps/web/src/components/workbench/project-source.test.ts`
- `apps/web/src/components/workbench/import-modals-state.ts`
- `apps/web/src/components/workbench/import-modals-state.test.ts`
- `apps/web/src/components/workbench/ImportSvgModal.vue`
- `apps/web/src/components/workbench/ExternalLibraryModal.vue`
- `apps/web/src/components/workbench/CrossProjectImportModal.vue`
- `apps/web/src/components/workbench/CustomLibraryModal.vue`

### 检查结果

- 构建与类型检查：执行 `vue-tsc -p apps/web/tsconfig.json --noEmit` 与 `vite build apps/web`，通过。
- 受影响单元测试：执行 `vitest run apps/web/src/components/workbench/ai-selection.test.ts apps/web/src/components/workbench/ai-canvas.test.ts apps/web/src/components/workbench/use-ai-request.test.ts apps/web/src/components/workbench/library-query.test.ts apps/web/src/components/workbench/iconify-catalog.test.ts apps/web/src/components/workbench/project-source.test.ts apps/web/src/components/workbench/selection.test.ts apps/web/src/components/workbench/import-modals-state.test.ts apps/web/src/stores/toast.test.ts`，9 个文件共 33 项测试全部通过。
- E2E 测试：未执行（由测试角色负责）。

### 自检结果

- 已核对独立整页 AI 入口、四项非模态添加菜单、跨项目切源清空选区、外部图库首屏直出与副本权限边界，未带入任何原型模拟控件。
