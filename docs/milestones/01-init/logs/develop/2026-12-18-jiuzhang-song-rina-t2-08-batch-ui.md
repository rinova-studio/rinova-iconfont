# T2-08 前端跨分页批量操作条与 M2 单元测试/契约

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T2-08
- 跳过环节：无（沿用已定稿的需求「图标批量操作」、设计规范 §3.4/§3.6、`batch-bar` 设计说明与 `rinova-foundry-web.html` 原型；接口契约已由 T2-06 完备）

## 2026-12-18 01:26 实现前端跨分页批量选择、批量操作条与确认/预览弹窗

- 分支：master
- 状态：已完成｜新增跨分页选择 store（精确 ID、全选补集排除、反选、清空、筛选上下文重置与 `IconSelection` 载荷生成）；扩展前端 API 客户端支持批量端点、草稿 SVG 批量 ZIP 下载与 `apiDownload` POST JSON；工作台实现「多选」开关、多选态单元格选中框/2px 克莱因蓝框与底部悬浮批量操作条；实现移动分组、添加关键词、删除预检/确认、转单色逐项预览/确认、草稿批量下载 5 个弹窗；补充选择 store 与 API 单测；`vue-tsc` 与 `pnpm build` 通过｜待办：测试角色执行前端单测与 M2 E2E 验收；下一负责人：测试

### 过程

- 跨分页选择模型（`apps/web/src/stores/selection.ts`）：
  - 状态包含多选开关 `selectMode`、选择模式 `ids` / `complement`、`ids` 列表、`excludeIds` 列表、筛选上下文 `{ q, groupId }` 与当前筛选结果总数 `total`；`selectedCount` 在 `ids` 模式为 `ids.length`，在 `complement` 模式为 `max(total - excludeIds.length, 0)`。
  - `toggle(iconId)` 仅在多选态生效：`ids` 模式切换精确 ID，`complement` 模式切换排除集（取消勾选加入排除、重新勾选移除排除）；`isSelected` 对应判断，支持跨页未加载图标。
  - `selectAll(total)` 切换为 `complement` 并清空排除集；`invert(total)` 在 `ids` 与 `complement` 间互换（如 25 枚筛选结果选中 3 枚后反选得到 22 枚，再反选恢复 3 枚）；`clear` 回到空 `ids`；`exitSelectMode` / `toggleSelectMode(false)` 退出并清空；`resetAll` 同时复位筛选上下文与总数。
  - `syncContext({ q, groupId })` 规范化 `q`（trim）与 `groupId`（`all` 视为空），筛选条件变化时重置选择且保持多选态；`setTotal` 同步刷新筛选结果总数。
  - `toSelection()` 无选中项返回 `null`；`ids` 模式输出 `{ mode: "ids", ids }`；`complement` 模式输出 `{ mode: "complement", filter?, excludeIds }`，仅在有 `q` 或非 `all` 的 `groupId`（含 `ungrouped`）时附带 `filter`。
- API 客户端（`apps/web/src/api/client.ts`、`apps/web/src/api/projects.ts`）：
  - `apiDownload(path, options?)` 扩展支持 `method: "POST"` 与 JSON `body`（自动设置 `Content-Type: application/json`），保留 GET 默认行为、错误信封与 401 回调。
  - 新增 `moveGroupBatch`、`addKeywordsBatch`、`deletePreview`、`deleteBatch`、`monochromePreview`、`monochromeConfirm`（POST `/api/projects/:id/icons/batch/*`）与 `exportDraftSvgs(projectId, selection, variant)`（POST `/api/projects/:id/svg-export` 下载 ZIP，复用 `apiDownload`）。
- 批量操作条与弹窗（`apps/web/src/components/workbench/`）：
  - `BatchBar.vue`：固定底部居中（`bottom: 20px`、`z-index: 50`）、黑底蓝边 0px 直角；显示「已选 N 项（跨分页）」、全选当前筛选（带当前筛选总数）、反选、下载 SVG、退出；可编辑态额外显示移动分组、转单色、加关键词、删除（危险样式）；已归档项目隐藏全部写操作，保留全选/反选/下载 SVG/退出。
  - `BatchMoveGroupModal.vue`：单选目标分组（含「未分组」，提交 `groupId: null`）；提交后展示选中/已更新/未变化数量，成功回调刷新项目与列表并清空选择。
  - `BatchAddKeywordsModal.vue`：复用 `parseKeywordsInput`（中英文逗号、trim、去重），校验非空、单个≤30 字符、单次≤20 个；调用批量添加接口；展示 `KEYWORD_LIMIT_EXCEEDED` 服务端消息与 `details.icons` 中达到上限的标识/数量；成功后展示选中/已更新/未变化并清空选择。
  - `BatchDeleteModal.vue`：打开即调用 `delete-preview` 展示将删除数量、图标标识/模式/Class/Unicode 与将失效的字体引用列表；支持预检失败重试、取消不写入；确认调用 `delete` 后展示已删除数量并说明编码占用永久保留，触发刷新与清空。
  - `BatchMonochromeModal.vue`：打开调用 `monochrome-preview` 展示总数/可转换/跳过/失败；ready 项默认勾选可取消、支持全选/全不选，并排展示原始 SVG（按需分页读取原图）与单色预览，标注旧单色过期/将覆盖；列出 skipped（`NOT_MULTICOLOR`）与 failed（`MONOCHROME_CONVERSION_FAILED` 及原因）；仅以 `{ mode: "ids", ids: 勾选 ready 项 }` 调用确认接口；展示 confirmed/skipped/failed 明细与新 Unicode；`409 UNICODE_EXHAUSTED` 展示服务端消息及需要/可用/缺口/范围补充信息；成功后刷新并清空选择。
  - `BatchDownloadModal.vue`：来源固定「当前共享草稿（草稿 / draft）」并显示草稿提示与不触发发布/不改草稿说明；可选「应用已保存的图形调整（默认）」或「原始 SVG」；调用 `exportDraftSvgs` 并以响应文件名（缺省按 `<slug>-draft-svgs.zip` / `<slug>-draft-original-svgs.zip`）保存 ZIP。
  - 所有弹窗遵循 0px 直角、1px 线框、等宽标签/状态标签；写操作成功后通过 `applied` 事件刷新 specimen store（项目/分组/图标）并清空选择，错误以 `.form-error` 与 toast 提示。
- 工作台接入（`apps/web/src/views/ProjectWorkbenchView.vue`、`apps/web/src/stores/specimen.ts`）：
  - 标尺工具条新增「多选 / 完成多选」开关；多选态点击/回车/空格切换单元格选中（不再打开抽屉），单元格新增 `selected`（内阴影 2px 克莱因蓝框）与左上角 `■ / □` 标记、`aria-pressed` 状态；非多选态保持点击打开抽屉，兼容既有 M1 E2E 选择器。
  - 同步筛选上下文（`q`、`activeGroup` 变化重置选择；页码切换保留跨页选择）与筛选总数；项目切换/导入成功/卸载时复位选择。
  - 仅在多选态且已选≥1 时浮出批量操作条；打开弹窗时快照当前 `IconSelection` 与选中数量；写操作完成后清空选择并 `refreshAll`。
  - `specimen.ts` 的 `fetchIcons` 在当前页超出新 `totalPages`（如批量删除或移出分组后）时回退到最后一页重新加载，避免停留在空页。
- 单元测试（仅编写，未执行）：
  - 新增 `apps/web/src/stores/selection.test.ts`：覆盖精确 ID 切换与载荷、非多选态忽略切换/退出清空、跨页全选与排除集、反选往返、空筛选省略 filter、无匹配返回 `null`、筛选上下文变化重置、总数变化重算与 `resetAll`。
  - 更新 `apps/web/src/api/projects.test.ts`：覆盖 6 个批量端点的路径/方法/载荷（ids 与 complement 选择、未分组 `groupId: null`）及 `exportDraftSvgs` 的 POST 载荷与 ZIP 文件名。
  - 更新 `apps/web/src/api/client.test.ts`：覆盖 `apiDownload` POST JSON 请求头、载荷、凭据与文件名解析。
  - 未改动既有 T2-07 单测。

### 开发检查

- `pnpm --filter @rinova/web exec vue-tsc -p tsconfig.json --noEmit`：通过。
- `pnpm build`：通过（shared、svg-engine、web、font-compiler、server 构建正常）。
- 未执行任何单元测试或 E2E（`pnpm test`、`vitest`、Playwright 由测试角色执行）。
- 未改动后端、共享包与 `接口契约.md`；本次前端实现完全复用 T2-06 已落地的批量与草稿导出契约，无新增对外契约字段。

### 改动文件

- `apps/web/src/stores/selection.ts`
- `apps/web/src/stores/selection.test.ts`
- `apps/web/src/api/client.ts`
- `apps/web/src/api/client.test.ts`
- `apps/web/src/api/projects.ts`
- `apps/web/src/api/projects.test.ts`
- `apps/web/src/stores/specimen.ts`
- `apps/web/src/components/workbench/BatchBar.vue`
- `apps/web/src/components/workbench/BatchMoveGroupModal.vue`
- `apps/web/src/components/workbench/BatchAddKeywordsModal.vue`
- `apps/web/src/components/workbench/BatchDeleteModal.vue`
- `apps/web/src/components/workbench/BatchMonochromeModal.vue`
- `apps/web/src/components/workbench/BatchDownloadModal.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t2-08-batch-ui.md`
