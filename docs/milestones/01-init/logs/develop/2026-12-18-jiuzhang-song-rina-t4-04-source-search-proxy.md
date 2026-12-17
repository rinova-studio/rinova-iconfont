# T4-04 跨源并行检索代理、隐私隔离与来源导入

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T4-04
- 跳过环节：产品、设计（后端图标源搜索代理与导入来源信息实现，无需求与界面变化）

## 2026-12-18 01:38 实现成员侧图标源接口、在线适配器、隐私隔离与来源元数据导入

- 分支：master
- 状态：已完成｜新增 `IconifyOnlineAdapter`/`CustomUrlAdapter` 在线适配器、跨源并行检索与单源超时降级、`requested ∩ enabled` 严格范围过滤、个人搜索范围读写、离线模式零出网/在线源不可用、`fetch-icons` 按源拉取与 `imports/commit` `sourceMeta` 保存；新增共享来源类型导出与接口契约；补充 8 项服务/接口单测并通过｜待办：T4-03 管理员来源管理与 T5 同步接线由并行任务/lead 完成；T4-05 前端图标库页面；测试角色跑完整回归｜下一负责人：开发（T4-03/T5 接线与前端）或测试

### 过程

- 共享包与导入管线：
  - `packages/shared/src/sources.ts` 导出 `IconSourceItem`、`SourceIconItem`、`SourceSearchResponse`、`SourceFetchIconsResponse`、`UserSearchScopeResponse`、`IconifyCatalogItem`、`SourceSearchInput`/`SourceFetchIconsInput`/`UpdateSearchScopeInput` 及对应 Schema（已在 index 导出）。
  - `packages/shared/src/icons.ts` 新增 `importSourceMetaSchema`（kind 仅允许 `iconify/custom_url/local_json/local_zip`，必填 sourceName/originalId/license，可选 collectionName/author/licenseUrl/sourceUrl），`importCommitSchema`/`importBatchItemSchema` 支持可选 `sourceMeta`，经校验后原样保存到 `project_icons.source_meta_json`（优先于本地文件名推导）；保留 M1/T2 导入测试兼容。
- 在线适配器（`apps/server/src/modules/sources/online-adapters.ts`）：
  - `IconifyOnlineAdapter`：`GET {apiBase}/search?query&prefixes&limit&start` 仅发送白名单查询参数，再按结果 name 批量 `GET {apiBase}/{prefix}.json?icons=...`（支持 aliases/parent、自定义 width/height、body 组装 SVG 并调用 `sanitizeSvg` 安全净化）；`fetchIcons` 逐项缺失计入 `failures`（`SOURCE_ICON_NOT_FOUND`）并报告净化失败；`credentials: omit`、无 Cookie/业务数据；`OFFLINE_MODE` 与请求超时按 `SourceAdapterError` 降级。
  - `CustomUrlAdapter`：使用来源 `config.baseUrl/searchEndpoint/iconEndpoint`（支持 `{key}` 模板与 `?key=` 两种图标端点，修复模板被 URL 编码问题）；搜索仅发送 `query/limit/start`，支持数组/`icons`/`items` 响应、内联 SVG 或按 key 获取图标端点；所有 SVG 经 `sanitizeSvg`；离线/超时/格式错误映射为来源错误。
- 检索与成员接口（`search-service.ts` / `routes.ts`）：
  - `GET /api/sources` 返回启用来源列表与当前用户搜索范围；`GET/PUT /api/sources/my-scope` 读写个人范围（校验不存在/已停用来源分别返回 `SOURCE_NOT_FOUND`/`SOURCE_DISABLED`；支持恢复团队默认）。
  - `POST /api/sources/search`：请求来源 = 显式 `sourceIds` 或用户有效范围，与已启用来源取交集；最终为空返回 `400 ALL_SELECTED_SOURCES_DISABLED`（含 `requestedSourceIds/effectiveSourceIds/enabledSourceIds`）不自动扩大；对每个最终来源创建适配器（已同步 Iconify/local_json/local_zip 用 `LocalFtsAdapter` 离线 FTS；未同步 Iconify 用 `IconifyOnlineAdapter`；custom_url 用 `CustomUrlAdapter`），`Promise.allSettled` 并发隔离，返回平铺 `results`、`sourceErrors`、`sourceStatuses`；本地/已同步源零出站，离线模式在线源记录不可用不影响本地结果。
  - `POST /api/sources/fetch-icons`：启用来源按 key 拉取图标与来源元数据；缺失/失败逐项返回 `failures`，停用/不存在返回 `400 SOURCE_DISABLED`/`404 SOURCE_NOT_FOUND`。
  - 路由已注册到 `apps/server/src/app.ts`（与 T3-05 并行改动同文件，提交时按任务拆分）。
- 契约与测试：`接口契约.md` 新增「多来源图标库（成员侧）」章节（对象、5 个端点、错误码、隐私边界）、导入 `sourceMeta` 说明、共享导出与变更记录 T4-02/T4-04。新增 `apps/server/src/modules/sources/search.test.ts`：范围读写与启用校验、本地零出网检索、自定义 URL 白名单代理与失败隔离、Iconify 在线代理与全停用提示、离线模式与 fetch-icons、导入 sourceMeta 持久化、成员接口鉴权与路由集成。

### 开发检查

- `pnpm --filter @rinova/shared build`：通过。
- `pnpm --filter @rinova/server exec tsc --noEmit -p tsconfig.typecheck.json`：本任务文件类型通过（并行 T5 文件在校验当时存在未使用导入，随后由其负责人修复）。
- `pnpm exec vitest run apps/server/src/modules/sources`：4 文件 48 用例全部通过（含 T4-02 与 T4-04 新增测试）。
- `pnpm test`（集成运行当时）：46 文件 397 用例通过。

### 改动文件

- `packages/shared/src/sources.ts`
- `packages/shared/src/index.ts`
- `packages/shared/src/icons.ts`
- `apps/server/src/modules/icons/service.ts`
- `apps/server/src/modules/sources/online-adapters.ts`
- `apps/server/src/modules/sources/search-service.ts`
- `apps/server/src/modules/sources/routes.ts`
- `apps/server/src/modules/sources/search.test.ts`
- `apps/server/src/app.ts`（路由接线，与并行任务拆分提交）
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t4-04-source-search-proxy.md`
