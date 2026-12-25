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
