# T4-05 前端图标库与管理员图标源管理页

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T4-05（R05、R16、R17、R18）
- 跳过环节：产品、设计（沿用既有需求文档、接口契约与设计规范，无需求与视觉变更）

## 2026-12-18 01:50 实现 `/library` 多来源图标库页、`/admin` 图标源管理页签与前端单元测试

- 分支：master
- 状态：已完成｜新增成员侧 `/library`（来源范围与隐私告知、目标项目上下文、跨源搜索/筛选/加载更多/单源重试、预览弹窗、跨库购物车、fetch-icons + 导入提交管道）与管理员图标源管理页签（来源列表/启停/默认范围/改名、Iconify 目录浏览与按集启用、自定义在线 URL/本地 JSON/本地 ZIP 添加弹窗）；新增前端 API 层、纯逻辑工具与 3 个单测文件（仅编写未执行）；`vue-tsc --noEmit` 通过｜待办：测试角色执行 `apps/web` 新增单测与 E2E 验收；T5-04 补充同步控制与离线/维护横幅完善；T4-05 M4 单测/契约由测试/lead 整合｜下一负责人：测试

### 过程

- API 层：
  - `apps/web/src/api/client.ts` 新增 `apiUploadForm<T>(path, form)`，复用 `apiRequest`（FormData 不设置 JSON Content-Type、保持 `credentials: same-origin`、统一 `ApiError` 解析与 401 处理）。
  - 新增 `apps/web/src/api/sources.ts`：`sourcesApi` 封装成员侧 `GET /api/sources`、`GET/PUT /api/sources/my-scope`、`POST /api/sources/search`、`POST /api/sources/fetch-icons` 与管理员 `GET /api/admin/sources`、`GET /api/admin/sources/iconify/catalog?q=`、`POST /api/admin/sources/iconify/:prefix/enable`、`PATCH /api/admin/sources/:id`、`POST /api/admin/sources/custom-url`、`POST /api/admin/sources/local-json`（multipart 字段 `file`）、`POST /api/admin/sources/local-zip`（multipart 字段 `file`）；类型均从 `@rinova/shared` 导入，未重复定义共享模型。
- 纯逻辑与状态：
  - 新增 `apps/web/src/utils/sources.ts`：来源 kind 标签、本地/外部判定（本地 JSON/ZIP 与已同步 Iconify 零出网）、来源同步摘要、隐私告知 localStorage 读写与待确认外部源计算、个人搜索范围勾选/恢复默认/停用来源检测、搜索来源筛选计数、结果去重合并/单源替换/是否还有更多、`ApiError` 到界面错误种类映射、管理员自定义源 `details`（missingFields/issues/iconKey/file/missingFiles/entry/reason/svgCode/url/status/maxUploadMb 及数组校验错误）格式化、图标 key 转合法英文标识、来源元数据 `sourceMeta` 构建、fetch-icons 分组与 100 项分片、导入提交结果汇总/跳过原因与 `items.n.field` 校验错误解析。
  - 新增 `apps/web/src/stores/source-cart.ts`：Pinia 跨库购物车，按 `sourceId:iconKey` 去重，跨来源、跨搜索、跨来源筛选保留选择，支持加入/切换/移除/批量移除/清空。
- `/library` 多来源图标库（`apps/web/src/views/LibraryView.vue` 替换 `PlaceholderView` 路由；`ProjectWorkbenchView` 的 `ICONIFY LIBRARY` 入口改为携带 `?projectId=` 保留目标项目上下文）：
  - 顶部来源范围面板展示启用来源列表、团队默认/个人范围标签、本地零出网与外部在线数量及隐私边界说明；按来源勾选个人范围并 `PUT /api/sources/my-scope`，支持恢复团队默认范围；全停用时同时提示 `ALL_SELECTED_SOURCES_DISABLED`，搜索接口返回该错误码时展示错误卡片与恢复默认入口。
  - 首次向外部在线来源搜索前弹出隐私告知，列出将收到搜索词的外部来源，可确认并记住（localStorage 按来源 ID 记录）、取消，或仅按已选本地/已同步来源搜索；顶部始终可查看隐私说明。
  - 目标项目从 `GET /api/projects` 过滤未归档项目，优先使用路由 `?projectId=`、项目 store 当前项目或唯一可选项目，选择变化同步路由 query，供导入弹窗确认。
  - 跨来源搜索 `POST /api/sources/search`（`limit=24`、`start` 翻页）：结果卡片展示安全渲染 SVG 预览、名称/key、来源与图标集、许可外部链接（`target="_blank" rel="noopener noreferrer"`）与本地标记；支持按来源筛选（保留已选购物车）；单源失败以 `sourceErrors` 局部提示并支持“重试该源”（仅查询该源并替换其结果）与“全部重试”；结果为空区分无匹配、部分来源失败、全部来源失败，并提供向目标项目上传 SVG 入口与维护态/离线错误基础提示；支持加载更多（按来源 `resultCount >= limit` 判断）。
  - 放大预览弹窗展示大图、来源/图标集、原始标识、作者、许可链接、来源页面链接与本地标记，可直接加入/移出购物车。
  - 跨库购物车抽屉按来源分组展示已选图标，支持逐项移除、清空、选择目标项目；开始导入时调用 `POST /api/sources/fetch-icons`（按来源分组、每批最多 100 个 iconKey），失败项列出并可单独“重试拉取失败项”，拉取成功项进入导入确认。
  - 导入弹窗 `SourceImportModal.vue`：调用项目 `imports/analyze` 批量分析英文标识冲突/同批次重复/相同图形/历史标识复用/中文离线建议，可逐项编辑英文标识、显示名称、关键词并勾选覆盖/确认复用/允许相同图形；提交 `POST /api/projects/:id/imports/commit`（批量）并携带 `sourceMeta`（kind/sourceName/collectionName/author/license/licenseUrl/sourceUrl/originalId）；展示成功（新建/覆盖）、跳过、待导入与拉取失败数量，成功项从购物车移除，未导入项可修正后重试，提供“前往项目工作台”入口；统一处理 `VALIDATION_ERROR` 的 `items.n.field` 字段错误与服务端中文消息。
- `/admin` 图标源管理页签：
  - `AdminView.vue` 的 `sources` 页签替换原占位卡片为 `AdminSourcesPanel.vue`。
  - `AdminSourcesPanel.vue`：`GET /api/admin/sources` 列表（含停用来源）展示名称、kind 标签、code、作者/许可、启用/停用标签与团队默认标签，以及 localSynced/activeSnapshotVer/iconCount/上次同步状态的摘要占位；提供启用/停用（`PATCH { enabled }`，停用自动清除默认范围）、设为/移出团队默认（遵守需启用约束，停用来源按钮禁用并提示）、改名弹窗（≤80 校验，`PATCH { name }`）与刷新/错误重试。
  - Iconify 目录浏览：`GET /api/admin/sources/iconify/catalog?q=` 支持输入防抖 + 提交查询；展示 prefix/name/图标数/作者与许可链接/分类/已启用与已同步状态；`missingFields` 时禁用启用按钮并展示缺项；启用调用 `POST /api/admin/sources/iconify/:prefix/enable` 后更新条目与来源列表并提示；提供加载、空态（区分无匹配）、错误重试与离线 503 `SOURCE_OFFLINE_UNAVAILABLE` 专门提示。
  - 添加自定义源弹窗 `AddSourceModal.vue`：在线 URL（`customUrlSourceRequestSchema` 校验 + `POST /api/admin/sources/custom-url`）、本地 JSON（multipart 字段 `file`，`.json`）、本地 ZIP（multipart 字段 `file`，`.zip`）三入口；统一使用 `apiUploadForm`/`apiPost` 与 `ApiError`，失败展示后端中文消息与 `details` 列表（缺字段、校验问题、图标 key、文件、缺失文件、条目、阶段等），成功后刷新列表并 Toast 提示。
- 单元测试（仅编写，未执行）：
  - `apps/web/src/utils/sources.test.ts`：来源本地/外部判定、隐私确认存储与待确认来源、搜索范围勾选/恢复默认/停用检测、筛选与分页合并/单源替换、错误码映射、自定义源 details 格式化、slug/sourceMeta/keywords 建议、fetch 分组分片、导入结果汇总与校验错误解析。
  - `apps/web/src/api/sources.test.ts`：成员与管理员端点路径/方法/请求体、multipart 字段 `file` 与不设置 JSON Content-Type、统一 `ApiError`（含 `details`）解析。
  - `apps/web/src/stores/source-cart.test.ts`：跨源去重、切换/移除/批量移除/清空。

### 开发检查

- `pnpm --filter @rinova/web exec vue-tsc -p tsconfig.json --noEmit`：通过（无输出；包含新增 `.vue` 与 `.test.ts` 类型检查）。
- 未运行任何 vitest / pnpm test / Playwright / 构建；未执行 git add/commit/push。

### 改动文件

- `apps/web/src/api/client.ts`（新增 `apiUploadForm`）
- `apps/web/src/api/sources.ts`（新增）
- `apps/web/src/api/sources.test.ts`（新增）
- `apps/web/src/utils/sources.ts`（新增）
- `apps/web/src/utils/sources.test.ts`（新增）
- `apps/web/src/stores/source-cart.ts`（新增）
- `apps/web/src/stores/source-cart.test.ts`（新增）
- `apps/web/src/views/LibraryView.vue`（新增）
- `apps/web/src/components/library/SourcePreviewModal.vue`（新增）
- `apps/web/src/components/library/SourceCartDrawer.vue`（新增）
- `apps/web/src/components/library/SourceImportModal.vue`（新增）
- `apps/web/src/components/admin/AdminSourcesPanel.vue`（新增）
- `apps/web/src/components/admin/AddSourceModal.vue`（新增）
- `apps/web/src/router/index.ts`（`/library` 指向 `LibraryView`）
- `apps/web/src/views/AdminView.vue`（`sources` 页签接入 `AdminSourcesPanel`）
- `apps/web/src/views/ProjectWorkbenchView.vue`（图标库入口携带当前 `projectId` 查询参数）
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t4-05-library-admin-ui.md`

### 遗留与注意事项

- 契约核对：实现严格按 `packages/shared/src/sources.ts` 与 `source-admin-api.ts` 类型及后端实际响应对接；`/api/sources/search` 响应不含总数或 `hasMore` 字段，前端按任一来源 `sourceStatuses.resultCount >= limit` 推断是否可加载更多（与后端 start/limit 语义一致，无阻塞）；管理员目录响应 `authorName/authorUrl/licenseTitle/licenseSpdx/licenseUrl` 与共享类型及当前契约一致。
- 同步控制（手动同步、定时策略、同步状态详情与离线同步控制）按要求留作展示占位，待 T5-04 补充；成员侧离线/维护态目前通过接口错误映射给出基础提示。
- 测试角色需执行 `apps/web` 新增单测与 E2E 验收（本次开发未写 E2E、未执行任何测试）。
- 并行任务的未提交改动（后端备份/整站恢复、契约/测试用例文档等）未触碰；本任务只改 `apps/web` 下文件与本日志，未提交、未 push。

## 2026-12-18 01:51 测试角色增量验证

- 分支：master
- 状态：已完成｜全量单测 63 个测试文件 563 项全部通过（含本任务新增 `utils/sources.test.ts`、`api/sources.test.ts`、`stores/source-cart.test.ts`）；`vue-tsc` 类型检查通过｜下一负责人：T5-04 前端（同步/整站备份/离线横幅）
