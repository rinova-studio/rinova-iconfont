# 03 导入 SVG 文件夹上传

- 角色：开发
- 人员：Rina
- 里程碑：06-planning
- 关联：第六期候选需求 03 文件夹上传
- 跳过环节：产品（需求已记录于本期需求文档第 03 项及用户指令）；设计（复用现有导入 SVG 弹窗、拖拽区与 36px `RButton` 组件，属低风险交互扩展）

## 2026-12-24 23:00 支持导入 SVG 时直接选择或拖入整个文件夹

- 分支：master
- 状态：待验证｜已实现「上传文件夹」入口、递归筛选与相对路径展示并补充单测，类型检查、构建及增量单测自检通过｜尚未在真实浏览器验证文件夹选择对话框、拖拽目录与后端入库联调｜测试：核验文件夹选择/拖入、非 SVG 忽略与空文件夹提示、嵌套同名批内冲突、500 项上限保护、36px 控件高度及替换单图模式隔离

### 过程

1. 新增纯逻辑工具 `apps/web/src/utils/svg-import-files.ts`：
   - 提供 `collectFolderSvgFiles` 对文件夹文件列表自动过滤系统冗余项（`.DS_Store`、`Thumbs.db`、`desktop.ini`、`._*` AppleDouble、`.git`、`__MACOSX` 等）与非 `.svg` 文件，按规范化相对路径稳定排序，并按后端批量接口上限（`MAX_IMPORT_BATCH_ITEMS = 500`）结合已有有效待导入数量做剩余容量截断。
   - 提供 `formatFolderSelectionSummary` 生成简体中文载入/忽略/空目录/超上限提示。
   - 提供 `extractDroppedEntries` 在 `drop` 事件同步阶段采集 `webkitGetAsEntry()`，递归读取拖拽目录（循环调用 `readEntries` 兼容 Chromium 每批 100 项限制），无该 API 时回退至 `dataTransfer.files`。
2. 更新 `apps/web/src/components/workbench/ImportSvgModal.vue`：
   - 在非替换模式下新增隐藏目录输入（`webkitdirectory` / `directory`，`data-testid="import-svg-folder-input"`）与 36px「上传文件夹」按钮（`data-testid="import-svg-folder-btn"`），保留现有「选择 SVG 文件」按钮；替换单图模式不显示文件夹入口并阻止拖入目录。
   - 拖拽区同时支持拖入文件夹与文件；载入结果展示状态提示条（`data-testid="import-folder-notice"`）。
   - 核对清单优先展示相对路径以区分不同子目录中的同名 `.svg`，提交分析与入库接口继续传递截断至 255 字符的文件基名，完整复用现有安全净化、中文文件名离线建议标识、冲突/历史复用/相同图形/多色转换及目标分组流程。
   - 补充空内容 `.svg` 文件本地报错，并在移除涉及批内冲突/重图的条目后触发重检。不涉及接口契约变更。

### 改动文件

- `apps/web/src/utils/svg-import-files.ts`
- `apps/web/src/utils/svg-import-files.test.ts`
- `apps/web/src/components/workbench/ImportSvgModal.vue`
- `docs/milestones/06-planning/开发任务.md`
- `docs/milestones/06-planning/logs/develop/2026-12-24-jiuzhang-song-rina-svg-folder-import.md`

### 检查结果

- `pnpm typecheck`：全部工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）。
- `pnpm build`：全部工作区构建通过（Vite 提示前端主包大于 500 kB，属既有构建提示）。

### 自检结果

- `pnpm test apps/web/src/utils/svg-import-files.test.ts apps/web/src/utils/svg.test.ts apps/web/src/components/workbench/import-modals-state.test.ts`：通过 3 文件 17 项（含新增文件夹筛选、系统文件忽略、空目录提示、500 项上限截断与多批次目录拖拽递归读取 8 项单测）。
- 未执行 E2E 与真实浏览器联调，交测试角色执行正式测试与浏览器验证。
