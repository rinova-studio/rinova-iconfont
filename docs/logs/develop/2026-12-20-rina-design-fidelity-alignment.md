# 前端高保真设计稿全量对齐

- 角色：开发
- 人员：Rina
- 里程碑：无（基于已归档 `03-workspace-usability` 终稿与设计规范执行全站高保真对齐）
- 跳过环节：产品、设计（依据既有终稿 `docs/milestones/03-workspace-usability/design/工作区终稿.html`、`设计系统.md`、`组件设计规范.md` 及 10 张界面 SVG 执行纯前端还原）

## 2026-12-20 08:04 全站视觉与交互高保真对齐完成

- 分支：master
- 状态：已完成｜`pnpm typecheck` 与 `pnpm build` 全量 6 个子包通过，原生表单控件扫描 0 命中｜无阻塞｜交接给测试角色执行单测、E2E 回归与视觉走查（注意部分 E2E 文案/选择器已按终稿规范更新，见下文交接提示）

### 过程

1. **全局设计系统、外壳、指针波纹与基础组件**
   - 补齐 `apps/web/index.html` 与 `apps/web/src/stores/theme.ts` 同步防 FOUC 主题/反色类挂载（同步至 `documentElement` 与 `body`）。
   - 重写 `tokens.css` / `base.css`：全站 `0px` 直角、`14px/1.55` 基准字号、`--pad: clamp(16px, 3vw, 32px)`、深色模式实色强调按钮文字 `var(--bg)`、独立 `.btn-danger-solid`（`#b72633`/`#ffffff`）、`.ai-band` 同心弧线紫带、`.wave-surface` 指针原点波纹（离场 `transition: none` 零闪烁重置 + 成功态绿色 `.ack`）、`.specimen-surface-dark`（`#19212f`）、`32×32px` `.avatar-sm`。
   - 新增 `useSlidingTabBar.ts`（`3px` FLIP 滑动指示条，AI 标签紫色、兼容 `prefers-reduced-motion`）与 `unsaved-guard.ts`（全局未保存守卫注册器，令顶栏图标篮/个人中心也受守卫保护）。
   - 重构 `Masthead.vue`（平铺触发器、图标篮始终显示数字角标含 `0`、`外观` 4 项非模态 `220px` 菜单含 3 套色板与夜间模式 `aria-pressed`/`✓`、关闭恢复焦点）、`BrandLogo.vue`（26×26 贴边几何）、`AppIcon.vue`（新增 `theme` 半圆对比度图标）、`NearPopover.vue`（外部聚焦/滚动自动关闭）、`escape-guard.ts`（纳入 `.near-popover`）、`ManualCopyModal.vue`（新增「重试」按钮与失败提示）、`AppLayout.vue`（修正低矮视口媒体查询条件）。
2. **首页品牌动效与项目广场**
   - 1:1 移植 `HomeBrandStage.vue`（`《聚焦成形 · 完整字标版》`：`viewBox="0 0 480 240"`、`FILM_DURATION = 12400ms`、20 枚背景网格图标、R=44 光学放大镜 `2.15×` 裁剪放大、5 部件钢笔笔尖→Rinova R 变形与 8 锚点牵引轨、`[R] inova Iconfont` 完整字标、3 波次退场离散，复用缓存 DOM 引用且支持切后台暂停与 `prefers-reduced-motion`）。
   - 重构 `HomeGalleryView.vue`：全幅 `1.4fr : 1fr` 贴边 Hero + 12px 点阵 + 底部三栏细线统计条；吸顶搜索与 3 栏滑动指示条（`全部`/`使用中`/`已归档`）；3 列共享细线卡片墙（空尾格不画虚边框）、兄弟 `.card-enter` 铺底按钮、7 槽命中预览条与底栏 `36px` 平铺 `ZIP` 按钮。
3. **首页使用页、标本墙、检查器与接入指南**
   - 升级 `SvgGlyph.vue` 支持 `rotate` 属性；重构 `IconSpecimenGrid.vue`（修正 `scale` 默认值 100、132px 单元格/68px 舞台/34px 字形、仅字体图标显示底部「复制类名」、多选态右上角 `20×20px` 强调色勾选徽标、触控端常驻操作区、NearPopover 红色实底删除确认）。
   - 重构 `IconInspectorPanel.vue`（`clamp(356px, 32vw, 480px)`、24×24 光学网格+方框+内切圆舞台、四轴光学滑杆含 `60–130%` 缩放 / `-4..4px` 偏移 / `0/90/180/270°` 旋转、16/20/24/32px 阶梯条、语境预览、分项复制代码块、吸底保存栏）。
   - 重构 `InstallGuideDrawer.vue`（`500px` 宽、真实目录/格式/样例图标代码与 32px 核对效果区）与 `ProjectUsageView.vue`（贴边标本墙、色块浅/深底开关、`trimScope` 筛选联动、`Escape` 滚位补偿与焦点回位）。
4. **批量复制条与宽抽屉图标篮**
   - 重构 `InlineBatchCopyBar.vue`（顶部 `2px` 强调线双行 Dock、三态全选与 `aria-live`、独立目标项目搜索+可写下拉、防抖实时预检与仅冲突项展开、复制成功后自动清勾选并展示绿色「查看目标草稿 →」）。
   - 重构 `IconBasketDrawer.vue`（`min(900px, 98vw)` 宽抽屉、多列卡片网格、自动排除所选图标来源项目、实时预检与成功后自动移出）。
5. **项目列表、工作台、内联创作、版本管理与项目设置**
   - 重构 `ProjectsView.vue`（全幅吸顶工具栏、`全部/使用中/已归档` 滑动条、`导入项目备份`、5 列细线连续行含 `01/02` 序号、最多 5 枚无框 22px 缩略图、36px 平铺 `设置` 与文本 `更多`、`版本管理` 菜单项）。
   - 重构 `ProjectWorkbenchView.vue`（两行分离头：第 1 行面包屑+项目切换器+情境动作，草稿态「添加图标」回归普通描边按钮、创作态仅留「返回图标草稿」；第 2 行全宽 3 页签滑动条；注册全局未保存守卫 + `onBeforeRouteLeave` + `beforeunload` 覆盖所有离开路径并在保存失败时展示「重试并继续」；支持 `?openCreator=ai` 返回直达；接入 `rotate` 保存与 `trimScope`）。
   - 重构 `InlineCreatorView.vue`（左侧垂直轨道 `#rail` + 右侧 `#bench` 与紫色 `.ai-band` 顶带；4 候选卡 58px 主图+16/24/32px 同步预览；24×24 画布 `setPointerCapture`/0.25px 方向键/统一历史栈/AI 局部重绘「修改前/修改后」并排对比与「接受修改/取消修改」；编辑态新增显示名、四轴滑杆与「另存为新图标」；SVG 真实拖拽；外部库筛选与内联自定义图库 URL/JSON/ZIP；待入库清单补充历史标识复用标记）。
   - 重构 `WorkbenchVersionsPanel.vue`（`历史版本 N`、`46px` 强调色大版本号与渐变头、可点击复制+绿色 `.ack` 快照瓦片）与 `WorkbenchSettingsPanel.vue`（直角 `0px` 未保存标记、4 栏改为「基础信息 / 字体编译与样式配置 / 备份与归档管理 / 危险操作」）。
6. **平台管理、AI 配置与个人资料页**
   - 重构 `AdminView.vue`（全幅 4 页签滑动条、去除 `✦ ✦` 重复星标、5 列成员表含 `已启用/已停用` 与创建时间、备份页调整顺序并去重标题且加刷新按钮、离线同步补状态标签并修复重试调用 `toggleOfflineSync()`）。
   - 重构 `AdminSiteBackupPanel.vue`（消除双重标题）、`AdminAiConfigPanel.vue`（顶部紫色 `.ai-band` + 始终可见的返回按钮 + 紫色数据最小化隐私提示）与 `ProfileView.vue`（去除巨幅装饰头，统一精简顶栏）。

### 交接测试提示

- 本次严格对齐终稿文案与结构，以下 E2E 断言/选择器可能需要测试角色核对并同步更新：
  - 顶栏外观菜单改为 4 项非模态列表（3 色板 + 夜间模式，使用 `aria-pressed` 与 `✓`）；图标篮按钮始终渲染数量角标（空时为 `0`）。
  - 项目列表筛选标签对齐终稿为 `全部` / `使用中` / `已归档`，按钮文案为 `导入项目备份`、`更多`（文本触发器）。
  - 工作台头按钮文案为 `发布版本`、`添加图标`（普通描边按钮）、`多选` / `退出多选`；多选勾选徽标位于标本卡右上角；内联创作采用左侧垂直轨道 `#rail` 并在顶栏右侧提供 `返回图标草稿`。
  - 平台管理成员表状态标签为 `已启用` / `已停用`，AI 配置页签去除了重复字面 `✦`。

### 改动文件

- `apps/web/index.html`
- `apps/web/src/assets/tokens.css`
- `apps/web/src/assets/base.css`
- `apps/web/src/composables/useSlidingTabBar.ts`（新增）
- `apps/web/src/utils/unsaved-guard.ts`（新增）
- `apps/web/src/stores/theme.ts`
- `apps/web/src/components/SvgGlyph.vue`
- `apps/web/src/components/base/AppIcon.vue`
- `apps/web/src/components/base/BrandLogo.vue`
- `apps/web/src/components/base/ManualCopyModal.vue`
- `apps/web/src/components/base/NearPopover.vue`
- `apps/web/src/components/base/escape-guard.ts`
- `apps/web/src/components/layout/AppLayout.vue`
- `apps/web/src/components/layout/Masthead.vue`
- `apps/web/src/components/home/HomeBrandStage.vue`
- `apps/web/src/views/HomeGalleryView.vue`
- `apps/web/src/views/ProjectUsageView.vue`
- `apps/web/src/components/workbench/IconSpecimenGrid.vue`
- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `apps/web/src/components/workbench/InstallGuideDrawer.vue`
- `apps/web/src/components/workbench/InlineBatchCopyBar.vue`
- `apps/web/src/components/workbench/IconBasketDrawer.vue`
- `apps/web/src/views/ProjectsView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `apps/web/src/components/workbench/InlineCreatorView.vue`
- `apps/web/src/components/workbench/WorkbenchVersionsPanel.vue`
- `apps/web/src/components/workbench/WorkbenchSettingsPanel.vue`
- `apps/web/src/views/AdminView.vue`
- `apps/web/src/components/admin/AdminSiteBackupPanel.vue`
- `apps/web/src/components/admin/AdminAiConfigPanel.vue`
- `apps/web/src/views/ProfileView.vue`
- `docs/logs/develop/2026-12-20-rina-design-fidelity-alignment.md`

## 2026-12-20 10:01 修复工作台初始化 TDZ 报错与滑动指示条重挂载监听

- 分支：master
- 状态：已完成｜`pnpm typecheck` 与 `pnpm build` 全量通过｜无阻塞｜交接给测试角色继续回归

### 过程

- 排查 `ProjectWorkbenchView.vue` 进入工作台时抛出 `ReferenceError: Cannot access 'settingsDirty' before initialization`：`activeTabKey` 声明在 `settingsDirty` 与 `creatorOpen` 之前，导致 `useSlidingTabBar` 内部 `watch(activeKey, ...)` 同步求值触发 TDZ。
- 将 `wbTabsRef`、`activeTabKey`、`useSlidingTabBar` 移至 `settingsDirty` 与 `creatorOpen` 声明之后，并在 `activeTabKey` 中纳入 `creatorOpen` 状态变化；同时在 `useSlidingTabBar.ts` 中增加 `watch(containerRef, ...)`，确保内联创作返回草稿后页签栏重新挂载时指示条与 `ResizeObserver` 正常恢复同步。
- 核对全站所有 `useSlidingTabBar` 调用点（`HomeGalleryView`、`ProjectsView`、`ProjectWorkbenchView`、`AdminView`），确认无其余 TDZ 问题。

### 改动文件

- `apps/web/src/views/ProjectWorkbenchView.vue`
- `apps/web/src/composables/useSlidingTabBar.ts`
- `docs/logs/develop/2026-12-20-rina-design-fidelity-alignment.md`
