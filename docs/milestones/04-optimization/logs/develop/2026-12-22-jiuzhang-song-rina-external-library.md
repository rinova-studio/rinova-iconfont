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
