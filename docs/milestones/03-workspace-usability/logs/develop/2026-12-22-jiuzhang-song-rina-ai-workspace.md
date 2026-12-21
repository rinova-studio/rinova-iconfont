# AI 工作区与多模型

- 角色：开发
- 人员：Rina
- 里程碑：03-workspace-usability 验收后补充
- 关联：[设计交接](../../design/ai/设计交接.md) · [开发说明](../../develop/AI工作区与多模型.md)
- 跳过产品：Jove 已批准三份定稿和设计交接，沿用原产品边界与本次补充，不另开里程碑。

## 2026-12-22 06:09 开发交接

- 分支：master
- 状态：待验证｜三处生产入口、契约和单测完成，pnpm typecheck、pnpm build 通过｜未执行测试、未调用外部模型，Vite 主包约 694 kB 有体积提示｜测试角色独立验证 A1–D1 和原入口回归。

### 过程

1. 依照 Jove 最新要求将初始变更转入原项目，保留独立工作树与两处已有测试材料。使用原项目 5173 前端与 3000 后端，不修改用户配置或数据。
2. 配置按服务商隔离密钥与连接，逐模型检测和启停，修订号保护并发更新。旧配置内存兼容，首次目录变更升级。成员端以模型 key 绑定生成和局部修改。
3. 创作沿用 SSE，合格候选分别维护历史和清单快照。已有图标重绘可随时取消，提案经轮廓一致性检查才可接受，变换和名称随图形在同一版本中保存。
4. 新增服务端迁移、请求、越界与冲突用例，补画布和偏好单测。核对原项目服务监听和工作目录。旧单配置 E2E 的选择器及流程留给测试角色适配。未改原验收记录。

### 改动文件

- `apps/server/src/modules/ai/candidate-stream.ts`
- `apps/server/src/modules/ai/catalog.ts`
- `apps/server/src/modules/ai/catalog.test.ts`
- `apps/server/src/modules/ai/provider.ts`
- `apps/server/src/modules/ai/routes.ts`
- `apps/server/src/modules/ai/service.ts`
- `apps/server/src/modules/ai/validator.ts`
- `apps/server/src/modules/icons/icons.test.ts`
- `apps/server/src/modules/icons/service.ts`
- `apps/web/src/api/ai.ts`
- `apps/web/src/components/AiModelPicker.vue`
- `apps/web/src/components/admin/AdminAiConfigPanel.vue`
- `apps/web/src/components/base/AppIcon.vue`
- `apps/web/src/components/base/RSelect.vue`
- `apps/web/src/components/workbench/AiGlyph.vue`
- `apps/web/src/components/workbench/AiWorkspace.vue`
- `apps/web/src/components/workbench/IconInspectorPanel.vue`
- `apps/web/src/components/workbench/InlineCreatorView.vue`
- `apps/web/src/components/workbench/ai-canvas.test.ts`
- `apps/web/src/components/workbench/ai-canvas.ts`
- `apps/web/src/components/workbench/ai-workspace.css`
- `apps/web/src/components/workbench/reasoning-effort.test.ts`
- `apps/web/src/components/workbench/reasoning-effort.ts`
- `apps/web/src/components/workbench/use-ai-request.ts`
- `apps/web/src/views/AdminView.vue`
- `packages/shared/src/ai.ts`
- `packages/shared/src/icons.ts`
- `packages/svg-engine/src/index.ts`
- `packages/svg-engine/src/stroke-outline.ts`
- `docs/README.md`
- `docs/接口契约.md`
- `docs/架构设计.md`
- `docs/milestones/03-workspace-usability/README.md`
- `docs/milestones/03-workspace-usability/开发任务.md`
- `docs/milestones/03-workspace-usability/develop/AI工作区与多模型.md`
- `docs/milestones/03-workspace-usability/logs/develop/2026-12-22-jiuzhang-song-rina-ai-workspace.md`

## 2026-12-22 07:16 · 开发 · Rina · master · 03 对话续改接口

Jove 批准设计转开发，沿用 03 验收后补充。核对未提交的第 8 轮报告与专项脚本。第 7 轮漏传 samples 已由 QA 补全，单模型展示、originalSvg 字段和初始化登录均为测试适配，重连中间编译错误已在上步消除。该轮无待修产品缺陷，结论不外推到本次新增功能。

- packages/shared/src/ai.ts、apps/server/src/modules/ai/{routes,service,validator,catalog.test}.ts 新增无框单图续改。框选接口仍强制选区。共用授权、净化、轮廓检查与取消，单测覆盖当前图形、无变化、越界及输入隔离。
- 更新 docs/接口契约.md、本期开发任务.md 及本日志。

待验证｜pnpm typecheck 和 pnpm build 通过，有 Vite 主包体积提示。开发未运行测试，未调用模型｜下一步接入工作台，交 Selina 用可控上游独立复核。
