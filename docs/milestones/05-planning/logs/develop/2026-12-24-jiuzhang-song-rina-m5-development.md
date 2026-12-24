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


## 2026-12-24 08:42

- 负责人：Jiuzhang-Song-Rina
- 分支：`master`
- 状态：待交接｜已完成 T5.1–T5.5 全部第五期开发任务、接口契约与架构文档同步及增量单测/构建自检｜正式全量回归、E2E 测试与测试报告待执行｜移交测试角色

### 过程

1. 实现登录设备客户端与组件（`apps/web/src/api/sessions.ts`、`ProfileDevicesPanel.vue`）：
   - 对接 `GET /api/profile/sessions` 与 `DELETE /api/profile/sessions/:id`，支持手动刷新与有效会话计数；
   - 当前会话始终置顶且唯一标记「当前设备」（不提供退出按钮）；其他独立会话点击「退出登录」展开行内非模态确认条，确认后按精确 `session_id` 定向吊销，不影响当前会话、同名设备的其他浏览器会话及个人访问令牌；
   - 目标会话已过期或已自行退出（`404 SESSION_NOT_FOUND`）时提示状态已变化并自动刷新列表；请求失败时不误报成功并保留列表供刷新重试；仅剩当前会话时明确提示「当前没有其他已登录设备」，不含任何离线演示调试折叠块。
2. 实现头像本机裁剪压缩工具与弹窗（`apps/web/src/utils/avatar-crop.ts`、`AvatarCropModal.vue`、`stores/auth.ts`、`Masthead.vue`）：
   - 原图选择仅校验 PNG / JPEG / WebP 类型，不设原图字节门槛；损坏或无法解码立即提示并保留原头像；
   - 弹窗内提供 `512 × 512` 交互画布（指针拖动、方向键 `1/50` 步进微调、`1.00×–4.00×` 缩放）与圆形实时预览，关闭或取消时释放 `ImageBitmap`；
   - 点击「确认裁剪」后按 WebP 质量 `0.92 → 0.80 → 0.65 → 0.45` 逐级压缩（不支持 WebP 编码时回退 JPEG），仅在 `≤ 1,000,000` 字节时上传 `POST /api/profile/avatar`，并支持 `DELETE /api/profile/avatar` 移除头像；更新后通过 `auth.avatarUrl` 版本参数令顶栏与个人中心即时一致刷新。
3. 升级 `ProfileView.vue`、`AdminView.vue`、`AdminAiConfigPanel.vue` 及 AI 目录删除能力（`packages/shared/src/ai.ts`、`apps/server/src/modules/ai/catalog.ts`）：
   - 个人中心与平台管理统一为左导航栏 + 右连续 `1px` 竖线内容区（`≤ 960px` 收为顶部横排标签，`≤ 860px` 表格自动切换卡片），个人中心顶部保留「退出登录」并支持 `#devices` / `?tab=devices` 直达；昵称修改支持 6 秒撤销 Toast，修改密码配齐三框显隐切换、4 格强度条与二次确认，新创访问令牌明文弹窗仅允许点「我已保存」关闭并附 6 项只读 MCP 工具说明；
   - 平台成员账号支持昵称/登录名搜索与状态筛选，添加成员严格按「登录名 → 显示昵称 → 角色 → 初始密码（重新生成 / 复制）」接入 `POST /api/admin/users`（不带演示用撤销创建动作）；离线同步页补齐完整图库来源列表（许可、图标数、副本状态与失败重试、定时计划、启停与立即同步，与工作台外部图库共用同一服务端状态）；
   - AI 服务补齐服务端与前端的「删除服务商 (`delete_connection`)」和「删除模型 (`delete_model`)」能力（保护平台默认模型），「添加服务商」弹窗将名称、接口类型、Base URL、API Key 四字段全部改为整行独占且密钥显隐按钮不挤窄输入框，唯一实底主按钮为「确定添加」。
4. 同步更新 `docs/接口契约.md` 与 `docs/架构设计.md` 现行形态说明。另注：根层索引 `docs/milestones/README.md` 已在工作区补记第五期进行中状态，因其中包含设计角色尚未提交的链接改动，按协作规则保持未暂存分离，不混入本次开发提交。

### 改动文件

- `docs/接口契约.md`
- `docs/架构设计.md`
- `docs/milestones/05-planning/开发任务.md`
- `packages/shared/src/ai.ts`
- `apps/server/src/modules/ai/catalog.ts`
- `apps/server/src/modules/ai/catalog.test.ts`
- `apps/web/src/stores/auth.ts`
- `apps/web/src/components/layout/Masthead.vue`
- `apps/web/src/api/sessions.ts`
- `apps/web/src/api/sessions.test.ts`
- `apps/web/src/utils/avatar-crop.ts`
- `apps/web/src/utils/avatar-crop.test.ts`
- `apps/web/src/components/profile/AvatarCropModal.vue`
- `apps/web/src/components/profile/ProfileDevicesPanel.vue`
- `apps/web/src/views/ProfileView.vue`
- `apps/web/src/views/AdminView.vue`
- `apps/web/src/components/admin/AdminAiConfigPanel.vue`

### 检查结果

- 构建与类型检查：执行 `packages/shared`、`packages/svg-engine`、`packages/font-compiler`、`apps/server` 的 `tsc` 编译与类型检查，`apps/web` 的 `vue-tsc --noEmit` 与 `vite build apps/web`，全部通过。
- 受影响单元测试：执行 `vitest run` 覆盖共享包、服务端（认证会话、用户与头像、访问令牌、AI 目录管理）与前端（主题、通知、图标篮、认证、磁印算法、SVG 打包、头像裁剪与密码强度、登录设备会话、AI 选区、导入状态机、跨项目源筛选、模型串行检测）共 18 个测试文件 111 项用例，全部通过。
- E2E 与正式全量回归：未执行（按协作规范交由测试角色负责）。

### 自检结果

- 已完成 `AGENTS.md` 收尾自检：角色写入范围清晰、工作区未提交的产品与设计资料完整保留、`docs/接口契约.md` 与 `docs/架构设计.md` 已同步、无演示专用模拟控件、本地分批提交且未执行 `git push`。开发阶段工作完成，停在交接点移交测试角色。

## 2026-12-24 19:29 修复第五期第 1 轮测试报告全部缺陷（D-M5-01 至 D-M5-10）

- 分支：master
- 状态：待验证｜已修复 D-M5-01 至 D-M5-10 共 7 项重要缺陷与 3 组建议项（含 8 项零散一致性问题），未引入第六期新功能；完成受影响范围 18 文件 / 76 用例单测、类型检查与生产构建自检并本地提交｜正式第 2 轮增量回归、新增 E2E 选择器微调与 11 份存量 E2E 复验待测试角色执行｜测试角色接手执行第 2 轮回归与存量自动化复验

### 过程

1. **D-M5-01（重要 · 登录/初始化页点阵 `R` 空白）**：定位原 `BrandLogo.vue` 中 `variant="dot-r"` 在负 `viewBox="-77 -77 154 154"` 下使用 384 个未闭合 180° `a` 弧子路径触发 Chromium/Skia 栅格化丢绘制问题；参照第五期设计规范 `01-navigation-masthead-and-rails.svg` 的 10×10 正面点阵 `R`，重构为正数 `viewBox="0 0 20 20"`、显式 `width="24" height="24"`、两层闭合 4 段三次贝塞尔圆 `<path>`（带 `Z` 闭合、无 `a` 弧）并由 CSS `fill: var(--accent)` 随三色盘昼夜联动。
2. **D-M5-02（重要 · `RSelect` 宽度被 `width: 100%` 覆盖导致工具条与弹窗底栏换行）**：定位根因为 `RSelect.vue` 直接以无渲染 `<SelectRoot>` 为根导致父组件 scoped 宽度类与内联样式无法挂到真实 DOM，且 scoped `.r-select-trigger { width: 100%; }` 特异性覆盖调用方宽度类。为 `RSelect.vue` 增加原生单根 `<div class="r-select-root">`，将默认 `width: 100%` 下沉至零特异性 `:where(.r-select-root)` 与 `:where(.r-select-trigger)`；同步为 `ProjectUsageView.vue`（`.release-select`、`.size-select`）、`ProjectWorkbenchView.vue`（`.size-select`）、`ExternalLibraryModal.vue`（`.ext-group-select`）、`CrossProjectImportModal.vue`（`.cross-group-filter`）、`ImportSvgModal.vue`（`.import-group-select`）、`AdminView.vue`（`.backup-filter-select`）及 `ai-workspace.css`（`.effort`）补齐固定宽度与 `flex-shrink: 0`。
3. **D-M5-03（重要 · 手机端首页项目卡片保持 2 列挤压文字）**：在 `HomeGalleryView.vue` `@media (max-width: 760px)` 规则补齐 `.library-wall:not(.is-listed)` 选择器，消除 960px 断点 `(0,2,0)` 特异性压过 760px 断点 `(0,1,0)` 的问题，恢复 `≤760px` 单列展示。
4. **D-M5-04（重要 · 修改密码与添加服务商 API Key 缺少显隐开关）**：在 `ProfileView.vue`「登录密码」三处密码框及 `AdminAiConfigPanel.vue`「添加/编辑服务商」API Key 输入框统一开启 `password-toggle`。
5. **D-M5-05（重要 · 存量 11 个 E2E 脚本 `getByLabel('密码')` 严格模式冲突）**：与测试角色协调定位语义，将 `RInput.vue` 显隐按钮的 `aria-label` 与 `title` 由 `'显示密码' / '隐藏密码'` 调整为不含「密码」子串的 `'显示明文' / '隐藏明文'`，并保留 `aria-pressed` 及补充 `data-testid="password-reveal-toggle"`。此改动使 11 份存量 E2E 的 `getByLabel('密码')` 无需修改即可唯一命中输入框；请测试角色在 `tests/e2e/m5-planning.spec.ts` 中将 `/显示密码/` 断言同步更新为 `/显示明文/`（或 `password-reveal-toggle`）。
6. **D-M5-06（重要 · 草稿检视器静默截断缩放/位移）**：抽离纯函数模块 `inspector-optical.ts` 并新增单元测试 `inspector-optical.test.ts`，将 `IconInspectorPanel.vue` 缩放范围对齐后端 `iconTransformSchema` 的 `60..140`，位移滑块默认范围扩大至 `±12px` 并在已有合法位移超出时动态扩展边界，且未改动位移时保存直接回传原值，杜绝静默截断或舍入覆写。
7. **D-M5-07（重要 · 未保存草稿检视器误拦非模态图标篮）**：移除 `Masthead.vue` `openBasket()` 中的 `runWithGlobalUnsavedGuard` 包裹，点击顶栏「图标篮」直接打开非模态右侧抽屉。
8. **D-M5-08（建议 · 密码强度条下限 8 位与校验 6 位不一致）**：将 `avatar-crop.ts` 中 `evaluatePasswordStrength` 最低长度提示与判定下限对齐 `packages/shared/src/auth.ts` 的 6 位，并更新 `avatar-crop.test.ts`。
9. **D-M5-09（建议 · 头像裁剪虚线圆与预览/输出范围不一致）**：将 `AvatarCropModal.vue` `.crop-mask-ring` 由 `inset: 8%` 调整为 `inset: 0`，使虚线圆引导框与 56px 圆形预览及最终输出头像边缘一致。
10. **D-M5-10（建议 · 8 项视觉与交互一致性修复）**：
    - ① 将全局 `Shift+D` 昼夜切换与 `1/2/3` 色盘快捷键从 `Masthead.vue` 上提至 `App.vue`，覆盖 `/setup`、`/login` 与全部页面；
    - ② 在 `IconSpecimenGrid.vue` 同步桌面悬停/键盘焦点下快捷操作条显示与名称隐藏条件，消除点选后压字及过渡半透明遮挡；
    - ③ 在 `base.css` 增加 `body:has(.modal-mask) .toast-stack { top: 16px; bottom: auto; }`（含窄屏安全区），防止 Toast 遮挡弹窗底栏主按钮；
    - ④ 在 `AdminView.vue` `.adm-card-meta` 添加 `align-items: flex-start`，防止手机端角色标签撑满 100% 宽度；
    - ⑤ 在 `ai-workspace.css` 移动端隐藏 `.talk .topic .minor`，消除手机端 AI 页重复的「新创作」按钮；
    - ⑥ 在 `ImportSvgModal.vue` 将导入方式切换区改造为语义化 `role="tablist"` 与 `role="tab"` + `aria-selected`；
    - ⑦ 在 `AdminSiteBackupPanel.vue` 将整站备份文件上传区改造为与全站一致的定制虚线拖拽/按钮选择区（保留 `visually-hidden` 的 `#site-backup-file.site-backup-file-input` 以兼容无障碍与自动化）；
    - ⑧ 在 `AdminAiConfigPanel.vue` 引入 `modelTouched` 状态，打开空白「添加模型」弹窗时不再立即显示 `idError` / `nameError`，在输入、失焦或提交后才呈现校验提示。

### 改动文件

- `apps/web/src/App.vue`
- `apps/web/src/assets/base.css`
- `apps/web/src/components/admin/AdminAiConfigPanel.vue`
- `apps/web/src/components/admin/AdminSiteBackupPanel.vue`
- `apps/web/src/components/base/BrandLogo.vue`
- `apps/web/src/components/base/RInput.vue`
- `apps/web/src/components/base/RSelect.vue`
- `apps/web/src/components/layout/Masthead.vue`
- `apps/web/src/components/profile/AvatarCropModal.vue`
- `apps/web/src/components/workbench/CrossProjectImportModal.vue`
- `apps/web/src/components/workbench/ExternalLibraryModal.vue`
- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `apps/web/src/components/workbench/IconSpecimenGrid.vue`
- `apps/web/src/components/workbench/ImportSvgModal.vue`
- `apps/web/src/components/workbench/ai-workspace.css`
- `apps/web/src/components/workbench/inspector-optical.ts`（新增）
- `apps/web/src/components/workbench/inspector-optical.test.ts`（新增）
- `apps/web/src/utils/avatar-crop.ts`
- `apps/web/src/utils/avatar-crop.test.ts`
- `apps/web/src/views/AdminView.vue`
- `apps/web/src/views/HomeGalleryView.vue`
- `apps/web/src/views/ProfileView.vue`
- `apps/web/src/views/ProjectUsageView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `docs/milestones/05-planning/logs/develop/2026-12-24-jiuzhang-song-rina-m5-development.md`

### 检查结果

- 类型检查与构建：执行 `packages/{shared,svg-engine,font-compiler}`、`apps/server` 的 `tsc`，`apps/web` 的 `vue-tsc --noEmit` 与 `vite build apps/web`，全部通过（exit 0；前端产物 `index-BQ5nhkdo.js` 为 `1,137.82 kB`，gzip `407.29 kB`）。注：沿用本地工作区二进制直接执行，等效覆盖 `pnpm typecheck && pnpm build`。
- E2E 测试：未执行（按协作规则由测试角色负责）。

### 自检结果

- 受影响单元测试：执行 `./node_modules/.bin/vitest run packages/shared/src/auth.test.ts packages/shared/src/transform.test.ts apps/web/src/components/base apps/web/src/components/workbench/inspector-optical.test.ts apps/web/src/components/workbench/import-modals-state.test.ts apps/web/src/components/workbench/ai-selection.test.ts apps/web/src/components/workbench/ai-canvas.test.ts apps/web/src/components/workbench/project-source.test.ts apps/web/src/components/workbench/selection.test.ts apps/web/src/components/admin/model-tests.test.ts apps/web/src/components/home/magnetic-mark.test.ts apps/web/src/stores/theme.test.ts apps/web/src/stores/toast.test.ts apps/web/src/stores/basket.test.ts apps/web/src/utils/avatar-crop.test.ts apps/web/src/utils/site-backup.test.ts apps/web/src/utils/backup.test.ts`，18 个测试文件共 76 项用例全部通过（耗时 212ms）。
- 范围与契约核对：仅修第五期第 1 轮测试报告中的缺陷（D-M5-01 至 D-M5-10），未引入任何第六期新功能；无对外接口契约变化（`docs/接口契约.md` 无需修改）；工作区中产品、设计与测试角色未提交文件保持原状未触碰；本次仅精确暂存并提交本步前端缺陷修复、新增/更新单测与开发日志，未执行 `git push`。


## 2026-12-24 20:04 完成第五期剩余交付项（36px 控件统一、平台/个人中心/版本展示优化与 Google SVG 滤镜兼容）

- 分支：master
- 状态：待验证｜已完成第五期剩余 8 项交付（全站基础控件统一 36px 集中管理、平台管理去重标题、成员列表真实头像、头像成功提示精简、访问令牌字段更名「名称」与安全复制方案升级、版本管理数量展示优化、Google 图标 SVG 滤镜与 `xlink:href` 安全校验兼容、四项导入弹窗布局复核与收口），未引入第六期新功能；完成受影响范围 22 文件 / 171 用例单测、类型检查与生产构建自检并本地提交｜正式第 3 轮增量复验与 E2E 断言同步待测试角色执行｜测试角色接手执行第 3 轮复验

### 过程

1. **全站基础控件统一 `36px` 高并集中管理（M05-UI-01）**：
   - 将 `apps/web/src/assets/tokens.css` 中的集中高度令牌 `--ctrl-h` 调整为 `36px`，移除移动端 `860px` 下的 `44px` 覆写，使桌面与移动端基础控件高度由单一令牌集中驱动。
   - 统一 `apps/web/src/assets/base.css` 中的 `.btn`、`.btn-sm`、`.btn-block`、`.btn-icon`、`.btn-icon.btn-sm`、`.input`、`.select`、`.seg-filter`、`.search-box`，以及 `RSelect.vue`（含 `.is-sm`）、`RInput.vue`（`.input-reveal-btn` 适配 36px 内嵌 `28×28`）、`RModal.vue`（`.modal-close-btn`）、`Masthead.vue`（`.mast-icon-btn`、`.mast-basket-btn`、`.mast-account`）均消费 `var(--ctrl-h)`。
   - 清理 `HomeGalleryView.vue`、`ProjectUsageView.vue`、`ProjectWorkbenchView.vue`、`IconInspectorPanel.vue`、`SelectionDock.vue`、`IconBasketDrawer.vue`、`InlineBatchCopyBar.vue`、`ai-workspace.css` 中的局部 `30px/32px/40px/44px` 高度覆写。
   - **测试交接提示**：原 `tests/e2e/m5-planning.spec.ts` 第 569 行仍按旧规范断言 `.inspect-actions .btn` 高度为 `44px`，现依 `M05-UI-01` 已统一为 `36px`，请测试角色在第 3 轮复验中同步调整该断言。
2. **去掉平台管理重复标题**：
   - 移除 `AdminView.vue` `.pane-head` 与 `AdminAiConfigPanel.vue` 中与左侧导航栏重复的 `<h2>` 标题，保留简洁单行功能说明（`.pane-desc`）及右侧操作区，减少首屏冗余层级。
3. **成员列表显示实际头像并保留昵称与登录账号**：
   - 在 `apps/web/src/utils/avatar-crop.ts` 抽出公共 `resolveAvatarUrl(avatarPath, version)` 并由 `stores/auth.ts` 与 `AdminView.vue` 复用（补齐单测）。
   - 在 `AdminView.vue` 桌面表格与移动端卡片的成员身份列统一展示真实头像（当前登录人即时联动 `auth.avatarUrl`，图片缺失或加载失败时通过 `failedAvatarIds` 自动降级首字头像，刷新列表时重置失败集合），同时完整保留显示昵称与 `@username` 登录账号。
4. **头像成功提示精简**：
   - 将 `ProfileView.vue` 头像上传成功提示精简为 `'头像已更新'`，移除多余字节数后缀。
5. **访问令牌「备注名」改为「名称」并评估/落地安全复制方案**：
   - 将 `ProfileView.vue` 创建访问令牌的字段标签与校验提示中的「备注名」统一更名为「名称」，并在一次性明文令牌弹窗中增加复制成功反馈态、确认「我已保存」后彻底清空 `createdTokenInfo` / `manualCopyText` / `manualCopyTitle` 内存引用。
   - 升级 `apps/web/src/utils/clipboard.ts`（新增 `clipboard.test.ts`）与 `ManualCopyModal.vue`：
     - **安全复制方案评估与落地**：在安全上下文（HTTPS / localhost）优先调用现代异步 `navigator.clipboard.writeText`（无需写入 DOM）；在私有化内网 HTTP 非安全上下文自动降级为瞬时离屏只读 `<textarea readonly autocomplete="off" spellcheck="false" aria-hidden="true">` 配合 `document.execCommand('copy')`，并在 `finally` 中立即清空 `value = ''`、移除 DOM 节点并还原原焦点与选区，避免凭证残留于 DOM 或输入法历史；若浏览器策略阻断写入，则返回 `false` 并打开 `ManualCopyModal`（已加固 `autocomplete="off"`、`autocapitalize="off"`、`autocorrect="off"`、`spellcheck="false"` 及 `Esc` 关闭）由用户手动复制。
6. **优化版本管理数量展示**：
   - `ProjectWorkbenchView.vue` 将子标签计数升级为等宽胶囊 `.subtab-count`，以 `Math.max(releases.length, project.releaseCount)` 避免未加载全量时显示不准，并向 `WorkbenchVersionsPanel.vue` 透传 `:total-count`。
   - `WorkbenchVersionsPanel.vue` 新增左侧版本列表总数徽标 `.rail-count`、详情区 `共 X 枚图标（字体 Y · 纯 SVG Z）` 结构化拆分统计，以及分页加载态准确展示 `已加载 X / 共 Y 枚`（全量加载时展示 `共 Y 枚`）。
7. **排查并修复 Google 图标同步时 SVG 滤镜安全校验兼容问题**：
   - 根因定位：① `packages/svg-engine/src/sanitize.ts` 白名单未收录纯图形 SVG 滤镜元素（`<filter>` 及 `fe*`），且 `href`/`xlink:href` 仅放行 `<use>` 未覆盖 `<linearGradient>`/`<radialGradient>` 内部 `#id` 引用；② Iconify 图标 `body` 含 `xlink:href` 属性但 `sync-service.ts` 包装 `<svg>` 时未声明 `xmlns:xlink="http://www.w3.org/1999/xlink"`，导致 `@xmldom/xmldom` 解析报错。
   - 修复措施：在 `sanitize.ts` 白名单加入 25 个纯图形滤镜元素（`filter`、`feBlend`、`feColorMatrix`、`feComponentTransfer`、`feFuncR/G/B/A`、`feComposite`、`feConvolveMatrix`、`feDiffuseLighting`、`feDisplacementMap`、`feDistantLight`、`feDropShadow`、`feFlood`、`feGaussianBlur`、`feMerge`、`feMergeNode`、`feMorphology`、`feOffset`、`fePointLight`、`feSpecularLighting`、`feSpotLight`、`feTile`、`feTurbulence`）并计入 `HIDDEN_CONTAINERS`，**明确继续拒绝 `<feImage>`** 以阻断外部资源加载与 SSRF/XSS 风险；放行渐变元素内部 `#id` 引用；在 `DOMParser` 前统一注入缺失的 `xmlns:xlink` 声明并在 `sync-service.ts` `buildRawSvg()` 中显式输出 `xmlns:xlink`；在 `packages/svg-engine/src/color.ts` 单色转换时过滤 `<filter>` 定义与 `filter` 属性。补齐 `sanitize.test.ts`、`color.test.ts` 与 `sync-service.test.ts` 单元测试。
8. **复核并收口四项导入弹窗布局**：
   - 逐一核对 `ImportSvgModal.vue`、`ExternalLibraryModal.vue`、`CrossProjectImportModal.vue`、`CustomLibraryModal.vue`：为 `CustomLibraryModal.vue` 文件选择框补齐拖拽上传与悬停/拖入反馈样式以对齐全站上传控件规范；为 `ExternalLibraryModal.vue` 与 `ImportSvgModal.vue` 窄屏操作条和目标分组栏补充弹性折行与 `36px` 控件对齐样式，避免窄屏挤压错位。

### 改动文件

- `packages/svg-engine/src/sanitize.ts`
- `packages/svg-engine/src/sanitize.test.ts`
- `packages/svg-engine/src/color.ts`
- `packages/svg-engine/src/color.test.ts`
- `apps/server/src/modules/sources/sync-service.ts`
- `apps/server/src/modules/sources/sync-service.test.ts`
- `apps/web/src/assets/tokens.css`
- `apps/web/src/assets/base.css`
- `apps/web/src/components/admin/AdminAiConfigPanel.vue`
- `apps/web/src/components/base/ManualCopyModal.vue`
- `apps/web/src/components/base/RInput.vue`
- `apps/web/src/components/base/RModal.vue`
- `apps/web/src/components/base/RSelect.vue`
- `apps/web/src/components/layout/Masthead.vue`
- `apps/web/src/components/workbench/CustomLibraryModal.vue`
- `apps/web/src/components/workbench/ExternalLibraryModal.vue`
- `apps/web/src/components/workbench/IconBasketDrawer.vue`
- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `apps/web/src/components/workbench/ImportSvgModal.vue`
- `apps/web/src/components/workbench/InlineBatchCopyBar.vue`
- `apps/web/src/components/workbench/SelectionDock.vue`
- `apps/web/src/components/workbench/WorkbenchVersionsPanel.vue`
- `apps/web/src/components/workbench/ai-workspace.css`
- `apps/web/src/stores/auth.ts`
- `apps/web/src/utils/avatar-crop.ts`
- `apps/web/src/utils/avatar-crop.test.ts`
- `apps/web/src/utils/clipboard.ts`
- `apps/web/src/utils/clipboard.test.ts`（新增）
- `apps/web/src/views/AdminView.vue`
- `apps/web/src/views/HomeGalleryView.vue`
- `apps/web/src/views/ProfileView.vue`
- `apps/web/src/views/ProjectUsageView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `docs/milestones/05-planning/logs/develop/2026-12-24-jiuzhang-song-rina-m5-development.md`

### 检查结果

- 类型检查与构建：执行 `packages/{shared,svg-engine,font-compiler}`、`apps/server` 的 `tsc`，`apps/web` 的 `vue-tsc --noEmit` 与 `vite build apps/web`，全部通过（exit 0；前端产物 `index-BtcxrWz_.js` 为 `1,140.91 kB`，gzip `407.78 kB`）。
- E2E 测试：未执行（按协作规则由测试角色负责）。

### 自检结果

- 受影响单元测试：执行 `./node_modules/.bin/vitest run packages/svg-engine/src apps/server/src/modules/sources/sync-service.test.ts apps/server/src/modules/sources/custom-source.test.ts apps/server/src/modules/users/users.test.ts apps/server/src/modules/tokens apps/web/src/utils/clipboard.test.ts apps/web/src/utils/avatar-crop.test.ts apps/web/src/stores/auth.test.ts apps/web/src/stores/theme.test.ts apps/web/src/stores/toast.test.ts apps/web/src/stores/basket.test.ts apps/web/src/components/base apps/web/src/components/workbench/inspector-optical.test.ts apps/web/src/components/workbench/import-modals-state.test.ts apps/web/src/components/workbench/project-source.test.ts apps/web/src/components/workbench/selection.test.ts apps/web/src/components/admin/model-tests.test.ts`，22 个测试文件共 171 项用例全部通过（耗时 1.84s）。
- 范围与契约核对：仅涵盖第五期剩余交付项，未纳入任何第六期新功能；无对外接口契约变更（`docs/接口契约.md` 无需修改）；工作区中产品与设计角色未提交文件保持原状未触碰；本次仅精确暂存并提交本步 34 个开发与测试文件及开发日志，未执行 `git push`。


## 2026-12-24 20:21 修复第 3 轮测试检出缺陷 D-M5-12（叠层弹窗按 Esc 仅由最顶层处理）

- 分支：master
- 状态：待验证｜已修复第 3 轮重要缺陷 D-M5-12（维护全局弹窗层级栈，仅最顶层弹窗响应或阻断 `Escape`，同步多弹窗 `body.no-scroll` 生命周期），完成受影响范围 5 文件 / 21 用例单测、类型检查与前端构建自检并本地提交｜待测试角色执行第 4 轮快速复验（重跑 `R3-03` 完整链路及叠层弹窗 `Esc` 检查），另 D-M5-13 保持待产品/设计确认不擅自改动｜测试角色接手执行第 4 轮复验

### 过程

1. **根因确认（D-M5-12）**：`RModal.vue` 与 `ManualCopyModal.vue` 各自在 `window` 捕获阶段注册 `keydown` 监听；当 `:closable="false"` 的 `RModal`（如「只读访问令牌已创建」）先打开、其上再叠放 `ManualCopyModal` 时，底层 `RModal` 先触发并无条件执行 `preventDefault()` + `stopPropagation()`，吞掉了本应关闭上层 `ManualCopyModal` 的 `Escape` 按键。
2. **集中弹窗层级栈修复**：
   - 在 `apps/web/src/components/base/escape-guard.ts` 新增 LIFO 弹窗栈管理（`pushModalLayer`、`removeModalLayer`、`clearModalLayers`、`getModalStackSize`、`handleModalStackEscape`），由单一捕获阶段 `keydown` 监听统一调度，并按栈非空状态同步 `document.body.classList.toggle('no-scroll', modalStack.length > 0)`，避免关闭上层弹窗误清底层滚动锁定。
   - `handleModalStackEscape` 先经 `shouldCloseOverlayOnEscape(event, 'modal', root)` 放行上层下拉菜单、浮层或重连对话框，再仅针对栈顶弹窗处理：若栈顶 `closable()` 为 `true`，消费 `Escape` 并关闭栈顶弹窗（保留底层弹窗）；若栈顶 `closable()` 为 `false`，消费并阻断 `Escape` 不下传。
   - 将 `RModal.vue` 与 `ManualCopyModal.vue` 统一接入 `pushModalLayer` / `removeModalLayer`（卸载自动出栈），并为 `ManualCopyModal.vue` 补齐 `aria-modal="true"`。
3. **单元测试补齐**：在 `apps/web/src/components/base/escape-guard.test.ts` 新增 3 项栈行为单测，覆盖 `closable=false` 底层弹窗叠放可关闭弹窗（首按 `Esc` 仅关上层、次按 `Esc` 底层阻断）、双可关闭弹窗逐层关闭，以及上层下拉/重连对话框不被底层 `closable=false` 弹窗吞键。
4. **范围边界**：第 3 轮登记的 `D-M5-13`（`/home` Hero 主搜索框与 `AiStudio` 紧凑微按钮是否豁免 `36px`）属「待产品/设计确认」事项，按协作规则本步不擅自变更，保留待产品与设计拍板。

### 改动文件

- `apps/web/src/components/base/escape-guard.ts`
- `apps/web/src/components/base/escape-guard.test.ts`
- `apps/web/src/components/base/RModal.vue`
- `apps/web/src/components/base/ManualCopyModal.vue`
- `docs/milestones/05-planning/logs/develop/2026-12-24-jiuzhang-song-rina-m5-development.md`

### 检查结果

- 类型检查与构建：执行 `./apps/web/node_modules/.bin/vue-tsc -p apps/web/tsconfig.json --noEmit && ./apps/web/node_modules/.bin/vite build apps/web`，全部通过（exit 0；前端产物 `index-DigU4yy0.js` 为 `1,141.11 kB`，gzip `407.96 kB`）。
- E2E 测试：未执行（按协作规则由测试角色负责）。

### 自检结果

- 受影响单元测试：执行 `./node_modules/.bin/vitest run apps/web/src/components/base apps/web/src/utils/clipboard.test.ts apps/web/src/components/workbench/import-modals-state.test.ts apps/web/src/stores/basket.test.ts`，5 个测试文件共 21 项用例全部通过（耗时 114ms；其中 `escape-guard.test.ts` 10/10 通过）。
- 范围与契约核对：仅修复第 3 轮重要缺陷 D-M5-12，未改动测试、产品、设计未提交文件，无对外接口契约变化，未引入第六期新功能；仅精确暂存并提交本步 5 个文件，未执行 `git push`。


## 2026-12-24 20:46 统一全站浮动消息通知（Toast）从右下角弹出并动态避让底部工具栏

- 分支：master
- 状态：待验证｜已修复全站浮动消息通知在 AI 工作区与弹窗场景跳至顶部的问题，统一固定从右下角弹出，并在存在底部工具栏时按实际几何位置适当上移避让；完成受影响范围 5 文件 / 24 用例单测、类型检查与前端构建自检并本地提交｜待测试角色复验普通页面、多选底栏、图标篮、AI 工作区与弹窗下的 Toast 右下角位置与避让效果｜测试角色接手复验

### 过程

1. **移除顶部定位规则并修正选择器**：
   - 在 `apps/web/src/assets/base.css` 移除 `body:has(.ai-studio-active)`（原 `top: 80px`）与 `body:has(.modal-mask)`（桌面 `top: 16px` / 移动端 `top: calc(12px + safe-area)`）的顶部定位覆写，全站 `.toast-stack` 始终保持 `top: auto`、`right: 20px`（窄屏左右 `12px`）、右下角弹出。
   - 同步修正原 `body:has(.basket-drawer-open)` / `body:has(.ai-studio-active)` 误把 `body` 自身类当作后代匹配的问题，改为 `body.basket-drawer-open` / `body:has(.basket-drawer)` 与 `body.ai-studio-active` 作为 CSS 基线避让值，并补充平滑 `bottom` 过渡（减弱动效下关闭）。
2. **动态几何避让底部工具栏**：
   - 新增纯函数工具 `apps/web/src/components/base/toast-position.ts` 与单元测试 `apps/web/src/components/base/toast-position.test.ts`：
     - 弹窗打开时仅检测最顶层 `.modal-mask` 内的 `.modal-foot`；无弹窗时检测 `.selection-dock.dock`、`.basket-drawer .basket-foot`、`.drawer .drawer-foot` 以及 AI 工作区底部工具栏（桌面端 `.studio .samples` / `.pick-tools` / `.bottom`，移动端 `≤760px` 固定底栏 `.studio .composer`）；
     - 仅当底部工具栏与右下角通知区域在水平与垂直方向均存在交叠时，将 `bottom` 上移至工具栏顶边上方 `12px`（并设 `40%` 视口高度上限，保证通知始终留在右下区域而不跑向顶部）；若不交叠（如桌面居中矮弹窗或左侧输入栏），保持默认 `bottom: 20px`。
   - 在 `apps/web/src/components/base/RToast.vue` 接入动态避让：仅在有可见通知时监听窗口尺寸、视口滚动、入场动画结束与 DOM 变更（过滤通知自身变更避免重复触发），通知清空或卸载时立即释放全部监听与定时器。

### 改动文件

- `apps/web/src/assets/base.css`
- `apps/web/src/components/base/RToast.vue`
- `apps/web/src/components/base/toast-position.ts`（新增）
- `apps/web/src/components/base/toast-position.test.ts`（新增）
- `docs/milestones/05-planning/logs/develop/2026-12-24-jiuzhang-song-rina-m5-development.md`

### 检查结果

- 类型检查与构建：执行 `./apps/web/node_modules/.bin/vue-tsc -p apps/web/tsconfig.json --noEmit && ./apps/web/node_modules/.bin/vite build apps/web`，全部通过（exit 0；前端产物 `index-C5wtiepB.js` 为 `1,143.84 kB`，gzip `409.49 kB`）。
- E2E 测试：未执行（按协作规则由测试角色负责）。

### 自检结果

- 受影响单元测试：执行 `./node_modules/.bin/vitest run apps/web/src/components/base apps/web/src/stores/toast.test.ts apps/web/src/stores/basket.test.ts`，5 个测试文件共 24 项用例全部通过（耗时 109ms；其中新增 `toast-position.test.ts` 8/8 通过）。
- 范围与契约核对：仅处理 M5 浮动消息通知位置统一与底部工具栏避让，未触碰测试、产品、设计未提交文件，无对外接口契约变化，未引入第六期新功能；仅精确暂存并提交本步 5 个文件，未执行 `git push`。

## 2026-12-24 22:03 同步开发基线并归档第五期

- 分支：master
- 状态：Jove 有条件签收，按第五轮测试报告归档。第六期未启动开发。

### 改动文件

更新 docs/README.md、docs/架构设计.md、docs/接口契约.md、docs/develop/数据模型与存储.md、本期 README.md、docs/milestones/README.md 和本日志。

### 检查结果

核对第五轮右下角通知与底栏避让复验结果，保留旧脚本维护、特殊尺寸确认、外部环境补测和 AI 实时截图。无决策记录文件待清理。主索引保留原有设计入口改动，由归档提交单独隔离。

### 自检结果

对照会话表与服务、头像大小常量、控件令牌、通知定位实现检查开发基线，核对状态与日期，检查文档差异。纯文档收尾，未执行测试，未发布。
