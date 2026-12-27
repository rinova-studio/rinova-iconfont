# 添加服务商弹窗开发（方案 A + 完整 Models.dev 目录）

- 角色：开发
- 人员：Rina
- 里程碑：无
- 跳过环节：产品（设计已定稿方案 A 并由用户明确全量展示 Models.dev 服务商目录与 Logo、取消 6 家限制、标明暂不支持并保留自定义与添加模型流程）

## 2026-12-27 08:41 按方案 A 定稿实现添加服务商弹窗与全量服务商目录

- 分支：master
- 状态：已完成｜`pnpm typecheck`、`pnpm build` 及 5 个受影响单测文件（60 项）全部通过｜无阻塞｜交接测试角色执行正式验收（含桌面/移动端与日夜间视觉、全量目录检索与暂不支持提示、Base URL 修改与恢复默认、自定义本机模板及添加模型回归）

### 过程

1. **全量 Models.dev 服务商目录与离线 Logo 资产生成**
   - 升级 `scripts/sync-ai-presets.mjs`，支持在线或离线读取 `models.dev/api.json` 与全部厂商 SVG Logo，清洗注释/声明、安全检查并按内容 SHA-256 去重后落盘至 `apps/web/public/provider-logos/`（共 302 份唯一 SVG，覆盖全部 330 家服务商，零外链）。
   - 生成 `packages/shared/src/ai-provider-catalog.ts` 并从 `packages/shared/src/index.ts` 导出 `AI_PROVIDER_CATALOG` 与 `AI_PROVIDER_CATALOG_META`（共 330 家：305 家兼容、25 家暂不支持），按常用兼容服务商优先、其余兼容服务商字母序、暂不支持服务商在后的顺序排列；同步解除 `packages/shared/src/ai.ts` 中 `AI_CLOUD_PRESETS` 的 6 家限制。
2. **弹窗结构底座与辅助逻辑封装**
   - 在 `apps/web/src/components/base/RModal.vue` 新增可选 `#subhead` 插槽，用于承载方案 A 固定贴于标题栏下方的全宽底线页签（不影响未传该插槽的其他弹窗）。
   - 新增 `apps/web/src/components/admin/AiProviderLogo.vue`，按 `logo` 离线加载本地 SVG（支持夜间 `.invert` 自动反色与加载失败回退首字母铭牌）。
   - 新增 `apps/web/src/components/admin/provider-presets.ts`，封装中英文/ID/域名/协议检索与三档兼容状态筛选、重名不区分大小写递增编号、Base URL 偏离检测及提交前校验。
3. **方案 A「底线分栏式」添加服务商弹窗落地**
   - 更新 `apps/web/src/components/admin/AdminAiConfigPanel.vue`：
     - 取消旧版圆角按钮，采用 `0px` 直角全宽 `3px` 底线页签（`映射服务商` / `自定义`）及 `ArrowLeft`/`ArrowRight` 键盘切换，页签间切换保留各自草稿。
     - 预设列表展示全部 330 家服务商及对应 Logo，提供关键词搜索与「全部 / 可用 / 暂不支持」三档筛选；暂不兼容项显式标注 `暂不支持` 徽标与原因，点击不误选并展示引导切换「自定义」的提示条。
     - 选中兼容服务商后自动匹配接口类型（自动匹配摘要栏含重名编号提示）与默认 `Base URL`，地址可直接编辑，偏离默认时出现 `已自定义` 徽标并激活「恢复默认」按钮一键还原；本地免密预设允许留空密钥。
     - 保留「自定义」页签 6 项接口类型与 `Ollama 示例` / `LM Studio` 快捷填充，保留「编辑连接」单页表单与现有「添加模型」流程及右下角添加成功 Toast 提示。
4. **文档与单测更新**
   - 更新 `docs/develop/AI服务商预设.md`；更新 `test/unit/apps/server/modules/ai/catalog.test.ts` 并新增 `test/unit/apps/web/components/admin/provider-presets.test.ts`。接口 HTTP 契约未变化，无需修改 `docs/接口契约.md`。

### 改动文件

- `scripts/sync-ai-presets.mjs`
- `packages/shared/src/ai-provider-catalog.ts`
- `packages/shared/src/ai.ts`
- `packages/shared/src/index.ts`
- `apps/web/public/provider-logos/*.svg`（302 个离线矢量 Logo 文件）
- `apps/web/src/components/base/RModal.vue`
- `apps/web/src/components/admin/AiProviderLogo.vue`
- `apps/web/src/components/admin/provider-presets.ts`
- `apps/web/src/components/admin/AdminAiConfigPanel.vue`
- `test/unit/apps/server/modules/ai/catalog.test.ts`
- `test/unit/apps/web/components/admin/provider-presets.test.ts`
- `docs/develop/AI服务商预设.md`
- `docs/logs/develop/2026-12-27-jiuzhang-song-rina-add-provider-modal.md`

### 检查结果

- `pnpm typecheck`：6/6 子包全部通过（离线沙盒下设置 `pnpm_config_manage_package_manager_versions=false` 跳过 pnpm 联网自检）。
- `pnpm build`：全部子包与前端产物构建通过，`apps/web/dist/provider-logos/` 包含全部 302 份 Logo SVG。
- `git diff --check`：无空白或冲突标记问题。

### 自检结果

- 增量执行 `pnpm test test/unit/apps/web/components/admin/provider-presets.test.ts test/unit/apps/web/components/admin/model-combobox.test.ts test/unit/apps/web/components/admin/model-tests.test.ts test/unit/apps/server/modules/ai/catalog.test.ts test/unit/apps/web/components/base/escape-guard.test.ts`：5 个文件共 60 项测试全部通过（含新增 7 项目录、Logo、筛选、地址修改与恢复默认及表单校验单测）。
- 未执行全量单元测试与 E2E，亦未在浏览器中做桌面/移动端实机视觉验收；交测试角色覆盖三色日夜主题、390px 移动端适配、滚动与焦点交互及真实服务商建连后添加模型流程。
