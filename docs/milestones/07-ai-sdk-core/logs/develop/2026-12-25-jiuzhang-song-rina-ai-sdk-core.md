# 第七期 AI SDK 接入

- 角色：开发
- 人员：Rina
- 分支：master
- 里程碑：07-ai-sdk-core

## 2026-12-25 22:39 暂停开发

- 按已审查需求拆分开发任务.md，核对现有渠道请求和生成、编辑流。跳过设计仅限独立内核工作。更新 apps/server/package.json、apps/web/package.json、pnpm-lock.yaml，安装 Core 6.0.353 和 Vue 3.0.353 及配套依赖。
- 安装成功，核对依赖差异。按 Jove 要求暂停，尚未改业务代码、执行单测、类型检查或构建。开发现场未验证，不提交。
- 进行中｜依赖已安装｜数量与对话选项需求更新｜产品补充需求后交设计。

## 2026-12-25 23:00 接续全量开发与自检

- 开发 Rina，master，07-ai-sdk-core。依据产品定稿与 Jove 的独立开发指派继续。跳过设计前置环节，按定稿复用已有界面、按钮与反馈区，新增对话选择和恢复提示的视觉与交互仍待独立验证。
- 接续 `apps/server/package.json`、`apps/web/package.json`、`pnpm-lock.yaml`。共享包 `packages/shared/src/` 的 ai、ai-intent、ai-stream、index 更新数量意图、问答、补缺与错误契约。
- 服务端 `apps/server/src/diagnostics.ts` 与 `modules/ai/` 的 budget、provider、routes、service、candidate-stream、validator、public-reply 实现 Core 模型调度、协议适配、预算、脱敏、逐项校验去重和 UI 消息流。模型目录查询保留 HTTP。没有保留旧推理调用兜底。
- 前端 `apps/web/src/api/ai.ts` 和 `components/workbench/` 的 use-ai-request、AiConversation、AiWorkspace、ai-canvas、ai-workspace.css 使用 Vue Chat 和 DefaultChatTransport，移除两套前端读流逻辑及常驻数量栏。内联选择、保留部分正文、按原批次补缺，提案仍需确认。
- 同步本期开发任务、里程碑索引第七期行，以及 docs 下 README、接口契约、架构设计、部署与离线运行。核对新增本地链接和锚点。保留索引第五期链接及其他设计变动，不纳入本次提交。
- 自检结果：开发中首次运行发现预览函数与局部变量同名、SDK 调度后异步时序和旧协议断言差异（0/2），修正后服务端 114 项通过，复验清零。前端旧接口测试改用真实 Vue SDK，修正测试类型与编辑错误映射，类型检查通过。最终 `pnpm test` 增量 14 文件 220 项通过，范围为服务端 modules/ai 内 ai、catalog、chat、generation、sdk，shared 的 ai-intent，Web 的 api/ai、api/client、use-ai-request、AiConversation、ai-canvas、ai-selection、reasoning-effort、icon-rename。沿用 Fastify 弃用提示。
- 联通单测以 Fastify 注入和模拟上游覆盖 Vue Chat、实际服务和 Core。等待及超限调整未调用上游。四枚中断保留两枚，补两枚时重复一枚，再补一枚完成。另核对聊天中断、讨论与修改隔离、无效候选后续可用。模拟数据不能推断真实完整率、费用或时延改善。
- 开发检查：`pnpm typecheck` 与 `pnpm build` 通过。Vite 提示主包构建后 1383.21 kB，gzip 479.41 kB，超过 500 kB 分块警告阈值。未执行 E2E、付费对照、发布或推送。
- 待验证｜代码、契约和增量自检已完成｜预算预留为工程估算，保留单次手动恢复，SDK 不自动重试。具体阈值、付费与降级策略待产品确认｜独立测试核对四类真实渠道、桌面和移动端、键盘、停止、恢复及画布版本，产品确认后再做付费同模型对照。

## 2026-12-26 08:03 修复 QA07-01、QA07-02

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，按 Jove 授权及首轮独立报告中已确定的数量规则修复逻辑，界面与接口契约不变。两项首次发现均为 0/2。
- `packages/shared/src/ai-intent.ts` 的裸数字匹配误取尺寸，量词匹配先取到配色数。前后端共用的判断现在仅在提取枚数时排除尺寸和配色等描述，优先识别明确的“枚”。保留原提示词、文字确认、超限判断与补缺流程。
- 新增回归覆盖 `test/unit/packages/shared/ai-intent.test.ts`、`test/unit/apps/web/components/workbench/use-ai-request.test.ts`、`test/unit/apps/server/modules/ai/sdk.test.ts`。修复前新增检查复现两项问题。修复后“生成24像素的太阳图标”只询问 1–4 枚，无超限提示及上游生成调用，回答后沿用尺寸。“帮我生成三种配色的四枚太阳图标”一次请求保留完整原文，模拟上游指令为四枚，收到四枚。两项开发自检均通过，复验失败计数均为 0/2，独立复验待测试确认。
- 自检结果：`pnpm test` 增量覆盖服务端 modules/ai、Web 的 api/ai、use-ai-request、ai-canvas、AiConversation、ai-selection 和共享 ai-intent，共 11 文件 205 项通过，含普通聊天、文字回答、超限与断流补缺。保留 Fastify 弃用提示。`pnpm build:packages` 和 shared、server、web 的 typecheck 通过。未执行 E2E、真实模型调用或推送。保留测试角色和其他原有改动。
- 待验证｜QA07-01、QA07-02 已修复并通过开发自检｜等待独立复验｜测试角色用报告两条原文复验并回归 03、04、05，核对请求次数、上游原文、目标数量及补缺。
