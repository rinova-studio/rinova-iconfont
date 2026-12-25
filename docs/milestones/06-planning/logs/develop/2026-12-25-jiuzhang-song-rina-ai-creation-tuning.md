# 07–09 AI 创作调优（自由聊天、推理摘要与彩色图标）

- 角色：开发
- 人员：Rina
- 里程碑：06-planning
- 关联：第六期需求文档 07 AI 创作彩色图标、08 AI 创作中的自由聊天与执行范围、09 AI 创作聊天的过程摘要
- 跳过环节：产品（需求与验收条件已记录于本期需求文档第 07–09 项及交接说明）；设计（沿用现有 AI 创作工作区布局与瑞士精密铸造厂视觉规范，在既有对话流中增加极简推理摘要展示块）

## 2026-12-25 21:08 支持自由聊天与执行边界、公开推理摘要流式展示及多色图标创作与编辑

- 分支：master
- 状态：待验证｜已完成第六期第 07–09 项实现、接口契约同步及增量单测，全工作区类型检查、构建与受影响单测自检通过｜尚未执行真实浏览器与端到端回归，正式测试后续统一安排｜测试：按第六期第 07–09 项验收条件核验不限话题自由聊天与执行边界、模型接口公开推理摘要逐步呈现及无返回时不补造不显示「正在思考」、新建彩色图标与已有单色图标直接改为多色并保留原造型和透明背景

### 过程

1. **共享协议与 SVG 多色轮廓引擎**（`packages/shared`、`packages/svg-engine`）：
   - 在 `packages/shared/src/ai.ts` 与 `ai-stream.ts` 中扩展可选多轮对话上下文 `messages`（最多 16 条，输入放宽至 1–400 字符以支持自然单字确认）、纯文字对话返回模式 `mode: 'reply'`，以及 SSE 流式 `reasoning`、`reply`、`proposal` 事件与 `region_violation` 终帧错误码。
   - 升级 `packages/svg-engine/src/stroke-outline.ts` 的 `outlineWithEngine(..., strict = true)` 校验模式，支持多色填充/描边、`opacity` / `fill-opacity` / `stroke-opacity`、受控内联绘制样式及 `<defs>` 内部渐变引用（`url(#id)`），输出颜色与透明度感知的轮廓签名，继续拦截外部 URL、非等比变换与不安全属性。
2. **服务端自由聊天、公开推理摘要与多色入库**（`apps/server`）：
   - 在 `apps/server/src/modules/ai/provider.ts` 中支持携带多轮 `messages`（含 Anthropic 角色交替归一化），新增 `extractPublicReasoningDelta` 与非流式公开推理提取：仅读取上游模型接口在本轮实际返回的公开推理摘要或公开思考通道（OpenAI / 兼容协议 `reasoning_summary`、`summary`、`reasoning_details` 中的 `reasoning.summary` / `reasoning.text`、`reasoning_content`、`reasoning`；Anthropic `thinking_delta` / `summary_text_delta`；Ollama `message.thinking`），严格忽略 `redacted_thinking`、`reasoning.encrypted`、`encrypted_content`、`signature_delta` 等隐藏或加密字段，接口未返回时不发送 `reasoning` 事件。
   - 重构 `apps/server/src/modules/ai/service.ts`、`candidate-stream.ts`、`validator.ts` 与 `routes.ts`：支持不限话题的自由聊天、设计/配色讨论与意图澄清（仅文字回复、不自动生成或修改图标；聊到创作想法时可主动询问；意图明确后无需固定口令即执行；请求代写文档/代码或平台其他操作时以纯文字说明仅支持聊天与生成/修改图标，服务端双重拦截防止违规产出 SVG 或执行其他任务）；为 `/api/ai/edit-icon` 与 `/api/ai/edit-region` 补齐 `Accept: text/event-stream` 流式通道。
   - 移除 `validateAndRepairAiSvg`、`/api/ai/check-canvas` 以及 `apps/server/src/modules/icons/service.ts` 单图 `PATCH`（`adjustment.svg`）对多色图形的拒绝与强制转单色逻辑：新建彩色图标和将已有单色图标直接改为多色均完整保留各部位配色、未要求改变的造型轮廓与透明背景；已有单色字体图标经 AI 改为多色保存草稿时自动更新 `originalSvg`、置 `isMulticolor = true` 与 `mode = 'svg-only'`，同时保留永久分配的 `unicode`。
3. **前端对话流、Codex 风格推理摘要与多色画布预览**（`apps/web`）：
   - 升级 `ai-canvas.ts`、`use-ai-request.ts`、`api/ai.ts`、`AiConversation.vue` 与 `AiWorkspace.vue`：维护创作前及各候选独立的多轮对话与版本修订交错时间线；在对话流对应轮次中随接口返回逐步展示可折叠的「推理摘要」（接口未返回时不渲染摘要块，并移除「正在确认模型」「已连接，等待回复」「模型正在回复」等状态占位文字）。
   - 新增 `shouldPreserveAiSvgColor` / `isMulticolorAiSvg` 并重构 `AiGlyph.vue`，移除原先将所有非 `none` 颜色及 `fill="transparent"` 替换为 `currentColor` 的逻辑，使多色、渐变与显式彩色图形在主画布、历史快照、候选卡片与多尺寸样例中完整保留配色及透明背景，单色图形继续跟随明暗主题。
4. **文档同步与增量单测**：
   - 同步更新 `docs/接口契约.md`、`docs/milestones/06-planning/开发任务.md` 与 `docs/milestones/06-planning/README.md`，补充服务端、SVG 引擎与前端增量单元测试。

### 改动文件

- `packages/shared/src/ai.ts`
- `packages/shared/src/ai-stream.ts`
- `packages/svg-engine/src/stroke-outline.ts`
- `packages/svg-engine/src/stroke-outline.test.ts`
- `apps/server/src/modules/ai/provider.ts`
- `apps/server/src/modules/ai/validator.ts`
- `apps/server/src/modules/ai/candidate-stream.ts`
- `apps/server/src/modules/ai/service.ts`
- `apps/server/src/modules/ai/routes.ts`
- `apps/server/src/modules/ai/generation.test.ts`
- `apps/server/src/modules/icons/service.ts`
- `apps/server/src/modules/icons/icons.test.ts`
- `apps/web/src/api/ai.ts`
- `apps/web/src/api/ai.test.ts`
- `apps/web/src/api/diagnostics.ts`
- `apps/web/src/utils/svg.ts`
- `apps/web/src/utils/svg.test.ts`
- `apps/web/src/components/workbench/AiGlyph.vue`
- `apps/web/src/components/workbench/AiConversation.vue`
- `apps/web/src/components/workbench/AiConversation.test.ts`
- `apps/web/src/components/workbench/AiWorkspace.vue`
- `apps/web/src/components/workbench/ai-canvas.ts`
- `apps/web/src/components/workbench/ai-canvas.test.ts`
- `apps/web/src/components/workbench/use-ai-request.ts`
- `apps/web/src/components/workbench/use-ai-request.test.ts`
- `docs/接口契约.md`
- `docs/milestones/06-planning/README.md`
- `docs/milestones/06-planning/开发任务.md`
- `docs/milestones/06-planning/logs/develop/2026-12-25-jiuzhang-song-rina-ai-creation-tuning.md`

### 检查结果

- `pnpm typecheck`：全工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false`）。
- `pnpm build`：全工作区构建通过（Vite 既有前端主包 > 500 kB 提示）。
- `docs/接口契约.md` 与第六期里程碑文档链接及内容核对一致。

### 自检结果

- `pnpm test packages/svg-engine/src packages/shared/src/icons.test.ts apps/server/src/modules/ai apps/server/src/modules/icons apps/web/src/utils/svg.test.ts apps/web/src/api/ai.test.ts apps/web/src/components/workbench`：通过 33 文件 249 项用例。
- `pnpm test packages/font-compiler`（`@rinova/svg-engine` 间接依赖复核）：通过 1 文件 18 项用例。
- 未执行 E2E 与真实浏览器验收；正式测试后续统一安排，工作区既有第五期与设计目录未暂存改动保持原样不纳入本步提交。

## 2026-12-25 21:31 修复普通聊天误报方案格式异常与回复丢失

- 角色为开发，人员 Rina，分支 `master`，里程碑 06-planning。
- 跳过 产品 / 设计。按 Jove 指派修复第 08 项现有实现，使用已有对话区和提示位置。
- 待验证｜本地模拟复现并修复，8 个文件 142 项增量单测、类型检查和构建通过｜缺少对应请求的原始返回，无法确认现场具体成因和真实频率｜测试角色后续统一核验实际模型、浏览器对话、多色创作与选区修改。

### 过程与证据

- 本地脱敏诊断中，上海时间 21:20:48 有一条 `ai.generate` 记录，Anthropic 兼容协议，HTTP 200，14 帧，90 个输出 token，`stop=end_turn`、`phase=parse`、`result=format`，无接收或拒绝候选。随后两条同协议请求成功。无法关联到指定对话或判断正文形态，未收集原文或新增日志字段。
- 修复前用内存 SQLite、模拟上游和 Fastify 路由注入复现。首批 37 项中 31 项未通过。方括号表情开头的普通文字被误认作数组，`mode=reply` 搭配 `text` 时走到缺少候选的报错分支，`action=reply` 搭配 `content` 时原文被模板替换。普通 JSON 编辑未检查上游输出上限。前缀抢先展示、从残缺响应截取内部 JSON 及缺少结果仍凭说明判成功会混淆异常和聊天。
- Anthropic 与 OpenAI 兼容协议的普通聊天优先请求纯文本，Ollama 沿用 JSON。共用整轮解析，识别公开回复字段与完整围栏，正文不再按历史上下文的 2000 字符限制截短。上游正常结束后才发送经校验、脱敏的正文，保留过程摘要和合格候选的增量展示。前端核对终帧与对应结果，不以修改说明代替提案。原有路由已经区分成功和错误终帧，无需改动。

### 改动文件

- 服务端 `apps/server/src/modules/ai/` 下的 `provider.ts`、`candidate-stream.ts`、`validator.ts`、`service.ts`、`chat.test.ts`、`generation.test.ts`。
- 前端 `apps/web/src/api/ai.ts`、`apps/web/src/api/ai.test.ts`、`apps/web/src/components/workbench/use-ai-request.ts`、`apps/web/src/components/workbench/use-ai-request.test.ts`。
- 文档 `docs/接口契约.md`、`docs/milestones/06-planning/开发任务.md` 和本日志。

### 检查与自检结果

- `pnpm test apps/server/src/modules/ai apps/web/src/api/ai.test.ts apps/web/src/components/workbench/{use-ai-request,AiConversation,ai-canvas}.test.ts` 通过 8 文件 142 项。覆盖 SSE 和普通 JSON、长回复与转义、缺帧和输出上限、脱敏、非图标任务、彩色生成和修改、摘要与前端历史。Fastify 仍提示既有配置弃用。
- `pnpm typecheck`、`pnpm build` 通过，Vite 提示前端主包超过 500 kB。以上命令使用 `pnpm_config_manage_package_manager_versions=false`。
- 未调用真实付费模型，未执行正式 E2E 或浏览器验收。保留原有第五期、设计目录和里程碑索引等无关改动，不推送。
