# 第五期全站详细设计交付总索引（可编辑矢量 SVG 套件）

- **状态**　整合设计交付。AI 创作仅从工作台独立按钮进入，添加菜单四项。产品与排期另行确认，未交开发。
- **基准依据**：[第五期需求文档](../../需求文档.md) · [新版功能与验收条件](../../product/新版功能与验收条件.md) · [最终整合 Demo](../final-demo/index.html) · [标准视觉稿](../final-demo/预览.html)
- **更新日期**：2026-12-24

## 一、交付文档导航

| 文档 | 内容范围 |
| --- | --- |
| [全站功能清单与设计索引](全站功能清单与设计索引.md) | 全站 42 项功能清单（F01–F42），每项功能精确映射到对应 SVG 图稿与交互说明章节 |
| [页面与模块交互说明](页面与模块交互说明.md) | 11 套全站页面（桌面 1440 / 手机 390&320 / 明暗模式）+ 6 大核心模块流程状态与异常恢复说明 |
| [复用组件与动效规范](复用组件与动效规范.md) | 6 组复用组件（尺寸间距、字体色值、全量交互态）+ 首页磁印与全站 9 类微动效触发条件、时长与减弱动效规范 |
| [第五期需求验收对照表](第五期需求验收对照表.md) | 逐项对照第五期需求与验收条件，明确已满足项、原型与正式产品差异/遗漏项及产品和排期事项 |

## 二、可编辑矢量 SVG 设计稿清单（共 26 张）

全部 SVG 均遵循「纯矢量可编辑」交付标准：**零 `<image>` 截图嵌入**、**所有文字保留为可编辑 `<text>` / `<tspan>` 节点**、**图形与控件按功能语义使用 `<g id="...">` 分组命名**，便于设计师二次微调与开发直接读取尺寸、色值和结构。

### A. 基础系统与动效规范（`system/` · 3 张）
1. [01-color-theme-and-brand-tokens.svg](system/01-color-theme-and-brand-tokens.svg) — 三套主题（雾蓝石青 / 陶土柔砂 / 鼠尾草玉）日夜 Token、AI 随主题色层、全点阵字标与 7 尺寸透明 Favicon
2. [02-typography-grid-and-layout-shell.svg](system/02-typography-grid-and-layout-shell.svg) — 字号与等宽数字体系、`100dvh` 壳层锁定与主区统一纵滚、响应式断点矩阵（1440 / 960 / 860 / 760 / 390 / 320）
3. [03-motion-and-microinteractions.svg](system/03-motion-and-microinteractions.svg) — 首页「磁印」时间轴（4s 拼装 / 32s 自转 / 悬停磁场 / 点击重播）与全站 9 类微动效参数总表

### B. 全站页面稿（`screens/` · 11 张，每张均覆盖桌面 1440 + 手机 390 + 夜间模式）
1. [01-auth-init-and-login.svg](screens/01-auth-init-and-login.svg) — 系统初始化与成员登录
2. [02-home-gallery.svg](screens/02-home-gallery.svg) — 首页（已发布图标库广场与磁印）
3. [03-published-library-and-inspect.svg](screens/03-published-library-and-inspect.svg) — 已发布图标库与无蒙层检视面板
4. [04-projects-list.svg](screens/04-projects-list.svg) — 项目管理共享总控列表
5. [05-workspace-drafts-and-batch.svg](screens/05-workspace-drafts-and-batch.svg) — 项目工作台：图标草稿、编辑检视与主动多选批量栏
6. [06-workspace-versions-and-settings.svg](screens/06-workspace-versions-and-settings.svg) — 项目工作台：版本管理与项目设置
7. [07-ai-creation-studio.svg](screens/07-ai-creation-studio.svg) — AI 创作工作区整页
8. [08-platform-admin-members-backup.svg](screens/08-platform-admin-members-backup.svg) — 平台管理：成员账号与备份恢复
9. [09-platform-admin-sync-ai.svg](screens/09-platform-admin-sync-ai.svg) — 平台管理：离线同步与 AI 服务配置
10. [10-profile-account-password-tokens.svg](screens/10-profile-account-password-tokens.svg) — 个人中心：个人资料、登录密码与访问令牌
11. [11-profile-login-devices.svg](screens/11-profile-login-devices.svg) — 个人中心：登录设备管理（第五期新增）

### C. 核心模块流程与异常恢复稿（`modules/` · 6 张）
1. [01-add-icons-entry-and-svg-import.svg](modules/01-add-icons-entry-and-svg-import.svg) — 添加图标四项菜单与导入 SVG 流程及异常恢复
2. [02-external-library-and-server-replica.svg](modules/02-external-library-and-server-replica.svg) — 外部图库选图弹窗与服务器副本同步状态机
3. [03-cross-project-and-custom-library.svg](modules/03-cross-project-and-custom-library.svg) — 跨项目导入与自定义图库三入口校验及异常恢复
4. [04-ai-studio-flow-and-recovery.svg](modules/04-ai-studio-flow-and-recovery.svg) — AI 创作全流程状态机、多轮续改与异常恢复
5. [05-icon-basket-and-copy-preflight.svg](modules/05-icon-basket-and-copy-preflight.svg) — 图标篮非模态抽屉与原地复制预检流程
6. [06-avatar-crop-and-device-session-flow.svg](modules/06-avatar-crop-and-device-session-flow.svg) — 头像本机裁剪压缩流程与登录设备定向退出状态机

### D. 复用组件规范稿（`components/` · 6 张）
1. [01-navigation-masthead-and-rails.svg](components/01-navigation-masthead-and-rails.svg) — 顶栏通栏、工作台次导航与侧边栏
2. [02-buttons-inputs-forms-and-validation.svg](components/02-buttons-inputs-forms-and-validation.svg) — 按钮六态、表单控件、校验态与添加服务商单列对齐
3. [03-icon-tile-hover-and-selection.svg](components/03-icon-tile-hover-and-selection.svg) — 连续共边图标单元格、悬停快捷操作与主动多选
4. [04-inspector-header-and-batch-dock.svg](components/04-inspector-header-and-batch-dock.svg) — 检视标题行十字对齐与离底批量操作栏
5. [05-popovers-drawers-modals-and-toasts.svg](components/05-popovers-drawers-modals-and-toasts.svg) — 非模态浮层、图标篮抽屉、单层弹窗与 Toast 通知
6. [06-tables-cards-tags-and-empty-states.svg](components/06-tables-cards-tags-and-empty-states.svg) — 数据表/移动端卡片切换、状态提示条、徽标与空态
