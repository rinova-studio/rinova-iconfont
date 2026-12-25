# 05 外部图库改版

- 角色：开发
- 人员：Rina
- 里程碑：06-planning
- 关联：第六期需求文档 05 外部图库改版（验收条件 1–7）
- 跳过环节：产品（验收条件 1–7 已完整记录于本期需求文档第 05 项）；设计（复用现有弹窗、36px 控件体系与瑞士铸造厂令牌，按验收条件直接改造布局与交互）

## 2026-12-25 19:34 完成外部图库改版与原色透明背景预览修复

- 分支：master
- 状态：待验证｜已完成验收条件 1–7 实现并补充单测，类型检查、构建与受影响单测自检通过｜尚未执行真实浏览器视觉与端到端回归，按要求正式测试后续统一安排｜测试：按第六期第 05 项 7 条验收条件核验桌面与窄屏布局、双组搜索与直接添加、官方页面入口、Google `advanced-agent-modeling` 原色透明预览及独立自定义图库入口

### 过程

1. **SVG 原色与透明背景预览修复**（验收条件 7）：
   - 在 `ExternalLibraryModal.vue` 中为图标网格 `SvgGlyph` 开启 `preserve-color`，确保外部图库多色图标（如 Google `advanced-agent-modeling` 的三种蓝色）保留原色与透明背景，不再被默认单色预览覆写。
   - 重构 `apps/web/src/utils/svg.ts` 的 `prepareSvgForPreview` 为按标签栈追踪父级 `<svg>` / `<g>` 继承状态的实现：正确继承 `fill="none"` 与描边，识别 `transparent`、`rgba(...,0)`、`#0000`、`#00000000`、`fill-opacity="0"`、`opacity="0"` 及内联 `style="fill:none"`，跳过 `<defs>` / `<mask>` / `<clipPath>` / `<filter>` 内部图形，彻底避免覆盖全画布的透明路径被填实为黑色方块；同时在 `prepareOriginalSvgForPreview` 中先将根节点 `style` 里的 `fill`/`stroke`/`fill-rule` 提升为属性再应用视口样式。未改动 `packages/svg-engine/src/sanitize.ts`，安全过滤规则保持原样。
2. **双组统一搜索、直接添加与官方页面地址解析**（验收条件 1、2、3、6）：
   - 新增 `apps/web/src/components/workbench/external-library-state.ts`：`partitionExternalLibraries` 统一按图库名称/前缀过滤上方「已同步图库」与下方「未同步在线图库」（不匹配图标名与内部 `iconify:` 编码前缀），并实时去重确保添加成功后从未同步组移至已同步组、两组仅出现一次。
   - 新增 `isReliableLibraryOfficialUrl` / `resolveReliableLibraryOfficialUrl`：仅从来源真实元数据读取候选地址，拒绝同名品牌/泛框架官网根路径（如 `google.com`、`cloud.google.com/`、`apple.com`、`microsoft.com`、`ant.design/` 等）、GitHub 裸组织/用户主页、社交主页及许可链接；无可靠地址时返回 `null` 并隐藏入口，切换图库时由 `computed` 同步更新，不沿用旧链接也不拼凑猜测地址。
   - 重写 `ExternalLibraryModal.vue`：移除 `IconifyCatalog` / `CatalogSamples` 依赖及弹窗内「新增在线图库」「自定义图库」按钮与引导提示，打开/搜索/滚动均不预加载任何图标样例；未同步行仅展示图库名称和右侧「添加」按钮；在 `ProjectWorkbenchView.vue` 中移除 `@open-custom-library` 监听，保留弹窗外独立「自定义图库」入口。
3. **右侧单层滚动对齐与底部操作布局**（验收条件 4、5）：
   - 在 `RModal.vue` 新增可选 `bodyScroll="none"` 属性锁定弹窗体高度与 `overflow: hidden`，消除弹窗外层与右侧容器额外垂直滚动条，仅图标列表区 `.source-grid-scroll` 纵向滚动、工具栏固定可见。
   - 统一右侧标题、工具栏与图标列表左侧内边距（`--ext-pane-pad: 16px`，窄屏 `12px`），首列图标与工具栏左对齐。
   - 底部操作区调整为「分组选择 → 新建 → 取消 → 加入当前项目」依次紧凑单行排列，窄屏下分组选择与「新建」通过独立容器保持相邻换行，控件维持 36px 高度规范。不涉及后端接口契约变更。

### 改动文件

- `apps/web/src/utils/svg.ts`
- `apps/web/src/utils/svg.test.ts`
- `apps/web/src/components/base/RModal.vue`
- `apps/web/src/components/workbench/external-library-state.ts`
- `apps/web/src/components/workbench/external-library-state.test.ts`
- `apps/web/src/components/workbench/ExternalLibraryModal.vue`
- `apps/web/src/components/workbench/ExternalLibraryModal.test.ts`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `docs/milestones/06-planning/开发任务.md`
- `docs/milestones/06-planning/logs/develop/2026-12-25-jiuzhang-song-rina-external-library-redesign.md`

### 检查结果

- `pnpm typecheck`：全工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）。
- `pnpm build`：全工作区构建通过（Vite 既有前端主包 > 500 kB 提示）。

### 自检结果

- `pnpm test apps/web/src/utils/svg.test.ts apps/web/src/components/workbench/external-library-state.test.ts apps/web/src/components/workbench/ExternalLibraryModal.test.ts apps/web/src/components/workbench/iconify-catalog.test.ts apps/web/src/components/workbench/library-query.test.ts apps/web/src/components/workbench/import-modals-state.test.ts apps/web/src/utils/sources.test.ts`：通过 7 文件 49 项。
- 未执行 E2E 与真实浏览器验收；正式测试后续统一安排，工作区其他并行任务未提交文件保持原样未纳入提交。

## 2026-12-25 19:56 补充未同步图库按需预览、直接同步至本地与跨图库多选

- 分支：master
- 状态：待验证｜已完成第六期第 05 项验收条件 2、5、8 补充实现、接口契约同步与单测，类型检查、构建与受影响单测自检通过｜尚未执行真实浏览器与端到端回归，正式测试后续统一安排｜测试：按第六期第 05 项验收条件 2、5、8 核验点击未同步图库名按需预览不触发同步、「同步至本地」直连同步后移入已同步组、跨库保留多选及同名图标独立计数与仅入库已选项

### 过程

1. **后端成员侧直接同步本地快照接口**（验收条件 2）：
   - 在 `apps/server/src/modules/sources/repository.ts` 新增 `deleteSourceById`；在 `apps/server/src/modules/sources/admin-service.ts` 新增 `syncIconifySourceByPrefix(rawPrefix, syncService)`：校验前缀与 `offlineMode`（`503 SOURCE_OFFLINE_UNAVAILABLE`），按前缀维护并发同步锁（`409 SYNC_IN_PROGRESS`），拒绝已停用来源（`400 SOURCE_DISABLED`）；对首次接入的未同步图库先以 `enabled: false` 创建临时源记录并立即同步本地快照，成功后启用并对外暴露为已同步来源，若首次同步失败或抛出异常则自动清理临时记录，不留存「在线可用」中间态。
   - 在 `apps/server/src/modules/sources/routes.ts` 与 `apps/server/src/app.ts` 注册 `POST /api/sources/iconify/:prefix/sync`（已登录成员可用，注入 `syncService`），同步更新 `docs/接口契约.md`，并新增 `apps/server/src/modules/sources/member-sync.test.ts` 覆盖未接入库直连同步、首次失败清理、旧版已启用未同步库补同步以及停用/离线/未登录拦截。
2. **前端未同步按需预览、统一「同步至本地」与分组口径**（验收条件 2）：
   - 在 `apps/web/src/api/sources.ts` 新增 `sourcesApi.syncIconify(prefix)`。
   - 更新 `apps/web/src/components/workbench/external-library-state.ts`：新增 `isSyncedLibrarySource`（Iconify 来源仅当 `localSynced && activeSnapshotVer > 0` 才归入已同步组；本地 JSON/ZIP 与自定义源保留已同步），扩展 `partitionExternalLibraries` 同时收纳未接入目录项与旧版已启用但未同步本地快照的 Iconify 来源到未同步组并去重；补充 `buildPreviewSourceIcon` 与 `resolveReliableUnsyncedOfficialUrl`。
   - 更新 `ExternalLibraryModal.vue`：点击未同步图库名称（`ext-unsynced-preview-btn`）仅调用 `sourcesApi.previewIconify` 在右侧按需加载并预览图标，不触发添加或同步且仍保留在未同步组，右侧标题旁同步解析官方页面入口；未同步行右侧操作按钮统一为「同步至本地」（`ext-sync-library-btn`），点击调用 `sourcesApi.syncIconify`，同步成功后从未同步组移入已同步组（两组去重合计 1 条），不自动将整库图标加入当前项目。打开弹窗、搜索与滚动目录均不预加载样例。
3. **跨图库持久多选与同名图标独立计数**（验收条件 5、8）：
   - 在 `external-library-state.ts` 新增 `selectionKeyForIcon`（`${sourceCode}::${iconKey}`），确保不同图库的同名图标（如 `home`）各自独立选择、独立计数，且未同步库同步完成后同一图库已选项无缝沿用同一键。
   - 在 `ExternalLibraryModal.vue` 中切换任意已同步/未同步图库均保留 `multiSelect` 与 `pickedKeys` / `pickedByKey`，切回原图库继续显示已勾选态；底部统一汇总全部图库的已选计数（`ext-picked-summary`），点击「加入当前项目」仅将各库实际选中的图标批量入库，关闭弹窗时重置本次会话多选状态。

### 改动文件

- `apps/server/src/app.ts`
- `apps/server/src/modules/sources/repository.ts`
- `apps/server/src/modules/sources/admin-service.ts`
- `apps/server/src/modules/sources/routes.ts`
- `apps/server/src/modules/sources/member-sync.test.ts`
- `apps/web/src/api/sources.ts`
- `apps/web/src/components/workbench/external-library-state.ts`
- `apps/web/src/components/workbench/external-library-state.test.ts`
- `apps/web/src/components/workbench/ExternalLibraryModal.vue`
- `apps/web/src/components/workbench/ExternalLibraryModal.test.ts`
- `docs/接口契约.md`
- `docs/milestones/06-planning/logs/develop/2026-12-25-jiuzhang-song-rina-external-library-redesign.md`
- 注：`docs/milestones/06-planning/开发任务.md` 存在并行任务未提交改动，为避免混合改动本次未写入或暂存该文件。

### 检查结果

- `pnpm typecheck`：全工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）。
- `pnpm build`：全工作区构建通过（Vite 既有前端主包 > 500 kB 提示）。

### 自检结果

- `pnpm test apps/server/src/modules/sources/member-sync.test.ts apps/server/src/modules/sources/admin-service.test.ts apps/server/src/modules/sources/admin-routes.test.ts apps/server/src/modules/sources/sync-routes.test.ts apps/web/src/components/workbench/external-library-state.test.ts apps/web/src/components/workbench/ExternalLibraryModal.test.ts apps/web/src/views/ProjectWorkbenchView.test.ts apps/web/src/utils/svg.test.ts apps/web/src/components/workbench/iconify-catalog.test.ts apps/web/src/components/workbench/library-query.test.ts apps/web/src/components/workbench/import-modals-state.test.ts apps/web/src/utils/sources.test.ts`：通过 12 文件 89 项（其中外部图库相关 11 文件 87 项）。
- 未执行 E2E 与真实浏览器验收；正式测试后续统一安排，工作区无关未提交文档保持原样未纳入提交。

## 2026-12-25 22:23 第六期 QA06-04 第二轮修复

- 开发 Rina，master。跳过 产品 / 设计：恢复已有异常处理约定，无接口变化。同步本期开发任务.md。
- apps/web/src/components/workbench/ExternalLibraryModal.vue 在本地追加成功后清错，恢复 StreamEnd。ExternalLibraryModal.test.ts 补契约断言。临时提取实际加载函数模拟 start=60 失败，105 和 165 枚修前均残留错误，修后按游标加载顺序和数量一致。交测试复验 390px 重试按钮消失、120 滚动至 165、唯一性和首枚选择。未改变停用前选图行为。
- 两项合并自检通过，增量单测 7 文件 49 项（含未入库的临时分页模拟 2 项），前端 build 含类型检查通过，既有分块超过 500 kB 提示。未执行 E2E，未动测试角色及其他并发改动。
