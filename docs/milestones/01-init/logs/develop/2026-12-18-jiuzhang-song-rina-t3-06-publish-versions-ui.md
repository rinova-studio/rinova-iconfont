# T3-06 前端三步发布向导与版本交付历史页

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T3-06
- 跳过环节：产品、设计（沿用已定稿的「草稿与版本发布」、设计规范 §3.1/§4、`rinova-foundry-web.html` 版本页与发布弹窗原型，以及 T3-03 已落地的「发布与版本历史」接口契约）

## 2026-12-18 01:34 实现发布向导弹窗、版本交付历史页与工作台/顶栏入口

- 分支：master
- 状态：已完成｜扩展前端发布 API 客户端并补充单测；新增三步发布向导弹窗（变更检查、失效引用强制二次确认、发布结果与 ZIP 下载）与共享变更明细组件；新增 `/projects/:projectId/versions` 版本交付历史页并接管 `/versions` 入口页；工作台主动作区新增 PUBLISH 入口并展示最新版本/草稿状态；Masthead「版本交付」链接按项目上下文跳转；补充发布工具函数单测｜待办：测试角色执行新增单测与 M3 E2E 验收；T3-07 归档/删除/备份 UI；下一负责人：测试（或开发 T3-07）

### 过程

- API 客户端（`apps/web/src/api/projects.ts`）：
  - 新增 `previewRelease(projectId)`（POST `/api/projects/:id/releases/preview`）、`publishRelease(projectId, input)`（POST `/releases`）、`listReleases(projectId)`（GET `/releases`）、`getRelease(projectId, releaseId, {q,page,pageSize})`（GET `/releases/:releaseId`，`q` 去空白，省略空参数）、`downloadReleaseZip(projectId, releaseId)`（GET `/download`，复用 `apiDownload` 返回 blob/filename）、`exportReleaseSvgs(projectId, releaseId, selection, variant='adjusted')`（POST `/svg-export`，复用 `apiDownload` POST JSON 返回 blob/filename）。
- 发布纯函数与单测（`apps/web/src/utils/release.ts`、`release.test.ts`、`utils/preview.ts`）：
  - `validatePublishVersionInput` 复用共享 `validateReleaseVersion` 并叠加预览返回的推荐版本冲突提示；`getPublishBlockers` 输出空草稿/无变更禁止发布原因；`mapPublishError` 将 `DRAFT_CHANGED`、`VERSION_ALREADY_EXISTS`、`VALIDATION_ERROR`、`PROJECT_ARCHIVED`、`PROJECT_PUBLISHING`、`EMPTY_RELEASE`、`NO_RELEASE_CHANGES`、`BREAKING_REFERENCES_CONFIRMATION_REQUIRED`、`RELEASE_COMPILE_FAILED`（解析 `details.failures` 的 `iconId/slug/reason`）等映射为统一错误信息。
  - 新增变更类别描述（含旧/新 Class、Unicode、图形变换、配置值）、修改人/时间格式化、失效引用类型标签、ZIP 交付包目录树生成（区分含字体图标与全部仅 SVG）、版本图标引用（字体图标输出 `<i class="baseClass className"></i>` 与 Unicode，仅 SVG 输出 `svg/<slug>.svg`）、文件大小与变更摘要；`utils/preview.ts` 新增 `getReleaseIconPreview` 复用字体/图形预览规则。
- 共享变更明细组件（`apps/web/src/components/workbench/ReleaseChangesPanel.vue`）：
  - 按新增、替换、图形调整、英文标识变更、属性修改、用途变化、删除分类展示图标差异，逐项保留最后修改人与时间、原/新引用、旧/新图形预览；单独展示配置变更（旧/新值）；`showBreaking` 时展示失效引用清单（类型、原因、建议、原 Class / Unicode 失效标记、新引用与新旧图形）。
- 三步发布向导弹窗（`apps/web/src/components/workbench/PublishWizardModal.vue`）：
  - 打开即调用 `previewRelease`，展示草稿修订号、最新版本发布人/时间与图标统计（字体/仅 SVG 数量），自动填入推荐版本号（可手改，实时校验非空/格式/推荐冲突），展示发布人（当前登录成员，只读）、选填更新说明（计长与 1000 字上限提示）及完整变更明细；无图标或与最新版无差异时给出禁止发布原因并禁用提交。
  - 存在失效引用时第 1 步显示危险摘要并进入第 2 步；第 2 步完整列出失效引用，必须勾选「我已核对失效引用清单，确认继续发布 …」后确认按钮才可点击，支持上一步返回；无失效引用时第 1 步可直接确认发布。
  - 提交携带 `expectedDraftRevision`、`version`、`notes`、`confirmedBreaking`；成功进入第 3 步展示版本号、发布人、时间、图标统计、字体格式、ZIP 文件名与更新说明，提供下载版本 ZIP（保存文件）与「前往版本交付页 →」。取消/ESC/遮罩关闭不写入任何数据；提交/下载中阻止关闭。
  - 错误处理：`DRAFT_CHANGED` 自动重新调用 preview、回到第 1 步、清空勾选确认并提示「草稿已变化，已重新生成变更明细，请重新核对后再发布」；`VERSION_ALREADY_EXISTS` 回到第 1 步在版本号输入框提示并保留弹窗可修改；`400 VALIDATION_ERROR` 映射版本字段或通用错误；`403 PROJECT_ARCHIVED`、`409 PROJECT_PUBLISHING`、`409 EMPTY_RELEASE`、`409 NO_RELEASE_CHANGES`、`409 BREAKING_REFERENCES_CONFIRMATION_REQUIRED` 保持在弹窗内提示/重新同步预览；`422 RELEASE_COMPILE_FAILED` 展示 `details.failures` 的 `slug/iconId/reason` 列表并提供「重新检查草稿」。
- 版本交付历史页与路由（`apps/web/src/views/VersionsView.vue`、`router/index.ts`、`Masthead.vue`）：
  - 新增路由 `/projects/:projectId/versions`（name `project-versions`）；`/versions` 复用同一视图作为入口页，加载共享项目列表并引导进入项目版本页（加载/空/错误重试态）。Masthead「版本交付」文案不变，在项目工作台/项目版本页上下文中跳转到当前项目版本页，并同时高亮 `versions` 与 `project-versions`。
  - 版本页头部展示项目名、标识、状态、草稿修订号、最新发布信息、返回工作台与「发布新版本 →」按钮（已归档/发布中禁用并展示原因横幅，归档仍只读可下载/复制/导出）；无版本时展示空态与发布引导。
  - 版本列表按后端返回顺序展示版本号、图标数、字体图标数、仅 SVG 数、发布人、发布时间、字体格式与 ZIP 大小，更新说明与变更明细分区展示，提供 DOWNLOAD ZIP（保存为 `<slug>-<version>.zip`）；点击版本选中并加载详情。
  - 版本详情展示更新说明、版本统计、变更明细（图标/配置/失效引用，保留修改人/时间）、ZIP 交付包目录结构预览与完整 ZIP 下载；版本内图标支持搜索（标识/名称/关键词/Unicode，防抖调用 `getRelease` 带 `q/page/pageSize`）与分页，每个字体图标显示 HTML Class 与 Unicode 引用代码并支持一键复制，仅 SVG 图标显示 `svg/<slug>.svg` 引用并说明不提供字体引用；支持精确勾选、选中本页与全选当前搜索结果（补集模式，带搜索筛选），在弹窗中选择调整后/原始 SVG 后调用 `exportReleaseSvgs` 下载 ZIP（toast 标注版本号与图形版本）；归档项目保持只读可用。
  - 从版本页或工作台发布成功后刷新项目与版本列表并选中新版本。
- 工作台联动（`apps/web/src/views/ProjectWorkbenchView.vue`）：
  - 主动作区新增 `PUBLISH` 按钮打开发布向导，归档/发布中禁用并显示 `ARCHIVED · 只读，不可发布` / `发布中 · 暂不可重复发布` 说明；打开前再次校验状态并以 toast 提示原因。
  - 加载项目后读取版本列表在 Kicker 展示最新版本号与草稿修订号；发布成功后 `store.refreshAll` 刷新项目/分组/图标并刷新最新版本；未改动既有导入、抽屉、多选、分组、字体配置与批量操作交互，M1 E2E 选择器保持兼容。
- 单元测试（仅编写，未执行）：
  - 扩展 `apps/web/src/api/projects.test.ts`：覆盖 preview/publish/list 的路径方法载荷、getRelease 查询参数拼接与空参数省略、版本 ZIP 下载文件名、版本 SVG 导出的 ids/complement 载荷与默认 variant。
  - 新增 `apps/web/src/utils/release.test.ts`：覆盖版本号校验与推荐冲突、禁止发布原因、发布错误映射（含草稿漂移修订号与编译失败列表）、变更描述/配置值/修改人格式化、失效引用类型、文件大小、ZIP 目录树（字体与仅 SVG）、引用代码生成、变更摘要与版本图标预览。
  - 未修改后端、共享包与 `接口契约.md`；未执行任何单元测试或 E2E。

### 开发检查

- `pnpm --filter @rinova/web exec vue-tsc -p tsconfig.json --noEmit`：通过。
- `pnpm --filter @rinova/web build`：通过（vue-tsc + vite build）。
- `pnpm build`：`@rinova/web` 构建通过；工作区构建在 `@rinova/server` 失败，原因来自工作区中并行未提交的 `apps/server/src/modules/sources/online-adapters.ts` 引用尚未导出的 `IconLibrarySourceKind`/`IconSourceItem`/`SourceFetchIconsResponse`/`SourceIconItem` 等（非本次 T3-06 改动文件），本次未修改后端与共享包。
- 未执行任何单元测试或 E2E（`pnpm test`、`vitest`、Playwright 由测试角色执行）。

### 契约补充建议与遗留

- 接口契约建议：`ReleaseSummary`/版本列表不含变更摘要字段，版本列表页未选中版本时无法展示各版变更概览（当前选中后加载详情展示）；如需列表级概览可在 `GET /releases` 补充 `changeCounts`。
- 接口契约建议：`POST /releases/preview` 只提供差异与图标统计，不含草稿全部图标清单；产品文档中「分别列出参与字体生成和仅 SVG 图标」目前以统计数量呈现，若需逐项预览可扩展预览响应或前端复用图标分页接口。
- 接口契约建议：`GET /releases/:releaseId` 搜索/分页每次返回完整 release 详情，数据略冗余；版本 ZIP 下载响应头 `X-Content-SHA256` 未被 `apiDownload` 暴露，如需前端展示校验值可扩展下载返回头。
- 遗留：未在全局 Masthead 增加 `PUBLISH V{n}` 顶栏按钮（发布入口位于工作台主动作区与版本页头部，避免无项目上下文时维护重复弹窗状态）；若设计验收要求顶栏常驻发布按钮，可在布局层引入共享发布弹窗状态。
- 遗留：未做发布向导内的字体图标实际字体对照预览（产品文档“预览发布内容”），当前展示差异新旧图形与统计；待测试/产品确认是否需要补充分步预览。

### 改动文件

- `apps/web/src/api/projects.ts`
- `apps/web/src/api/projects.test.ts`
- `apps/web/src/utils/preview.ts`
- `apps/web/src/utils/release.ts`
- `apps/web/src/utils/release.test.ts`
- `apps/web/src/components/workbench/ReleaseChangesPanel.vue`
- `apps/web/src/components/workbench/PublishWizardModal.vue`
- `apps/web/src/views/VersionsView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `apps/web/src/components/layout/Masthead.vue`
- `apps/web/src/router/index.ts`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t3-06-publish-versions-ui.md`
