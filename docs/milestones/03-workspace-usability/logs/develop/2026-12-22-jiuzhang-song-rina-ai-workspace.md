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

## 2026-12-22 07:26 · 开发 · Rina · master · 03 对话工作台

按 Jove 批准的对话设计、34–46 号矢量稿与 chat.html 交互，在原项目开发。未引入演示图形、模型、历史或延时。保留第 8 轮未提交测试文件与结论。

- apps/web/src/components/workbench/AiConversation.vue、AiWorkspace.vue、ai-workspace.css 接入固定输入、模型与五档强度、消息定位、画布对照、分支和窄屏。建议只填入，框选和无框均需先接受，换批前确认。历史只保存在当前工作台。
- apps/web/src/api/ai.ts、components/workbench/{use-ai-request.ts,ai-canvas.ts} 按发送时的工作图选择接口，沿用首轮流式、逐枚校验、取消和过期响应隔离。历史按创建顺序记录父级，回退保留各分支工作副本。
- apps/web/src/components/workbench/InlineCreatorView.vue、apps/web/src/views/ProjectWorkbenchView.vue 支持创作与已有草稿切换，未保存保护覆盖两侧。修正复核中发现的保存回调时序，保存一侧后直接恢复另一侧未完成的编辑，仅刷新列表。
- apps/web/src/components/workbench/{ai-canvas.test.ts,use-ai-request.test.ts} 补回退续改、手调、候选隔离、滚动容差、组字、停止迟到和无框参数、框选失败不降级。
- docs/{README,架构设计}.md、本期 README.md、开发任务.md、develop/AI工作区与多模型.md 和本日志同步开发状态。接口契约已随上一步更新。

待验证｜pnpm typecheck、pnpm build 通过，前端主包 714.62 kB 有体积提示。原项目 5173 编译模块已包含对话、两类续改与回退，3000 进程已重载，服务和代理健康响应均为 200。开发没有运行测试、浏览器验收或付费模型请求，未改真实配置。请 Selina 独立复核 E1–E6 和原流程，尤其是实际模型保留细节、切换与保存冲突、320/390 px 键盘、手调和分支恢复、停止及异常。旧再生成和调整标题的定位步骤需适配。

2026-12-22 12:39 · 开发 · Rina · master · 03 对话顶栏间距。仅调整 apps/web/src/components/workbench/AiConversation.vue 与本日志。将新创作放在最新消息右侧，保留定位按钮高度，右距随输入区为 17、13、12 或 8 px。pnpm typecheck 和 pnpm build 通过，Vite 仍提示主包体积，原 5173 已提供新模板和样式。未执行测试，待 Selina 走查窄屏与定位显隐。


<!-- collab:docs-3.3 -->
### Collab 3.3

- L67 · 同一 AI 切换角色仍属自检，独立复核者及证据待核实。
- L79 · 同一 AI 切换角色仍属自检，独立复核者及证据待核实。
