# 外部图标库直接加入与首页卡片

- 角色：开发
- 人员：Rina
- 里程碑：04-optimization
- 关联：01–03

## 2026-12-22 23:30 接入真实浏览和草稿写入

- 分支：3fe2198（detached HEAD）
- 状态：开发完成，交测试独立验收。

### 过程

Jove 已批准按正式视觉稿恢复开发。首页卡片预览和间隙透传整卡入口，ZIP 独立。已启用库按来源轮转读取，空查询浏览快照或在线集合，失败来源单独重试。主网格只渲染视口附近的行，目录和库内预览自动追加。跨库选择直接分批提交当前草稿，冲突不覆盖，结果未知时暂停重试。沿用其他导入流程。

### 改动文件

- apps/server/src/modules/sources/iconify-preview.ts
- apps/server/src/modules/sources/local-fts.test.ts
- apps/server/src/modules/sources/local-fts.ts
- apps/server/src/modules/sources/online-adapters.ts
- apps/server/src/modules/sources/search-service.ts
- apps/server/src/modules/sources/search.test.ts
- apps/web/src/components/workbench/IconifyCatalog.vue
- apps/web/src/components/workbench/InlineCreatorView.vue
- apps/web/src/utils/sources.test.ts
- apps/web/src/views/HomeGalleryView.vue
- apps/web/src/views/ProjectWorkbenchView.vue
- docs/接口契约.md
- packages/shared/src/sources.ts
- apps/web/src/components/workbench/StreamEnd.vue
- apps/web/src/components/workbench/external-import.ts
- 本日志

### 检查结果

pnpm typecheck、pnpm build 和 git diff --check 通过。增量单测覆盖 sources 的 search、local-fts、admin-service，icons 的 imports-batch，前端 utils/sources、api/sources 和 iconify-catalog，7 文件共 85 项通过。初次新增断言误判 3D 的既有标识分词，修正预期后重跑通过。构建有大分块提示，单测有 Fastify 弃用提示。

### 自检结果

已核对接口契约、选中与写入范围、未启用库过滤和其他导入样式隔离。自定义 URL 的空查询依赖上游。未执行 E2E 或真人观察。待测试核验首页独立下载、桌面窄屏高度与滚动、真实在线及离线数据、跨库选择和停用、权限与失败恢复、草稿持久化、首次使用及其他导入回归。

## 2026-12-22 23:50 开发环境空关键词浏览报错

- 分支：f7288a0（detached HEAD）
- 状态：开发修复完成，交测试在新启动的开发进程复核启用图库、默认浏览和连续滚动。当前运行服务和真实数据未操作。

### 过程

跳过 产品 / 设计：恢复已批准的空关键词浏览契约，不改界面。原仓库共享源码接受空串，运行时包入口仍解析到要求至少一个字符的旧 dist。开发启动器此前仅监听后端源码，更新共享契约后可能继续使用旧校验。Vitest 默认别名直接指向源码，原有测试无法发现该差异。两个开发启动入口改用专用 tsconfig 解析共享源码，联合启动器同时监听共享源码。生产构建入口和参数规则不变。已快进保留并行设计文档。

### 改动文件

- scripts/dev.mjs
- apps/server/package.json
- apps/server/tsconfig.dev.json
- packages/shared/src/sources.test.ts
- 本日志

### 检查结果

隔离 Fastify 注入真实路由，以内存桩替代检索存储。相同来源、limit 48、start 0 或 48，旧包空查询均返回 400，详情指向 query，home 返回 200。开发源码配置下两组空查询及 home 返回 200，负偏移、空来源 ID 和 limit 101 保持 400。共享校验、服务端来源搜索、前端来源 API 及工具增量单测 4 文件 43 项通过。node --check scripts/dev.mjs、pnpm typecheck、pnpm build、git diff --check 通过。

### 自检结果

已核对开发模块解析路径。未重启原服务、未读写真实业务数据、未执行 E2E。当前旧进程需要重新启动开发命令才会加载修复。此次未变更接口契约、管理界面或批量设计。

## 2026-12-23 00:00 管理与新增图标库分离

- 角色：开发，Rina，04-optimization，9fd3ee0（detached HEAD）。
- 08 已开发。管理列表使用已有接口，管理员可停用及重新启用，普通成员只读已启用库。新增目录排除已加入库，保留自定义导入。停用不删除数据，按原接口取消团队默认选择。只保留顶部返回草稿入口。
- 改动集中在 apps/web/src/components/workbench 下的 InlineCreatorView.vue、JoinedLibraries.vue、IconifyCatalog.vue、iconify-catalog.ts 和 iconify-catalog.test.ts。
- 检查与自检结果见[本步开发记录](2026-12-23-jiuzhang-song-rina-workbench-feedback.md)。交独立测试复核管理员和成员视角、停用后选择清理、重新启用及新增目录。

## 2026-12-23 00:32 按需预览、中文检索和项目筛选

Rina · 开发 · detached b7e238f · 待独立测试

IconifyCatalog、CatalogSamples、preview-pool 按可见附近卡片加载，同请求合并，离开移除等待任务，并发 3，成功缓存 5 分钟、最多 96 条及 400 万 SVG 字符，失败按卡重试。隔离模拟 36 库、每次 40 ms、每次附近 6 库。首开、滚动、重开旧版各 12 次，新版 6、6、0 次，前六项数据就绪从 284、283、286 ms 降至 83、83、不到 1 ms。非实网耗时。模拟第九条同时冷请求可触发本地 429，上游 429 被包装为 502，超时 504。用户现场具体原因缺响应体。

InlineCreatorView、ProjectWorkbenchView、library-query 按库扩展中文词，保留本地原文，复用共享映射，按来源去重。购物车匹配 cart、trolley、basket，设置匹配 settings、setting、gear、cog。未覆盖词可能退回拼音。快照或目录取总数，未知隐藏。按当前项目来源筛选，管理用弹窗。

增量单测含同义词、来源键、缓存合并及失败重试等 14 文件 100 项通过，pnpm typecheck、pnpm build、git diff --check 通过。未改接口。待测真实失败响应、弱网滚动、单库与全部、加入前后筛选及管理弹窗。

## 2026-12-23 00:37 已加入视图与范围回归

开发 · Rina · detached bae6887 · 04-optimization · 待独立测试

InlineCreatorView、library-query 及单测覆盖切换到已加入后再提交保留选择，空词立即补入符合库范围的成功项。模拟 ep、lucide 启用及 hidden 停用，购物车匹配两库 shopping-cart，设置匹配 setting、settings，首页匹配 house、home，查找与搜索匹配 search，依据本地同义词及名称包含关系。停用库、未知词无结果。样本不代表在线库实时数据。

相关增量单测 14 文件 101 项、pnpm typecheck、pnpm build、git diff --check 通过。前次 36 库模拟每阶段均无失败或阶段内重复，重开原先重复首批 12 次，现缓存命中 0 请求。待独立测试补实网数据、实际可见耗时及失败响应。未运行 E2E。

## 2026-12-23 00:44 加入状态与搜索框同排

开发 · Rina · master · 04-optimization · 待独立复核

按 Jove 实测反馈直接调整 InlineCreatorView.vue 的外部图库工具栏。状态下拉按内容宽度居左，搜索框填满剩余空间，两者整体随来源标签换行，窄屏保持同排。仅局部样式与容器变动，未改共享组件、筛选逻辑、接口或后端。

library-query 增量单测 4 项、前端类型检查、Vite 隔离目录构建和 git diff --check 通过。已有打包分块大小提示。自检核对作用域、收缩规则和提交范围，未执行 E2E，待独立测试复核窄屏和多库标签换行。

## 2026-12-23 00:52 QA04-02 管理弹窗关闭保留选择

开发 · Rina · master · 04-optimization · 待独立复验

只读对照测试报告与 m4-opt.spec.ts。RModal 捕获 Esc 时关闭弹窗，冒泡至 SelectionDock 时遮罩可能已卸载，选择条再次响应。RModal.vue 和 escape-guard.ts 在通知关闭前调用 preventDefault，复用既有层级判断，避免底层再次处理同一事件。弹窗外新按键保持原行为。

escape-guard.test.ts 新增同一按键、后续独立按键和上层菜单、重连保护用例。增量单测 escape-guard、selection、library-query 共 3 文件 12 项，前端类型检查、Vite 隔离构建、git diff --check 均通过，仍有分块体积提示。只改前端与日志，未改测试材料、未执行 E2E。交测试在 1512 和 390 复跑 R3-08，复核跨层 Esc、筛选和滚动保留、停库清理。

## 2026-12-23 01:03 外部图库选图工具栏右对齐

开发 · Rina · master · 04-optimization · 待独立复核

按 Jove 最新反馈调整 InlineCreatorView.vue。选图态移除独立标题，左侧仅图库 Tab。加入状态、搜索、管理图标库、新增图标库按顺序紧凑靠右，搜索最大 248px。放不下时控件整组先换行靠右，整行仍不足才按筛选搜索和按钮组换行。保留顶部返回、目录及自定义图库导航、可访问名称、禁用和权限判断。

library-query、iconify-catalog、selection、escape-guard 增量单测 4 文件 16 项通过。前端类型检查、Vite 隔离构建、git diff --check 通过。核对构建 CSS 的自动起始边距、右对齐及搜索宽度上限，存在原有打包分块提示。未运行 E2E，待独立复核桌面、多库换行、极窄屏及弹窗关闭。

## 2026-12-23 01:05 选图内容区铺满可用宽度

开发 · Rina · master · 04-optimization · 待独立复核

按 Jove 反馈仅调整 InlineCreatorView.vue 外部图库选图态。移除工具栏与网格外围边框、额外左右内边距和常驻滚动条预留，保留工具栏分隔线和图标间分隔。按虚拟网格列数去除最右列外侧线，允许轨道和卡片收缩，限制横向溢出。保留右侧工具组、悬停、选中及键盘焦点反馈，新增图库页保持原布局。

library-query、iconify-catalog、selection 增量单测 3 文件 9 项通过。前端类型检查、隔离 Vite 构建及 git diff --check 通过，仍有分块大小提示。核对生成 CSS 的局部覆盖范围与工具组右对齐。未执行 E2E，待独立复核桌面和窄屏边缘、长名称、滚动及交互状态。

## 2026-12-23 01:07 工具栏两侧对齐相邻栏

开发 · Rina · master · 04-optimization · 待独立复核

按 Jove 实看反馈，仅调整 InlineCreatorView.vue 中 .ext-tools 的左右内边距，与相邻 .creator-rail 一致，桌面使用 var(--pad)，宽度不超过 655px 时每侧 10px。网格无外框铺满和控件整组靠右保持不变。

library-query 4 项单测、前端类型检查、隔离 Vite 构建和 git diff --check 通过。核对编译样式，网格外层仍为零内边距，工具组保留自动起始边距。已有分块大小提示。未执行 E2E，待独立复核实际桌面与窄屏对齐。
