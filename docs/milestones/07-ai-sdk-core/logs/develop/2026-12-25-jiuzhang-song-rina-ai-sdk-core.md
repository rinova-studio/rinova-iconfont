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

## 2026-12-26 08:17 修复桌面多轮对话 QA07-03、QA07-04

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 已按第三轮报告限定修复范围，恢复现有数量决策和最新消息跟随，不调整界面方案、其他体验建议或接口契约。两项首次发现均为 0/2。
- QA07-03：`packages/shared/src/ai-intent.ts` 曾把“推荐”直接当作讨论信号，阻止明确执行指令进入数量决策。修复前共享解析和 SDK 注入单测复现。现区分按推荐方案画图与普通建议、疑问和否定。使用已有数量提问、原请求快照和回答机制。未确定数量时返回 1–4 枚选项，不请求上游。模拟渠道验证回答后只请求一次，保留前两轮方案和无字要求。
- QA07-04：`apps/web/src/components/workbench/AiConversation.vue` 和同目录 `ai-canvas.ts` 修正任意滚动都进入回看、发送时未重置跟随的问题。发送后在 DOM 更新时定位最新消息，流式增长、决策、进度和完成时保持跟随。用户主动上滚后暂停，返回底部、点击最新消息或再次发送时恢复。单测模拟长对话位置重置与回看，未在原浏览器重演触发位置重置的具体事件。
- 自检结果：回归单测改动位于 `test/unit/` 下的 `packages/shared/ai-intent.test.ts`、`apps/server/modules/ai/sdk.test.ts` 和 `apps/web/components/workbench/{use-ai-request,ai-canvas}.test.ts`。`pnpm test` 增量覆盖服务端 modules/ai、Web 的 api/ai、use-ai-request、ai-canvas、AiConversation、ai-selection 和共享 ai-intent，11 文件 210 项通过。两项开发自检复验失败计数均为 0/2。
- `pnpm build:packages`、shared/server/web 类型检查和 Web 构建通过。沿用 Fastify 弃用及 Vite 主包体积提示。未运行 E2E、手机实测或真实模型，未操作 Edge 留存作品。保留测试角色的报告、日志及其他改动，未推送。
- 待验证｜两项修复和开发自检完成｜桌面真实交互待复验，手机暂缓｜独立测试在新对话复验原话、点选和文字接续、发送等待、流式进度、结束及主动回看，勿覆盖原作品。

## 2026-12-26 08:36 接续第三、四轮桌面对话专项

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，按 Jove 明确授权直接落实第三、四轮反馈及已选 Markstream Vue，复用现有组件与确认流程。核对 D1–D4 和测试日志。独立测试 QA07-03 因省略人称仍失败记 1/2，QA07-04 已通过清零 0/2。本次开发自检通过，独立复验前保留测试侧计数。
- `packages/shared/src/ai-intent.ts`、`apps/server/src/modules/ai/{service,provider}.ts`：推荐采纳原来必须有“你”，仅返回数量问句的渠道也可能缺少决策。改为识别采纳方案的执行语句，在简短确认且有上一轮回复时兼容独立数量问句。沿用原方案和补充限制。零枚、范围、超限均待调整。建议先给结论，已定细节不反复问。只接受明确的公开推理摘要，排除私有、签名及加密项。
- `apps/web/package.json`、`pnpm-lock.yaml` 及 Web 的 `components/workbench/ai-markdown.ts`：按需加载 markstream-vue 2.0.41。使用其流式 Markdown 语法树和固定 Vue 标签按帧渲染，禁用原始 HTML 和自动链接，链接及资源只展示文字。检查未闭合语法与恶意输入的渲染结果。
- Web 的 `components/workbench/{AiWorkspace.vue,AiConversation.vue,ai-canvas.ts,ai-workspace.css,use-ai-request.ts}`：提交时清空已发送内容，点选、补缺、失败恢复及重试保留后续输入。展示真实事件、耗时和候选进度，与主动回看兼容。待确认图形独立保留，讨论沿用预览，继续修改以预览为基准。仅在明确接受时将最终预览加入本地版本，放弃回到已确认图形。保留原版本和后续对话，确认区提供 16px 辨识提示。
- Web 的 `views/{HomeGalleryView,ProjectWorkbenchView}.vue` 增加先选项目的入口、区分无候选退出提示。同步本期开发任务及 `docs/{架构设计,接口契约}.md`。测试报告、专项用例、测试日志和原有设计改动均不纳入提交。
- 自检结果：`pnpm test` 增量 15 文件 232 项通过，覆盖 server/modules/ai、Web 的 api/ai、use-ai-request、ai-canvas、AiConversation、ai-selection、ai-markdown、icon-rename、HomeGalleryView、ProjectWorkbenchView、共享 ai-intent。回归改动位于 `test/unit/` 的 apps/server/modules/ai/sdk、apps/web/components/workbench/{ai-canvas,ai-markdown,use-ai-request} 和 packages/shared/ai-intent。模拟验证两种原句、无上游提问、点选与文字一次接续、连续非法数量、迟到隔离、公开摘要、预览接受和放弃、输入保留、长对话跟随及 Markdown 安全边界。
- `pnpm typecheck` 和 `pnpm build` 通过。独立 Markdown 文件 460.66 kB，gzip 152.77 kB。主包 1388.21 kB，gzip 481.25 kB，仍有 Vite 分块及 Fastify 弃用提示。未运行 E2E、真实模型或手机实测，未操作 Edge 留存作品，未推送。
- 待验证｜本步实现、增量自检与契约同步完成｜独立桌面复验及真实渠道表现待核对，手机真机暂缓｜测试在新会话复验 D1–D4、连续编辑与放弃、Markdown 流式跟随和资源隔离，保留原作品。

## 2026-12-26 09:10 第五轮缺陷与结构化动作

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 已明确确认全面移除自由文本判断规则并处理第五轮三项反馈。核对第五轮报告与专项矩阵。QA07-05、QA07-06、QA07-07 均为首次 0/2，独立复验前保留计数。
- QA07-05、QA07-06 原来由前后端分别按文字推断创作、枚数或改图，造成普通照片进入 0/1 补缺、已有画布的网页交付被当作编辑失败。废弃词表与数量问句补猜。共享包 `src/{ai-intent,ai}.ts` 定义动作、当前问题与显式事件校验。服务端 `src/modules/ai/{model-action,service,validator,candidate-stream,public-reply}.ts` 通过现有 Core 与私有渠道取得完整动作，校验适用范围、参数、终止原因和 SVG。只展示公开正文与摘要。聊天和编辑同轮复用，文字明确数量后重新核算候选预算。模型不能确认替换、入稿、发布或接受版本。
- 服务端 `src/diagnostics.ts` 和 `src/modules/ai/{provider,routes}.ts` 分别统计模型调用与其中的候选请求。Web 的 `src/api/ai.ts` 与 `src/components/workbench/{use-ai-request.ts,AiWorkspace.vue}` 传递上下文和用户事件，文字答复交模型判断。只有实际候选请求建立进度，等待期间无补缺。替换首枚前保留原批次和手调，点击确认才执行替换请求。
- QA07-07 原来沿用 V1 造型描述，接受连续预览时仅保留末次标题。Web 的 `src/utils/svg.ts` 和 `src/components/workbench/{ai-canvas.ts,AiWorkspace.vue,AiConversation.vue}` 按当前图形提取配色，版本标题保留连续摘要，不修改用户设置的名称、标识及原版本。
- 同步 `docs/{架构设计,接口契约}.md` 与本期开发任务。单测更新 `test/unit/packages/shared/ai-intent.test.ts`、`test/unit/apps/server/modules/ai/{ai,catalog,chat,generation,model-action,sdk}.test.ts` 及 `test/unit/apps/web/components/workbench/{ai-canvas,use-ai-request}.test.ts`。原语句移入模拟协议矩阵。初次类型检查提示旧规则导入，已迁移。提示格式调整时单测发现缺明确生成字段，已修正。
- 自检结果为 `pnpm test` 增量 17 文件 353 项通过。范围含上述测试及 Web 的 api/ai、utils/svg、AiConversation、ai-selection、ai-markdown、icon-rename、HomeGalleryView、ProjectWorkbenchView。覆盖照片、网页、换题再创作、讨论和编辑、越权或截断动作、数量与预算、正文分片脱敏、点击和文字、延迟响应、替换、补缺、版本接受与恢复。模拟渠道验证协议与执行边界，真实语义判断仍需复验。
- `pnpm typecheck`、`pnpm build` 通过。沿用 Fastify 弃用和 Vite 主包体积提示（1387.62 kB，gzip 480.42 kB）。未执行 E2E、真实模型或手机实测。未操作 Edge 原作品，保留测试报告、用例、测试日志及其余无关改动，未推送。
- 待验证｜结构化动作与第五轮三项开发自检通过｜旧用例 03、QA07-01、QA07-02 统计所有上游请求，与文字需模型判断冲突，未修改验收标准｜测试角色协调计数口径后复验，分别记录模型总调用和候选请求，核实真实渠道、否定与追问、换题、版本保护和恢复。

## 2026-12-26 09:39 第六轮数量复核、格式兼容和 Debug

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 已确定模型负责语义判断、服务端严校验和工作台可选诊断。核对第六轮报告和专项矩阵，QA07-03 回归 1/2，QA07-08 首次 0/2，QA07-05 至 07 本轮样本通过。未改测试计数、验收标准或测试角色文档。
- QA07-08 的 17/55 含重试。09:09:58 那轮脱敏事件为 HTTP 200、end_turn、输出 466 token、parse 阶段 format、1 次模型判断和 0 次生成，旧记录不足以确定错误分支。未读取凭据、重放请求或留存原文。服务端 `src/modules/ai/{service,model-action,public-reply,output-format,candidate-stream,validator}.ts` 对历史助手正文统一封装，兼容明确首行后的 Markdown 与完整 JSON 围栏。拒绝未声明正文、重复键、非法结构和越权动作，保留候选逐枚校验与中断恢复。
- QA07-03 原先把模型给出的目标数直接用于生成。共享包 `src/{ai-intent,ai-debug,ai-stream,ai,index}.ts` 定义语义分类、确认、复核和脱敏诊断契约。撤除中间方案中按数字或原文匹配确认枚数的逻辑。首次结合上下文判断，拟生成且数量合法时使用相同模型、渠道及档位，仅提供最新输入和答数状态复核。两个结果均确认相同候选数才继续。缺数、歧义、冲突或主体数等先问 1–4 枚，格式或传输错误停止。显式事件沿用类型化参数，替换与入稿仍需用户操作。
- 服务端 `src/diagnostics.ts` 和 `src/modules/ai/{budget,provider,routes}.ts` 逐次计算预算与用量，区分模型调用和候选请求。仅当前已授权流按需附带瞬时阶段、停止原因、类别、白名单字段与位置。Web 的 `src/api/ai.ts` 和 `src/components/workbench/{use-ai-request.ts,AiWorkspace.vue,AiConversation.vue,AiDebugPanel.vue,ai-workspace.css}` 提供默认关闭的 Debug 与按请求查看，最近 30 条留在内存，关闭、换账号、切换批次或退出清除。同步 `docs/{接口契约,架构设计}.md`、本期开发任务并核对链接。
- 增量单测修改 `test/unit/apps/server/modules/ai/{ai,chat,model-action,sdk}.test.ts` 与 `test/unit/apps/web/components/workbench/use-ai-request.test.ts`。自检发现 SDK 回调可能把未授权字段传给面板，已在回调显式校验，回归通过。模拟 Anthropic 的正常结束、配色追问两个标点版本、公开正文、围栏、非法动作和候选，模拟 SDK 跨端复核不一致、格式失败、截断、补缺和 Debug 隔离。数量样本包括画一架飞机、两架同框、两枚各有三架、24px、三色四枚、推荐和默认、中文与英文自然数量。
- 自检结果为 `pnpm test` 增量 17 文件 390 项通过，含服务端 AI 模块、共享 ai-intent、Web api/ai、utils/svg、use-ai-request、ai-canvas、AiConversation、ai-selection、ai-markdown、icon-rename、HomeGalleryView 和 ProjectWorkbenchView。`pnpm typecheck` 与 `pnpm build` 通过，保留 Fastify 弃用和 Vite 主包体积提示（1395.16 kB，gzip 483.49 kB）。未执行正式 E2E、真实模型或真机操作，未动 Edge 作品，未推送。
- 待验证｜第六轮开发自检通过，模拟输出只验证协议和执行边界｜同一模型可能两次误判一致，复核增加延迟和用量，旧日志无法确认全部失败同因｜测试角色按开发任务复验原配色、夜航、数量边界、生成与补缺，检查 Debug 和跨会话隔离。分别记录判断与生成，文字确认通常总计 3 次模型调用、1 次候选请求，保留旧上游计数口径待协调。

## 2026-12-26 10:04 第七轮公开正文与侧边 Debug

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 已明确要求增加当前请求公开正文、错误定位和侧边悬浮入口。核对第七轮报告及专项矩阵。QA07-08 有 4/65 次 end_turn 后 json_syntax/root，偏移 42、63、81、35。未记录历史原文，无法追溯失败字符。本步只增加诊断，不调整正常解析、意图、数量、动作或恢复规则。QA07-08 复验 1/2、QA07-02 回归 1/2、QA07-03 清零 0/2 均沿用测试结论。
- 共享包 `src/{ai,ai-debug,ai-stream}.ts` 定义双开关和独立瞬时输出。服务端 `src/diagnostics.ts` 与 `src/modules/ai/{debug-output,provider,model-action,output-format,routes}.ts` 仅在当前授权流显式订阅后，按调用收集 Core 公开 text-delta。记录真实解析范围和固定语法原因，输出与阶段分离。私有推理不参与采集，不回传系统输入、凭据、请求头或异常对象。对受保护或超容量结果整段隔离，未做片内替换。连接中断、主动停止可能无最终诊断。原文不写持久存储或日志。
- Web 的 `src/api/ai.ts` 与 `src/components/workbench/{use-ai-request.ts,AiDebugPanel.vue,AiDebugOutput.vue,ai-debug-output.ts}` 按请求和调用展示原文、实际解析输入与有序片段，纯文本显示非法 HTML 和 SVG。位置按 UTF-16 对齐，区分解析器偏移和缺失时的推算值。阶段用量按调用标注，等待时间提示最近事件，画布编辑单列提案状态。关闭、换用户、切批次或销毁后清理并拒绝迟到数据。原请求继续按原流程执行。
- `src/components/workbench/{AiWorkspace.vue,AiConversation.vue,ai-workspace.css}` 移除顶部入口。按钮使用独立悬浮侧轨。宽度按工作区容器计算，满 1160px 展开独立面板列，窄屏使用消息与输入之间独立滚动行。同步 `docs/{接口契约,架构设计}.md`、本期开发任务并核对工作台消息流链接。
- 单测更新 `test/unit/apps/server/modules/ai/{ai,chat,sdk}.test.ts` 和 `test/unit/apps/web/components/workbench/{AiConversation,use-ai-request}.test.ts`。模拟正常结束后非法控制字符、转义、引号、拼接、围栏与截断，核对原分片、行列、三次调用归属、失败可查、隔离鉴权、敏感内容、迟到、退出及布局契约。初次类型检查发现 SDK 回调类型未包含 transient，已按运行时字段守卫并通过跨端模拟验证。
- 自检结果为 `pnpm test` 增量 17 文件 409 项通过，含服务端 AI 模块、共享 ai-intent、Web api/ai、utils/svg、use-ai-request、ai-canvas、AiConversation、ai-selection、ai-markdown、icon-rename、HomeGalleryView 和 ProjectWorkbenchView。`pnpm typecheck`、`pnpm build` 通过，核对构建产物中的容器和网格样式。保留 Fastify 弃用与 Vite 体积提示（主包 1401.88 kB，gzip 486.11 kB）。未运行 E2E、浏览器或真机，未调用真实模型，未触碰 Edge 作品、独立测试资料或其他未提交改动，未推送。
- 待验证｜Debug 公开输出及侧边布局开发自检通过｜旧失败根因未确定，QA07-02 另待处理，布局仅做静态与构建核查｜测试角色开启 Debug 后复验原配色、翻译和画布路径，检查宽窄布局、软键盘、滚动、关闭后隔离。仅记录必要的失败类别与位置，调试后关闭。

## 2026-12-26 10:37 第八轮换题、异常判断与候选恢复

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 明确要求按第八轮失败路径修复并增强 Debug。核对最新未交测试报告、专项矩阵 H1–H5 及本地服务诊断白名单字段。保护未提交报告、用例、测试日志、设计改动和 Edge 留存作品。
- QA07-09 旧数量问题的 prompt 留下星星，换题作为 answer，点击继续携带旧题，文字又会覆盖新答复。工作台现在冻结问题对应历史，在新题重绑要求，展示待画主题，点选、文字答数与补缺沿用同一快照。按模型结构化 context 与数量分类处理，不使用自然语言词表。原问题缺少换题标记及分类或模型误判时仍需真机观察。
- QA07-08 安全记录核对 #33 和 #44 为 schema/root，仅后者由报告确认夹带候选。#43 位置 94 后跟正文及 SVG。按最小样本模拟两种混入，丢弃全部首答，仅允许一次独立重判，仍须动作、数量复核及权限校验，不复用夹带图形。保留首次异常与最终结果，最多增加一次模型调用。#38 和 #39 命中 unsafe_text/reply，正文安全拒绝单列，并给出校验字段内位置。未放松安全规则。
- QA07-10 服务端 #52 耗时 46078 ms，12784 帧，3 次模型调用中 1 次候选，max_tokens、输出 12544/12544、合格和拒收均为 0，无首段时间及推理 token 数据，不能断言消耗去向。高推理共享且无自定义推理预留时在部署约束内优先留 16384，简化重复主体几何，候选首段等待上限取 25 秒。该选择可能提前终止慢渠道，不保证整轮耗时。多枚任务触顶或首段超时且零成果时仅手动逐枚补齐，累计目标不变，原成果保留。
- 夜航纸飞机 #13、#14 仅留 svg_check 和最后一项索引，无法追证旧拒收具体规则。新增逐枚校验明细和补缺规则码，按可得性显示真实数值、限制、图形位置、修复和去重。Debug 按请求展示本地输入、实际出站业务消息及参数、估算、额度、分片、解析输入、触顶来源、阶段耗时和用量，区分流前拒绝、停止和重试。仅当前授权流临时展示，保护指令、密钥和私有推理，关即清空，不持久化原文。
- 改动范围为 packages/shared/src/{ai,ai-debug,ai-intent,ai-stream}.ts，apps/server/src/diagnostics.ts 和 modules/ai/{budget,debug-output,model-action,output-format,provider,routes,service,validator}.ts，apps/web/src/api/ai.ts 及 components/workbench 下 use-ai-request.ts、AiConversation、AiWorkspace、AiDebugPanel、AiDebugOutput、AiDebugEvidence。同步 docs/{接口契约,架构设计}.md 和本期开发任务，核对工作台消息流、模型预算链接。
- 单测改动 test/unit/apps/server/modules/ai/{chat,generation,round-eight}.test.ts 及 test/unit/apps/web/components/workbench/use-ai-request.test.ts。pnpm test 增量 18 文件 425 项通过，覆盖服务端 AI、共享 ai-intent、Web api/ai、utils/svg、use-ai-request、ai-canvas、AiConversation、ai-selection、ai-markdown、icon-rename、HomeGalleryView 和 ProjectWorkbenchView。pnpm typecheck、pnpm build 通过，保留 Fastify 弃用和 Vite 主包体积提示（1413.34 kB，gzip 490.61 kB）。未跑 E2E、浏览器或真机，未请求真实模型，未推送。
- 待验证｜第八轮开发自检通过，未验收｜真实渠道输出、语义准确率、首段时限、图形质量和跨会话隔离需独立复验，旧总调用计数口径待协调｜测试角色在当前 Edge 原渠道高推理复验 H1–H5，独立记录首次异常、恢复、候选请求与实际交付。

## 2026-12-26 10:57 第九轮 QA07-11 夜航纸飞机交付

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 已明确按第九轮报告修复交付、诊断与恢复。核对未提交报告、I1–I4 和服务端诊断的时间、用量、阶段与计数字段。未修改独立测试文件、Edge 作品、配置和无关改动。
- #29 服务端 3127 ms，685 帧，候选 end_turn、输入 2271、输出 466、empty/root。报告确认公开输出 0 片。#30 候选在 25005 ms 首段超时，5928 帧，未见终止原因，0 为当时上报值。#31 生成阶段收到 reply 带候选，scope/action。三次估算输入分别为 4910、4991、4991。旧出图链路重复提供整段历史中的 reply 动作，混入无关讨论和编辑协议。可证输入污染，无法证明渠道空正文、真实耗时或推理消耗的具体成因。
- 将出图和补缺改为单条业务消息，独立候选协议。判断阶段仍读完整工作台上下文，historyTurns 只控制最近 0–2 轮设计参考，未标注时长历史默认留一轮。工作台显示绑定参考，换题、文字确认、补缺和替换沿用对应快照。预算按实际模型输入规划，未延长 25 秒或增加自动调用。新增 empty_output、candidate_action、refused，记录调用帧、可识别公开文本帧与长度、终止状态、最近用量，保留原始异常和后续人工补齐的独立记录。多枚零成果空正文或动作错误允许手动逐枚补齐。
- 旧 outline 汇总了严格校验、路径解析、描边及空图。#33 与短会话 #44 仅能证实汇总规则，不能追溯具体图元。引擎改用类型化错误，白名单投影规则、元素序号、属性、路径偏移或变换后线宽，不输出底层异常。保留安全检查、有效图形和去重，补缺带回规则并约束为更简洁的几何。模拟虚线、坏路径、未知属性与外链分别验证，注入描边错误验证线宽。
- 改动 packages/shared/src/{ai-intent,ai-stream,ai-debug}.ts、packages/svg-engine/src/{index,stroke-outline}.ts、apps/server/src/diagnostics.ts 与 modules/ai/{debug-output,model-action,provider,routes,service,validator}.ts、apps/web/src/api/ai.ts 与 components/workbench/{use-ai-request.ts,AiConversation.vue,AiWorkspace.vue,AiDebugEvidence.vue,AiDebugPanel.vue}。同步 docs/{架构设计,接口契约}.md 和本期开发任务，核对工作台消息流链接。
- 更新 test/unit/apps/server/modules/ai/{chat,model-action,sdk}.test.ts、test/unit/apps/web/components/workbench/use-ai-request.test.ts、test/unit/packages/svg-engine/stroke-outline.test.ts。pnpm test 增量 21 文件 476 项通过，含服务端 AI、共享意图、SVG 净化与轮廓、字体编译、Web API、工作台、SVG 工具、首页和项目工作台。首次类型检查发现 findLast 超出现有目标，已改为兼容查询。pnpm typecheck 和 pnpm build 最终通过。保留 Fastify 弃用和 Vite 主包体积提示（1416.36 kB，gzip 491.74 kB）。未跑 E2E、真实模型或真机，未推送、未归档。
- 待验证｜QA07-11 开发自检通过，尚未验收｜模型选择引用可能遗漏更早限制，真实首段和首答有效率未知，旧 outline 无法归因｜独立测试按 I3 长短会话对比，确认输入无无关任务，核对推荐构图、首答与手动补缺、逐项证据和已有成果，回归 I1、I2、I4 及 QA07-08。

## 2026-12-26 11:33 第十轮交付、上下文、模型规格与缓存统计

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 已确认本轮修复、自动压缩、环位置和样式、models.dev 离线规格与缓存统计。先核对第十轮报告、专项 J1–J3 与服务端白名单诊断字段，未写入独立测试文档、其他里程碑、已有作品和部署配置。
- #27、28 引用 3、4 轮被原 schema 上限 2 拒绝。模型的历史引用只控制设计参考，当前窗口最多 8 轮，后续答数、点选、补缺绑定一致，数量和权限校验未变。#3 与 #31 均为正常终止后 JSON 解析异常，报告与日志对应偏移 85 和 40。只恢复无选项公开 reply 的正文换行和换行后追加的纯文本，保留首次语法位置与恢复类型，混合动作及截断不执行。
- #15、16、21、23 均 HTTP 200，约 25 秒、6590 / 6490 / 6099 / 6743 帧、无公开正文和终帧。无法由帧数反推私有思考或最终用量。改为单次流式调用 30 秒连续无有效进展或总计 180 秒保护，摘要 15 / 30 秒。保留停止、已有成果和手动恢复。模拟 35 秒才出正文、仅心跳、持续进展至总限、主动停止。
- 满 8 轮或预估达到 85% 时用同模型增量压缩，单次至多 1 次摘要和 4 次业务调用。原聊天可回看。按会话与候选分支保留摘要范围，首条及模型选取的原话最多 12 条，版本与提案状态另传。失败回退有限原话并提示。摘要质量和引用仍取决于模型，过长内容可能受限或被预算拦截。
- 读取 models.dev 公开响应 330 家、10840 条记录。按有效端点和额度精简为 298 家、8948 条，保留 MIT 许可与更新工具。相同来源两次构建快照字节一致，离线加载服务端产物核对私有中转 deepseek-flash 仅匹配原厂参考，标称上下文 1048576，输出 393216，记录日期 2026-12-14。真实目录有 5 条同名记录，渠道额度不同。首次单测揭示 MiniMax 下另有 DeepSeek-Flash，收紧为原厂系列及精确 ID。同名参考不改变部署硬限制和输出参数。
- 连续实线环位于模型选择器前，窄屏隐藏强度标签。实际单次输入与已知容量决定弧，标称值和未知清楚区分。缓存按协议拆分，Anthropic 的普通输入、读和写互斥，OpenAI 的输入含缓存，DeepSeek 命中及未命中去除重复别名。原生 OpenAI 开启流式用量尾帧。SDK v6 正常终态读取 inputTokenDetails，未完成只用最近上报。单次用量及 Debug 共用明细，缺失、零值和分母分开，不改变缓存策略。
- 改动 apps/server/src/diagnostics.ts 与 modules/ai/{budget,catalog,context,debug-output,input-usage,model-action,model-specs,output-format,provider,routes,service}.ts、model-specs.json，scripts/{models.dev.LICENSE,update-model-specs.mjs}，packages/shared/src/{ai,ai-context,ai-debug,ai-intent,ai-stream,index}.ts，apps/web/src/api/ai.ts 与 components/workbench/{AiConversation.vue,AiWorkspace.vue,AiDebugEvidence.vue,AiDebugOutput.vue,AiDebugPanel.vue,ai-context.ts,ai-workspace.css,use-ai-request.ts}。同步 docs/{架构设计,接口契约}.md 与本期开发任务，核对文档和许可链接。
- 单测改动 test/unit/apps/server/modules/ai/{catalog,chat,model-specs,round-eight,sdk}.test.ts 及 test/unit/apps/web/components/workbench/{AiConversation,ai-context,use-ai-request}.test.ts。修正状态接口可选模型数组的测试类型。pnpm test 增量 20 文件 467 项通过，含服务端 AI、共享意图、Web API、工作台、SVG 工具、首页和项目工作台。pnpm typecheck 和 pnpm build 通过。保留 Fastify 弃用和 Vite 主包体积提示（1424.93 kB，gzip 494.94 kB）。未请求真实模型、未做浏览器或真机验收，未跑 E2E、未推送、未归档。
- 待验证｜开发自检通过，尚未验收｜渠道实际窗口、缓存字段、真实首答成功率、摘要完整性与小屏显示尚需复验｜独立测试按 J1–J3 及本轮开发任务核对长对话、缓存计数、换题与隔离，分别记录首答、恢复和最终交付。

## 2026-12-26 11:49 输入区及当前会话窗口

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 已指定两张参考、布局、交互与计量口径。保留独立测试未提交记录和设计整理现场。
- apps/server/src/modules/ai/{service,context,budget}.ts、packages/shared/src/{ai,ai-context}.ts、docs/接口契约.md 共用发送编码和估算。仅下发各模式指令估算数，每消息按 UTF-8 字节除二向上取整加 6。按当前分支下次正常输入前的历史与画布计算，包含完整回复、压缩背景和空输入包装。无工具。未预测未来压缩和服务端 SVG 修复，不扣预留或缓存。单次数据仍见 Debug。
- apps/web/src/components/workbench/{AiWorkspace.vue,AiConversation.vue,ai-context.ts,ai-workspace.css} 共用圆角容器，快捷建议折入左侧加号，特殊操作保留。右侧连续环、模型、强度与发送停止同排。Reka 浮窗优先上方，保留来源、未知和摘要。
- 自检结果：首次类型检查指出旧单次口径用例，更新 test/unit/apps/web/components/workbench/{ai-context,AiConversation}.test.ts 和 test/unit/apps/server/modules/ai/catalog.test.ts 后 pnpm test 增量 8 文件 243 项通过，含 70% 和 90% 两侧，pnpm typecheck、pnpm build 通过，Vite 大包提示保留。核对差异及契约。未跑 E2E、未推送。
- 待验证｜独立测试后续核对 K4、明暗与窄屏、浮窗点外和 Esc、停止与软键盘、跨分支摘要及真实模型。Jove 另授权下一步独立修复 QA07-08。

## 2026-12-26 11:54 上下文浮窗显示修正

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 真机截图及简化要求明确。检查编译后 CSS 和 Reka Popper 属性转发，外层 scoped 规则依赖宿主标记，截图中子元素生效而浮层尺寸、背景和边框失效。原 8px 距离只避开环，未避开输入正文。
- apps/web/src/components/workbench/{AiConversation.vue,ai-context.ts} 将样式绑定到原生子节点，宽度最多 318px，避开整个输入框。精确值与来源移入悬停提示，摘要或原话存在才有入口。K、M 简写，极低非零占比显示不足 1%，剩余遇舍入相同显示总量减已用。
- 自检结果：test/unit/apps/web/components/workbench/{AiConversation,ai-context}.test.ts 增量 2 文件 17 项通过，pnpm typecheck、pnpm build 通过，最终去掉多余说明后重跑 17 项和 Web 构建通过。核对差异，保留 Vite 体积提示，按差异分离同文件中尚未提交的协议变更。
- 待验证｜独立测试复核实际 Portal、深浅色、小屏碰撞、浮窗开关和快捷建议。未操作真机、未跑 E2E、未推送。

## 2026-12-26 11:56 QA07-08 独立正文调用

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 明确解除 2/2 暂停并指定协议分离。核对第十、十一轮与 J1–J3、K1–K4。第十一轮 #15 正常结束，公开 JSON 字符串内 fill 属性未转义，第 707–708 片交界、偏移 1261 失败。旧提示同时提供两种格式，历史反复示范带正文的动作。无法据此断定上游原始传输。
- apps/server/src/diagnostics.ts、modules/ai/{budget,debug-output,model-action,output-format,provider,public-reply,service}.ts 与 packages/shared/src/{ai-context,ai-debug,ai-intent}.ts。历史按角色保留原文，正常聊天动作只要求 respond，严格通过才单独调用同模型原生正文。正文不走 JSON、执行、重判或出图路径，保留结束帧、保护、预算、停止和前缀检查。Ollama 仅正文移除强制 JSON。旧合法回复及限定恢复兼容，不增加引号修补或自动重试。普通聊天通常两次调用，增加等待与输入成本。
- apps/web/src/components/workbench/{AiDebugEvidence.vue,AiDebugOutput.vue,AiDebugPanel.vue,ai-context.ts} 同步原文历史估算，Debug 区分判断、正文、复核、生成和摘要。同步 docs/{架构设计,接口契约}.md 及本期开发任务，核对差异和链接。
- 自检结果：test/unit/apps/server/modules/ai/{chat,model-action,round-eight,sdk}.test.ts 增补空画布、画布及选区、多轮、跨片引号、尾随换行、JSON 示例、禁止正文动作、混合判断拒绝、预算中止及 SDK 原生流与非流式路径。pnpm test 增量 14 文件 457 项通过，pnpm typecheck 与 pnpm build 通过。Fastify 弃用及 Vite 大包提示保留。未请求真实模型、未跑 E2E、未推送、未归档。
- 待验证｜交独立测试按开发任务复验。真实模型可能偏离短动作协议，旧格式仍可能失败。核对首次交付、延迟、安全拒绝和手动恢复，开发自检不替代验收。独立测试未提交记录及其他里程碑改动未纳入。

## 2026-12-26 12:15 QA07-13 多轮咨询误拒与摘要降级诊断

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 已授权按第十二轮结果继续开发。对照 L1–L4、报告与本机 46 条终态诊断。#38 客户端关闭、无公开字符。#39、#40 均单次 chat、24 个公开字符、end_turn，面板确认为 unsupported，平台直接返回固定能力提示。#41、#43 成功进入 reply。不能证明由停止引起。#4 为 reply 安全检查 unsafe_text / embedded。#22 摘要偏移 284 见测试记录，终态 edit 没保留先前降级原因。
- apps/server/src/diagnostics.ts、modules/ai/{model-action,budget,context,debug-output}.ts、packages/shared/src/{ai-context,ai-debug}.ts。区分对话格式和实际作品交付。只在有保留消息、初判 unsupported 时让模型仅看最新消息做一次独立复核，不能授权任何动作。复核正常只可维持限制或进入独立正文。无词表、无循环，追加调用会增加用量和延迟。保留严格摘要解析与原话降级，不修补尾逗号。终态记录首次动作、复核及摘要状态和偏移，排除自由文本。
- apps/web/src/api/ai.ts、components/workbench/{AiDebugEvidence,AiDebugOutput,AiDebugPanel}.vue 分列能力复核和结果，安全提示涵盖内嵌动作对象。保留浮窗与正文协议。同步 docs/{接口契约,架构设计}.md 及本期开发任务，核对链接和差异。
- 自检结果：test/unit/apps/server/modules/ai/{generation,model-action,round-eight,sdk}.test.ts 覆盖多轮误拒恢复、维持限制、错误与越权复核、正文安全、摘要失败后成功的终态诊断及脱敏。首次类型检查发现动作联合类型推断过宽，明确 AiAction 后 pnpm typecheck 和 pnpm build 通过，最后补充首次与重复咨询差异后服务端类型检查通过。pnpm test 增量 14 文件 465 项通过。保留 Fastify 弃用及 Vite 包体积提示。未请求真实模型、未跑 E2E、未推送、未归档。
- 待验证｜交独立测试按 L4 及开发任务复验。判断和能力复核仍可能同时误判，摘要格式仍有失败可能。保持第十二轮测试现场和无关改动。

## 2026-12-26 12:29 QA07-08 普通文章只读交付与多数字判断

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 已授权第十三轮后继续修复。对照 L4、测试记录和服务端诊断，#2、3、21 均单次 chat 正常 end_turn，1217、1818、1618 个公开字符，not_object。报告记录原文直接为文章，旧路径只接受结构化动作或带标记回复。#31 初判 ask_count，conflict 来自面板记录，之前落盘未含分类。
- apps/server/src/modules/ai/{model-action,output-format,routes,service}.ts、diagnostics.ts 首次判断正常结束后，仅对明确自然文章做整段保护与公开文本检查，直接交付无选项文字。无语义词表，不执行、不补发、不预览未校验文章。数量判断与复核强调不同数字的限定对象，出图提示按总数分配不同配色，保留数量一致性和歧义追问。落盘记录当前调用的数量分类及可用数量。
- packages/shared/src/ai-debug.ts、apps/web/src/components/workbench/{AiDebugEvidence,AiDebugOutput}.vue 同步 firstIssue、plain_reply 与整段证据。同步 docs/{接口契约,架构设计}.md 和本期开发任务，核对差异及引用。
- 自检结果：test/unit/apps/server/modules/ai/{chat,generation,model-action,round-eight,sdk}.test.ts 覆盖模拟同长度文章、原生 SDK、断流、安全拒绝、混合动作、复核与摘要隔离、日志脱敏和多数字。首轮旧用例将普通问句与畸形对象同判失败，拆分为只读交付且无数量授权，以及畸形字段拒绝。最终 pnpm test 增量 14 文件 483 项、pnpm typecheck、pnpm build 通过，保留 Fastify 弃用及 Vite 大包提示。未跑 E2E、未推送、未归档，独立测试现场未改。
- 待验证｜交独立测试复验两种标点、画布和多数字。原文只在临时面板，本次仅模拟结构和长度。只读恢复要等终帧，结构不明确仍可能失败，模型可能继续多问或配色分配不符，未做真机验收。

## 2026-12-26 12:47 QA07-09 反向换题与超限追问

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 授权针对第十四轮继续修复。核对专项矩阵、报告和诊断，#17–19、#25–27 均由太阳经范围改五枚星星，generate 遇 count_range 直接发无主题选项，客户端丢弃最新答复。#28 点 2 枚后实际请求太阳，测试已停止，未断言图形。
- apps/server/src/modules/ai/{model-action,service,budget,routes,debug-output}.ts、diagnostics.ts 与 packages/shared/src/ai-{intent,stream,debug,context}.ts 在数量分支前判断关系。缺失或冲突才独立复核一次，仅比较两条要求，严格限定关系，无执行权限。Debug 增加原因和结果，保留原始判断、数量及首次异常。主题复核与摘要互斥，最多五次调用，出图至多一次。
- apps/web/src/api/ai.ts 与 workbench 的 use-ai-request、AiWorkspace、AiDebugPanel、AiDebugEvidence、AiDebugOutput 同步追问、替换、生成与补缺。新题移除旧参考，仅改枚数保留原要求，设计补充合并，指代不明或合并超长时要求重述。同步 docs/{接口契约,架构设计}.md 和本期开发任务。
- 自检结果｜test/unit/apps/server/modules/ai/{model-action,round-eight,sdk}.test.ts 与前端 use-ai-request.test.ts 增量模拟。首轮发现首次提问的 new 需保留清空参考行为，已修正并更新答数模拟协议。最终 pnpm test 增量 14 文件 496 项、pnpm typecheck、pnpm build 通过，保留 Fastify 弃用和 Vite 大包提示。已核对本步差异，未改独立测试现场，未跑 E2E、未推送、未归档。
- 待验证｜交独立测试复验双向换题、仅改数量、追加设计、点选与文字、替换和补缺。单测验证请求及绑定，模型仍可能误判关系或生成主题不符，真机需核对 Debug 与实际图形。

## 2026-12-26 16:50 聊天误拦截、中断丢上下文、长思考超时与思考标签

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，用户已同意修复对话技术审阅的前四项。审阅依据为代码、模拟渠道和本机诊断日志，日志中 3 次 safety 拒绝均为说明文字里夹带动作示例。
- apps/server/src/modules/ai/{debug-output,public-reply,model-action}.ts 聊天正文改为只查泄露，整段仅为协议对象时仍拒绝，空正文报 empty_output，实时预览不再停在首个尖括号或花括号。判断阶段直接给出的文字、旧格式回复、追问、选项和编辑说明维持原有严格规则。
- packages/shared/src/ai.ts、apps/web/src/components/workbench/{ai-canvas.ts,AiWorkspace.vue} 中断的一轮带注明进入上下文，重新生成时跳过正在改写的一轮，助手消息上限 8000 字符，用户消息仍为 2000。
- apps/server/src/modules/ai/{provider,inline-thinking}.ts 正文开始前等待 120 秒，与正文中途 30 秒空闲分开。Anthropic 思考块打开期间的空增量和心跳算进展。开头的思考块在交给 Core 前去除，流式与非流式一致，没有思考块时片段边界不变。
- apps/server/src/modules/ai/catalog.ts、apps/web/src/components/admin/{AdminAiConfigPanel.vue,model-tests.ts} 检测在图标合格后按真实流程流式对话一轮，最多 60 秒，只保存固定原因。apps/web/src/api/ai.ts 与 workbench/{AiDebugPanel,AiDebugEvidence}.vue 同步提示。同步 docs/{接口契约,架构设计}.md 和本期开发任务，核对差异。
- 过程问题：16:36:56 至 16:37:18，provider.ts 已引用思考过滤但尚未导入。本机开发服务随保存自动重启，同时进行的第十七轮测试有 4 次请求因此报连接中断。已在仓库外用缺少导入的同一文件复现，表现与诊断记录一致（上游 200、流阶段、零帧）。补上导入后恢复。
- 自检结果：新增 inline-thinking、provider、public-reply 单测和检测对话的共用模拟 chat-check.ts，更新 catalog、chat、generation、model-action、round-eight、sdk、ai-canvas、AiConversation、model-tests 用例。增量 39 文件 677 项通过，pnpm typecheck、pnpm build 通过，首次类型检查指出两处测试写法，已改。保留 Fastify 弃用及 Vite 大包提示。本机诊断显示 16:47 至 16:50 有 9 次非本步发起的真实请求跑在新代码上，8 次成功，1 次由客户端关闭，未见其内容。开发未自行请求真实模型，未在浏览器核对，未跑 E2E、未推送。
- 待验证｜交独立测试按开发任务「对话可靠性专项」复验，重测 QA07-22。测试第十六、十七轮的未提交记录未改动、未纳入本次提交，其余新登记项待排期。

## 2026-12-26 18:04 上下文用量核查与容量缺失成文

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，用户要求先成文、暂不修复。应用代码和现行文档未改。
- 新增 develop/上下文用量与容量.md，记录用量算法、核对数据、`MiniMax-M4` 没有总量的原因、处理办法和核对要点。开发任务.md 增加「上下文用量与容量」和「版本对比时的历史按钮」两节，后者对应 QA07-38。
- 核对结果：页面与服务端的估算 11 组一致。本机诊断日志 325 次调用，估算约为实际的 2 倍，没有一次低于实际。模型目录里 30 个同地址重名的模型容量全部相同，在临时副本上按新规则试算后都能查到，其余 8888 条结果不变。本地链接和锚点有效。没有代码改动，未跑单元测试、类型检查和 E2E，未推送。
- 状态：已成文，未修复｜容量缺失和历史按钮的原因与做法已记录｜修复顺序待用户决定，后台「上下文容量」待产品确认｜用户同意后由开发修复，再交独立测试登记和复验。测试报告、用例、E2E 与 design/ 下的未提交改动属于其他步骤，未纳入本次提交。

## 2026-12-26 18:21 重复登记模型的容量查找与用量预计值标注

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，Jove 已直接确认取值规则和界面文字，并限定本次不改估算算法、不扩展后台配置。
- apps/server/src/modules/ai/model-specs.ts 同一端点重复登记同一模型时，容量一致沿用先登记的记录，出现冲突后始终留空，也不改用原厂同名记录。部署配置仍然优先。`MiniMax-M4` 在国内和国际地址下都取到 1M，目录里共 30 条恢复取值，其余不变。这些模型接近容量上限时也会提前压缩历史。
- apps/web/src/components/workbench/{ai-context.ts,AiConversation.vue} 用量浮层和鼠标提示标为「预计已用」，剩余一行标为「预计剩余」，容量未知时写「预计已用占比未知」。
- 同步 docs/{接口契约,架构设计}.md、本期开发任务和 develop/上下文用量与容量.md，核对差异和链接。
- 自检结果：model-specs.test.ts 新增两项，覆盖两个 MiniMax 地址及其后缀、部署配置优先、大小写、登记两次和三次、冲突位置和不回退原厂。在临时副本上，新用例对旧代码和「冲突后又被后续登记恢复」的错误写法都会失败。ai-context、AiConversation 用例同步新文字。相关单测 33 文件 583 项通过，服务端与前端类型检查、构建通过，保留 Fastify 弃用及 Vite 大包提示。用临时页面单独渲染浮层，普通、变黄、警告、超限、总量未知和指令未知六种状态在 1512、390、320 宽度下都不换行、不溢出。未登录真实页面、未请求真实模型、未跑 E2E、未推送。
- 状态：待验证｜两项均已完成并自检｜真实页面中两个模型来回切换尚未核对，估算校准保留为后续事项｜交独立测试按文档的核对要点复验。context-window 设计稿仍写「已用」「净剩余」，`MiniMax-M4` 按 128K 演示，请设计负责人同步。测试和设计的未提交改动未纳入本次提交。

## 2026-12-26 19:35 上下文标尺、过程展示与未关闭问题集中处理

- 开发 Rina，master，07-ai-sdk-core。18:53 开工。产品需求第 02、06 条与正式设计稿已由 Jove 确认，按稿实施。先核对了代码和已有修复，容量查找与预计值标注已完成并经第 21 轮验收，没有重做。
- packages/shared/src/{ai-process,ai-stream,ai,ai-context,ai-intent,icons,index}.ts 新增过程记录结构、可选 process 开关、各档推理预留、正文预留的共用计算、复核字段 selfContained 和英文标识建议。
- apps/server/src/modules/ai/{process,provider,inline-thinking,routes,service,model-action,context,budget,model-specs,catalog,validator}.ts、diagnostics.ts 按实际先后发送思考和工具记录，正文被隔开时另起一段，参数和结果先脱敏。QA07-30、31 由枚数复核同时判断最新输入能否脱离前文，不能时带上全部保留对话，没有用关键词。QA07-15 候选标识不再拼接拼音。QA07-22、34 调整正文提示词。
- apps/web/src/components/workbench/{AiContextDock,AiProcessItem,AiTurnBody,AiConversation,AiWorkspace,IconSpecimenGrid}.vue、{ai-process,ai-context,ai-canvas,use-ai-request}.ts、ai-workspace.css，views/{ProjectsView,HomeGalleryView,ProjectWorkbenchView}.vue，api/ai.ts、assets/tokens.css、base/toast-position.ts。用量浮层改为内联标尺，过程条目独立折叠。处理 QA07-14、16 至 18、20 文案、21、23、25 至 29、32、33、35、36、38、39 及 24 的入口部分。
- 同步 docs/{接口契约,架构设计}.md、本期开发任务和 develop/上下文用量与容量.md，核对差异。
- 自检中发现并修正：新会话输入框误判为只读，校验标识时输入框无法聚焦，已加入草稿的方案把自己的标识报成重复，多选勾选标记错位，展开标尺时静止指针误触高亮，空会话超限时仍建议开始新创作。
- 自检结果：新增 process、ai-process、ai-context（共享包）单测，更新 chat、icons、api/ai、AiConversation、ai-canvas、ai-context、use-ai-request。受影响单测 87 文件 1019 项、pnpm typecheck、pnpm build 通过，保留 Fastify 弃用及 Vite 大包提示。用独立端口、临时数据和模拟上游在 Chrome 核对桌面主流程、桌面缺陷项、390 宽手机、网络收尾、深色与断流补缺五组，最终均无未通过项。自检进程和临时数据已清理。未请求真实模型、未跑 E2E、未推送。
- 未复现、未改：QA07-19 开发和构建方式各 3 次请求均正常结束。QA07-37 停止后约 23 毫秒恢复输入。第 19 轮偶发的修改失败没有再现。
- 状态：待验证｜交独立测试按开发任务「上下文标尺、过程展示与未关闭问题」复验，QA07-30、31、22、15 需用真实模型。m5-planning、m6、m7 的部分定位和文案需测试更新，清单见开发任务｜「添加图标」菜单是否加入 AI 创作、项目「更多」菜单的需求说明待产品决定。平台没有命令行工具，工具条目不显示执行命令。设计规范、设计稿、测试报告、用例、测试日志和 E2E 的未提交改动属于其他角色，未纳入本次提交，开发任务中指向设计规范的链接在其提交后生效。

## 2026-12-26 19:40 「添加图标」菜单加入 AI 创作

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，用户已直接决定加入菜单，属 QA07-24 的剩余部分。
- apps/web/src/components/workbench/import-modals-state.ts、views/ProjectWorkbenchView.vue 在四个导入来源之后增加「AI 创作」，进入现有整页工作区，AI 服务未启用时不显示。从菜单进入再返回，焦点回到「添加图标」，从工具栏进入仍回到工具栏按钮。
- 同步 docs/{README,架构设计}.md 和本期开发任务，核对差异。
- 自检结果：import-modals-state 单测改为核对启用与未启用两种菜单。前端单测 63 文件 427 项、前端类型检查和构建通过。用独立端口和临时数据在 Chrome 核对 1440 与 390 两种宽度，菜单内容、位置、Esc、键盘进入、返回焦点和原有弹窗共 16 项通过，其中「服务已启用」为模拟状态。自检进程和临时数据已清理。未跑 E2E、未推送。
- 状态：待验证｜交独立测试复验菜单和 `M5-04`｜需求文档第 3.3、3.4 节与设计规范第 4.2 节的菜单说明待产品和设计同步。其他角色的未提交改动未纳入。

## 2026-12-26 20:13 第 22 轮后的修复

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，用户要求核对测试结果并修复问题，做法沿用已定稿的设计规范。
- 核对第 22 轮：单测 944 项和 7 份 AI E2E 69 项通过，没有新的失败，新登记 QA07-40 至 42 三项建议。另从本机诊断日志发现同一问题在高推理下连续 3 次输出触顶，公开正文为 0，报告没有提到。
- apps/server/src/modules/ai/{process,budget,provider}.ts 思考公开说明的占位符统一为 `***`。高推理且与正文共享额度时，聊天正文和修改也最多请求 16384 token，最低要求、估算口径和界面预留不变。触顶提示增加降低推理强度，apps/web/src/api/ai.ts 同步。
- apps/web/src/components/workbench/{AiContextDock,AiConversation}.vue、ai-canvas.ts 超限说明分两行并写明未降档或删减需求，还没有对话时不再自动滚到底部。
- 同步 docs/接口契约.md 和本期开发任务，核对差异。
- 自检结果：process、round-eight、ai-canvas、AiConversation 单测补充对应场景，受影响单测 87 文件 1023 项、前后端类型检查和构建通过。用独立端口、临时数据和模拟上游在 Chrome 核对 1440×900、390×844、390×667，空会话标题、超限说明、贴底跟随和 QA07-35 共 12 项通过。自检进程和临时数据已清理。未请求真实模型、未跑 E2E、未推送。
- 状态：待验证｜交独立测试复验 QA07-40 至 42，用真实模型复验高推理回答、QA07-30、31、22、15。提高输出余量后，较慢的模型可能改为遇到 180 秒总时限，单次费用上限也随之提高。测试和设计的未提交改动未纳入。

## 2026-12-26 21:09 QA07-43 放开思考时限与输出额度

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，用户直接决定放开总时限，并要求解决输出上限造成的空耗。
- apps/server/src/modules/ai/{budget,model-specs,provider}.ts 发送前估算只用于拦截和展示，请求额度改按模型自身上限，渠道在生成前拒绝时调低重发。取消总时限和思考时限，只在连续 30 分钟没有任何数据时停止，并绕过 Node 自带的 5 分钟断开。routes.ts 每 15 秒发送保活注释，catalog.ts 检测时限改为 5 分钟，debug-output.ts、diagnostics.ts 同步字段。
- packages/shared/src/{ai-debug,ai-stream}.ts 移除总时限相关字段。apps/web/src/api/ai.ts、components/workbench/{use-ai-request.ts,AiDebugEvidence.vue,AiDebugPanel.vue,ai-workspace.css} 更新提示，等待秒数不再折行。
- 同步 docs/{接口契约,架构设计,部署与离线运行}.md 和本期开发任务，核对差异。
- 自检结果：更新 provider、round-eight、generation、catalog、sdk、use-ai-request、model-tests 单测，补充额度回退、长时间静默和保活场景。AI 服务端 467 项、前端 428 项、共享包和图标模块 184 项通过，前后端类型检查和构建通过。用独立端口、临时数据和模拟上游在 Chrome 核对：上游连续 33 秒没有数据、Node 时限压到 2 秒时仍正常出图，额度被拒后自动调低，共 8 项通过。自检进程和临时数据已清理。未请求真实模型、未跑 E2E、未推送。
- 状态：待验证｜交独立测试用真实模型复验 QA07-43｜真实渠道是否接受 262144 尚未确认，不接受时会自动调低。单次费用不再受平台估算值限制。测试报告中 QA07-43 的状态由测试在复验后更新。测试和设计的未提交改动未纳入。

## 2026-12-26 21:47 真实模型实测后的额度调整与正文表格

- 开发 Rina，master，07-ai-sdk-core。跳过 产品 / 设计，依据用户允许的真实模型实测结果处理。
- apps/server/src/modules/ai/{model-specs,provider}.ts 目录没有记录的模型默认请求 131072，渠道拒绝且没有说明数值时逐级降低，至多三次。依据是 `MiniMax-M4` 画 2 枚有一次用了 65753 token。
- apps/web/src/components/workbench/{ai-markdown.ts,AiTurnBody.vue} 正文支持表格，处理 QA07-44。对齐方式只接受固定类名，不传递模型给出的属性。
- 同步 docs/{接口契约,架构设计}.md 和本期开发任务，核对差异。
- 自检结果：更新 provider、generation、round-eight、sdk、ai-markdown 单测，补充逐级回退、表格和表格内不可信内容。AI 服务端 467 项、前端 components 与 api 254 项通过，前后端类型检查和构建通过，保留 Vite 大包提示。用临时页面在 Chrome 核对 409 和 300 两种宽度，窄栏只在表格内滚动。临时页面已清理。额度回退仅用模拟响应验证，未在真实页面和深色模式核对表格，未跑 E2E、未推送。
- 状态：待验证｜交独立测试复验 QA07-44 和额度被拒的真实渠道｜表格样式待设计确认。测试和设计的未提交改动未纳入。
