# T2-07 前端批量导入、右侧制图抽屉与字体配置弹窗

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T2-07
- 跳过环节：无（沿用已定稿的需求、设计规范与 `rinova-foundry-web.html` 原型实现）

## 2026-12-18 01:21 实现前端批量导入、440px 制图抽屉与字体配置弹窗

- 分支：master
- 状态：已完成｜升级导入弹窗支持多文件拖拽/选择与批量分析、中文词典/拼音建议回填、多色提示、标识冲突并排对照与明确替换、相同图形与历史标识复用确认、逐项取消/移除与部分导入结果处理；新增 440px 右侧图标制图抽屉（调整后/字体 vs 原始 SVG 对比舞台、实时微调、指定/替换原图、单色预览与确认、用途切换、引用代码复制、调整后/原始 SVG 下载、删除确认、409 乐观锁对照与恢复）；新增字体生成配置弹窗（字段与路径/格式校验、实时 `@font-face` CSS 示例与保存）；扩展前端 API 客户端与工具函数并补充单测；`pnpm typecheck`、`pnpm build` 通过并完成浏览器手工冒烟｜待办：测试执行前端单测与 M1 E2E 回归；T2-08 跨分页批量操作条、批量确认/下载弹窗与 M2 E2E；下一负责人：测试（或由用户安排继续 T2-08）

### 过程

- API 客户端与工具（`apps/web/src`）：
  - `api/client.ts`：新增 `apiPut`、`apiDownload`（解析 `Content-Disposition` 文件名、统一错误信封与 401 处理）。
  - `api/projects.ts`：新增 `analyzeImportBatch`、`commitImportBatch`、`getIcon`、`updateIcon`、`replaceIcon`、`updateTransform`、`resetTransform`、`deleteIcon`、`previewMonochrome`、`confirmMonochrome`、`setIconMode`、`updateFontConfig`、`downloadIconSvg`。
  - `utils/svg.ts` / `components/SvgGlyph.vue`：新增 `prepareOriginalSvgForPreview` 与 `preserveColor` 属性，原色多色/渐变预览保留真实颜色，字体预览继续映射 `currentColor`。
  - `utils/preview.ts`：`applyTransformToSvgSource` 按共享 `composeTransformMatrix` 生成与后端一致的 `<g transform="matrix(...)">` 客户端预览；`getIconPreview`/`getDrawerPreview` 按字体/仅 SVG/原始视图选择基图与保留颜色策略；变换比较与摘要；`buildFontFaceCss` 按所选格式、规范化目录、Class 与示例 Unicode 生成实时 `@font-face`/Class CSS。
  - `utils/download.ts`：Blob 保存为本地文件。
  - `stores/specimen.ts`：新增 `setProject`、`applyIconUpdate`、`removeIcon`，供抽屉与字体配置更新后即时同步。
- 批量导入弹窗（`components/workbench/ImportSvgModal.vue`）：
  - 「上传单个/多个 SVG」支持多选文件与拖拽区域；「粘贴单枚 SVG 源码」保留校验预览；通过批量分析接口获取每项 `sanitizedSvg`、`viewBox`、文件名建议标识/显示名称、多色标记、标识/批次冲突、相同图形与历史复用信息。
  - 每项卡片独立维护英文标识/显示名称/关键词/分组与选择状态；修改英文标识后防抖重新分析；保留并自动回填建议值；多色图标标示「多色 · 仅 SVG」；冲突时并排展示已有图标与当前图形，可修改标识或勾选「明确替换已有图标」；历史标识展示旧图与旧编码不转移说明并提供确认复选框；相同图形提供继续导入为独立图标复选框；逐项可移除。
  - 提交前按 `importBatchItemSchema` 校验每项，仅提交已选且通过检查的项；处理创建/替换/跳过/部分导入结果，单枚全部成功沿用「已导入图标 <slug>」提示并关闭弹窗；冲突跳过时保留弹窗并展示服务端/字段错误；保留 M1 E2E 使用的 `SVG 源码`、`校验并预览`、`.import-preview-card`、`.analyze-note`、字段标签与 `确认导入草稿` 等交互入口。
- 右侧制图抽屉（`components/workbench/IconDrawer.vue`，接入 `ProjectWorkbenchView.vue` 的单元格点击/回车）：
  - 打开时读取最新图标；顶部展示 `.前缀+标识`、Unicode/仅 SVG、多色/字体标签；只读归档项目隐藏全部编辑写操作，保留查看、复制代码与下载。
  - 对比舞台 165px 网格十字线：`调整后 / 字体`（字体图标使用单色结果或原图并应用草稿微调；仅 SVG 保留原色并应用微调）与 `原始 SVG`（不应用微调、保留原色）。矩阵与顶部实时投影同步按已保存微调与单色结果/原色渲染。
  - 属性区：英文标识、显示名称、关键词、所属分组（单组/未分组）保存，保留原 Class/Unicode/图形；改名遇到历史标识返回 `SLUG_HISTORY_CONFIRMATION_REQUIRED` 时展示旧图与影响并提供复用确认；slug 冲突/校验失败定位字段。
  - 原图区：选择 `.svg` 后经分析接口预览并弹出确认（展示当前/新原图；新图为多色且当前字体图标时提示将改为仅 SVG、旧单色结果过期且原引用失效），确认调用替换接口并重置微调、刷新单色预览。
  - 光学微调：`60–140%` 缩放滑块、上下左右移动（±2% 位移）、水平/垂直居中、旋转 90°、水平/垂直翻转、取消未保存更改、保存微调、恢复默认（已保存非默认时调用重置接口；仅本地草稿时直接复位）。预览实时反映草稿变换，不修改原图与单色结果。
  - 单色与用途：多色图标打开时调用无副作用单色预览并排展示原图/单色效果；未确认或过期时确认转换（按需分配/沿用 Unicode）；`字体 ↔ 仅 SVG` 切换提示永久保留编码与失效引用影响。
  - 引用与来源：按 Class + Unicode 或仅 SVG `<img>` 生成代码块并支持复制；展示来源、许可、最后修改人与时间、创建时间与版本。
  - 底栏：下载调整后 SVG / 原始 SVG（调用下载接口并保存文件）；删除前弹窗说明保留 Unicode 占用、历史记录与旧版不受影响，确认后删除并通知工作台刷新。
  - 409 乐观锁：所有写操作捕获 `ICON_CONFLICT` 并显示「本地修改 vs 服务器 vN」对照卡片与服务器当前摘要，支持「采用服务器版本」或「保留我的修改并重试」（按操作类型以最新版本重试保存/微调/重置/确认/切换/删除/替换）。
- 字体配置弹窗（`components/workbench/FontConfigModal.vue`）：
  - 工作台 `FONT CONFIG` 按钮打开；读取项目当前配置与分页读取全部图标统计字体图标数量和首个字体图标示例；表单项覆盖字体名、基础 Class、前缀、相对目录、文件名主体与 WOFF2/WOFF/TTF 勾选，复用 `fontConfigSchema` 做实时校验，含字体图标时禁止空格式；全为仅 SVG 时允许空格式并说明不生成字体文件。
  - 实时渲染 `@font-face`、基础 Class、示例图标 Unicode 与 HTML 引用 CSS，支持复制 CSS；保存调用 `updateFontConfig` 并通过 `saved` 事件同步工作台项目配置。
- 工作台（`views/ProjectWorkbenchView.vue`）：单元格可点击/键盘进入抽屉，悬停与投影保持既有行为并支持新预览渲染；接入 `FontConfigModal` 与 `IconDrawer`；导入成功后刷新并聚焦最后导入图标；更新 `base.css` 让弹窗层级高于抽屉遮罩。
- 测试（仅编写，未执行）：
  - 更新 `api/client.test.ts` 覆盖 `apiDownload` 文件名解析、错误信封与 401 回调；新增 `api/projects.test.ts` 覆盖批量导入、单图维护、字体配置与下载请求路径/方法/载荷。
  - 更新 `utils/svg.test.ts` 覆盖原色预览；新增 `utils/preview.test.ts` 覆盖客户端变换烘焙、字体/仅 SVG/多色预览选择、变换比较摘要与 `@font-face` CSS 生成。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过（web 构建产物正常生成）。
- 浏览器手工冒烟（生产构建静态托管 + API，临时 `/tmp/rinova-dev-t207` 数据目录，已清理）：
  - 工作台多色图标矩阵保留原始配色，字体图标以 `currentColor` 渲染；点击图标滑出 440px 抽屉并加载最新数据。
  - 抽屉旋转 90° 实时预览生成 `matrix(0 1 -1 0 24 0)`，保存微调后提示「已保存图形微调」且矩阵同步更新；修改显示名称保存后抽屉标题与矩阵同步更新。
  - 多色图标抽屉自动预览原图与单色效果，确认后 `mode=font`、`unicode=U+E002`、引用代码与用途按钮同步更新。
  - 字体配置弹窗实时根据目录 `assets/fonts` 与勾选 `WOFF2/TTF` 更新 `@font-face` 源路径，保存后关闭并提示，项目草稿修订号递增。
  - 导入弹窗粘贴合法 SVG 可分析、填写并导入成功（弹窗关闭、提示「已导入图标 crown-clean」、矩阵新增）；粘贴重复标识 `home` 时并排展示旧图/新图，确认后单条 `英文标识已存在` 字段错误并保留弹窗；导入取消/冲突提示正常。
  - 模拟并发修改后保存显示冲突对照卡片，选择保留本地修改重试成功；删除确认弹窗提交后抽屉关闭、矩阵移除图标并提示编码占用保留。
- 未执行任何单元测试或 E2E（`pnpm test`、`pnpm test:e2e` 由测试角色执行）；无后端/契约变更。

### 改动文件

- `apps/web/src/api/client.ts`
- `apps/web/src/api/client.test.ts`
- `apps/web/src/api/projects.ts`
- `apps/web/src/api/projects.test.ts`
- `apps/web/src/assets/base.css`
- `apps/web/src/components/SvgGlyph.vue`
- `apps/web/src/components/workbench/ImportSvgModal.vue`
- `apps/web/src/components/workbench/IconDrawer.vue`
- `apps/web/src/components/workbench/FontConfigModal.vue`
- `apps/web/src/stores/specimen.ts`
- `apps/web/src/utils/download.ts`
- `apps/web/src/utils/preview.ts`
- `apps/web/src/utils/preview.test.ts`
- `apps/web/src/utils/svg.ts`
- `apps/web/src/utils/svg.test.ts`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t2-07-frontend-import-drawer-font-config.md`
