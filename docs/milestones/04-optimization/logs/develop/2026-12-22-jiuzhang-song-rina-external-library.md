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
