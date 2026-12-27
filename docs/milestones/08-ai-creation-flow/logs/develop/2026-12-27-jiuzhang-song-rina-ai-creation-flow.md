# 第八期 AI 创作开发

- 角色：开发
- 人员：Rina
- 里程碑：08-ai-creation-flow
- 关联：AC08-01 至 AC08-12
- 跳过环节：设计（仅限设计稿遗漏的对话归档与删除。Jove 要求沿用现有规范直接实现，不补画设计稿）

## 2026-12-27 01:17 完成 AI 创作重建与开发自检

- 分支：master
- 状态：待验证｜12 组验收条件、对话归档与删除均已实现，受影响单测、类型检查和构建通过｜界面没有在浏览器中查看，也没有调用真实模型｜测试：从需求推导用例后独立验证，并更新引用旧界面的 E2E

### 过程

- 核对需求、设计规范和 6 张视觉稿与现有实现。创作区和已有图标的 AI 调整原本共用一套组件，先拆出独立编辑器，只改名和调整引用，单独提交。
- 对话、消息和图标改为服务端按项目保存，历史与来源图形由服务端读取。新增来源判断、同名澄清和失效引用拦截。图标合格一枚保存一枚，停止后可找回输入，并按原要求补齐。
- 前端重建为对话记录、时间线、详情与 Debug 三栏，新增新对话工作台、`@` 检索引用、对比抽屉、待入草稿、入稿确认、手动微调和局部精修。取消「新创作」和替换确认。
- 归档、恢复和删除放在左栏每段对话的菜单里。已归档的对话收在列表底部，只读。删除需要二次确认，写明一并删除的图标数。
- 自检中发现并修复三处问题：Debug 没有显示目标复核的原因；对话在别处被删除时，没发送的文字会丢失；入稿弹窗的宽度和标题字号与规范不符。
- 需要产品确认的取舍见[归档保留事项](../../README.md#保留事项)，数据与流程见[对话数据与来源](../../develop/对话数据与来源.md)。

### 改动文件

- `packages/shared/src/`：新增 `ai-conversation.ts`、`icon-tune.ts`。更新 `ai.ts`、`ai-context.ts`、`ai-debug.ts`、`ai-intent.ts`、`ai-stream.ts`、`error-codes.ts`、`index.ts`。
- `apps/server/`：新增迁移 `drizzle/0011_ai_conversations.sql` 和 `src/modules/ai/{conversation-routes,conversations,icon-code,turns}.ts`。更新 `drizzle/meta/_journal.json`、`src/{app,diagnostics}.ts`、`src/db/schema.ts`、`src/modules/ai/{model-action,output-format,process,routes,service}.ts`。
- `apps/web/src/components/workbench/`：新增 `AiWorkspace`、`AiSessionRail`、`AiSessionItem`、`AiNewSessionStage`、`AiConversation`、`AiTimelineNode`、`AiTimelineIconCard`、`AiTurnDecision`、`AiReplyText`、`AiComposer`、`AiAtMentionPopover`、`AiDraftPickTray`、`AiCompareDrawer`、`AiRightInspector`、`AiRefinePad`、`AiBatchCommitModal`、`AiPanelToggles` 组件，以及 `ai-region.ts`、`ai-timeline.ts`、`use-ai-studio.ts`、`use-batch-commit.ts`、`use-icon-tune.ts`、`use-panels.ts`。更新独立编辑器、上下文面板、Debug 和 `use-ai-request.ts` 等原有文件。
- `apps/web/src/` 其他：新增 `api/ai-conversations.ts`。更新 `api/ai.ts`、`assets/base.css`、`components/base/{RModal.vue,toast-position.ts}`、`utils/{error-messages,format}.ts`、`views/ProjectWorkbenchView.vue`。
- `test/unit/`：新增 11 个测试文件，覆盖对话接口、来源、手调、引用检索、批量入稿、面板开合和工作区交互。更新 17 个已有测试文件。
- 文档：`docs/{README,接口契约,架构设计}.md`、`docs/develop/数据模型与存储.md`、`docs/milestones/README.md`，本期 `README.md`、`开发任务.md`、`决策记录.md`、`develop/对话数据与来源.md`。

### 检查结果

- 01:03 执行受影响单测，114 个文件 1298 例全部通过。范围为服务端 `modules/{ai,backups,projects,icons}` 与 `db`，以及前端和共享包全部单测。
- 01:15 调整弹窗样式后，前端和共享包 85 个文件 687 例重新执行，全部通过。`pnpm typecheck`、`pnpm build` 通过。
- 仍有两条原有提示：Fastify 弃用提示，前端主包 1523.80 kB（gzip 527.65 kB）超过 500 kB。
- 改动文档的本地链接、锚点和表格列数检查无问题。

### 自检结果

- 已逐条对照 12 组验收条件和设计规范的尺寸、文案、层级、`Esc` 顺序与动效。
- 没有验证：浏览器中的实际显示、三套色系的日夜效果、390px 真机、读屏，以及真实模型的来源判断与画图质量。没有执行 E2E、正式回归和 push。
- 按标记和文案静态核对，`test/e2e/` 的 `m3-r7-ai-workspace`、`m4-opt`、`m5-planning`、`m5-round5-toast`、`m6`、`m7` 用例仍在使用旧创作区的定位方式。`ai-mock.ts` 没有返回来源字段，对话里已有图标时会多一次目标复核。
- 升级后首次启动会自动执行迁移 `0011_ai_conversations`，只新增三张表，不改动已有数据。
- `InlineCreatorView.vue` 在本期之前就没有被引用，本次只同步了组件名和属性，没有删除。

## 2026-12-27 08:07 按真实界面反馈调整分支、深底联动和引用预览

- 分支：master
- 状态：待验证｜三处调整完成，受影响单测、类型检查和构建通过，并用模拟数据在 Chromium 和 WebKit 中实际操作｜是否展示模型的思考原文待 Jove 决定，真实模型、真机和读屏没有验证｜设计、产品：同步规范和需求。测试：按新界面推导用例
- 跳过 产品 / 设计：Jove 看过真实界面后直接指定

### 过程

- 查明思考记录为什么一直显示「本段思考无公开说明，仅记录真实状态」。本机 33 条思考记录都没有说明，记录没有丢失。当前两个渠道都走 Anthropic 兼容协议，只返回思考原文，而现有规则只展示渠道明确标为公开摘要的内容。是否放开属于产品取舍，本次没有改动，已记入[归档保留事项](../../README.md#保留事项)。
- 详情里的「来源」改为「分支」，任何图标都列出全部来源和去向，带缩略图、轮次、变体和入稿状态，点一下就能定位。
- 右侧切到深底时，对话里的卡片、引用、同名澄清和检索列表一起变深，切换对话后保留。
- 输入栏里的引用改用强调色，悬停显示图标预览。气泡里的引用用鼠标或键盘都能预览。输入栏仍是原生输入框，由排版相同的一层染色，不影响光标、选区和输入法。
- 实际查看时修复五处问题：键盘走到屏幕外的引用时预览会立刻消失；窄屏下长编号在分支里被截断；失效引用在陶土主题下与正常引用难以区分；390px 顶栏的状态标签被面板开关遮住；局部精修消息上方多一条分隔线。后两处是上一步留下的。

### 改动文件

- `apps/web/src/components/workbench/`：新增 `AiIconPeek.vue`。更新 `AiAtMentionPopover`、`AiComposer`、`AiRightInspector`、`AiTimelineIconCard`、`AiTimelineNode`、`AiTurnDecision`、`AiWorkspace` 组件，以及 `ai-timeline.ts`、`use-ai-studio.ts`。
- `apps/web/src/views/ProjectWorkbenchView.vue`：只调整 AI 创作顶栏的窄屏样式。
- `test/unit/apps/web/components/workbench/`：更新 `AiWorkspace`、`ai-timeline`、`use-ai-studio` 三个测试文件。
- 文档：`docs/README.md`、`docs/架构设计.md`、本期 `决策记录.md` 和 `develop/对话数据与来源.md`。接口契约没有变化。

### 检查结果

- 工作区里有其他任务尚未提交的改动，因此在只包含当前提交和本次改动的独立副本中检查。类型检查和构建通过，工作台与页面的受影响单测 31 个文件 274 例全部通过。
- 用独立预览和模拟接口在 Chromium、WebKit 中检查输入、悬停、键盘、分支定位和底色，结果一致，没有新的控制台报错。键盘走到屏幕外的引用，修复前 20 次有 19 次看不到预览，修复后两种内核各 20 次都能看到。
- 染色层与输入框逐像素比对，WebKit 完全重合，Chromium 只有长文本存在不到 0.1px 的偏差，换行一致。
- 查看了三套色系的日夜效果和 390px 窄屏，没有横向溢出。

### 自检结果

- 没有验证：真实模型、真机 Safari 和触屏、读屏播报。没有执行 E2E 和 push。
- 需由设计同步：设计规范 4.3（引用的悬停预览）、4.4（卡片底色随右侧变深）、4.8（输入栏引用着色与预览）、4.9.1（「来源」改为「分支」），以及 AC08-06 对照行中的来源说法。需求文档是否补充由产品判断。

## 2026-12-27 08:32 思考记录显示模型返回的原文

- 分支：master
- 状态：待验证｜思考记录显示模型返回的原文，受影响单测、类型检查和构建通过，并用模拟模型在 Chromium 和 WebKit 中跑通从渠道到界面的整条链路｜真实模型、真机和读屏没有验证，这次之前的记录没有原文｜设计、产品：同步规范和需求。测试：按新规则推导用例
- 跳过 产品 / 设计：Jove 了解代价后直接决定显示原文

### 过程

- Jove 决定显示思考原文，密钥照样遮盖，默认仍收起。已说明的代价：原文可能很长，也可能提到平台给模型的指令。
- 服务端从四类渠道取思考文字，包括写在正文开头的思考块，签名和加密内容不取。原文只写进思考记录，`reasoning` 事件和普通 JSON 响应仍只有公开摘要，Debug 和诊断日志没有变化。
- 每次更新都带完整内容，逐帧重发流量过大。本机记录中单次输出最多 19,691 帧，因此更新间隔随长度拉长，结束、停止或失败时补齐最后的内容。
- 单段上限由 8000 提高到 50,000 字符，超出部分不保留并在末尾注明。结尾可能是半个密钥时先不显示。
- 界面把原文放进最高 320px 的滚动区。进行中停在最新一行，往上翻看后不再跟随，回到底部继续。没有文字时的提示改为「这段思考没有可显示的内容。」。
- 原文随回复保存，刷新后仍可查看，不进入之后发给模型的历史。

### 改动文件

- `packages/shared/src/ai-process.ts`
- `apps/server/src/modules/ai/`：`provider.ts`、`inline-thinking.ts`、`process.ts`
- `apps/web/src/components/workbench/AiProcessItem.vue`，对话和图标编辑器共用
- `test/unit/`：`process`、`inline-thinking`、`conversations`、`AiIconEditor` 四个测试文件
- 文档：`docs/接口契约.md`、`docs/架构设计.md`、`docs/README.md`、本期 `决策记录.md` 和 `develop/对话数据与来源.md`

### 检查结果

- 受影响单测全部通过：服务端 AI 模块 13 个文件 511 例，工作台、前端接口和共享包 48 个文件 474 例。五个包的类型检查和构建在独立副本中通过。
- 在独立副本中逐一改坏 10 处新规则，对应用例都会失败。
- 用临时数据目录、临时服务和模拟模型检查 15 项，两种内核全部通过：进行中跟随、往上翻看、恢复跟随、结束后内容完整、密钥遮盖、刷新后保留、键盘滚动和中途停止等。没有连接用户数据和真实模型。
- 约 5 万字的思考共更新 9 次，流量 342 KB，没有超过 50ms 的卡顿，截断说明正常。
- 查看了日夜效果、390px 窄屏、矮窗口和图标编辑器，没有横向溢出。

### 自检结果

- 没有验证：真实模型、真机、读屏播报。没有执行 E2E 和 push。
- 这次之前的思考记录没有保存原文，无法补回。官方 Claude 新模型默认不返回思考文字，已记入[归档保留事项](../../README.md#保留事项)。
- 需由设计同步：设计规范 4.3 的思考条提示文案，以及原文的滚动区。需由产品同步：需求文档中「只展示可公开的过程摘要」的说法。

## 2026-12-27 09:22 · 人工归档

- 角色：开发（Jove 特批同步产品、设计与长期回归基线）。人员：Rina。分支：master。里程碑：08-ai-creation-flow。
- 过程：核对对话实现、接口契约、数据模型、思考记录与服务商配置日志。按 Jove 决定人工收尾。无独立报告，未作测试通过判定。
- 文件：根层文档 README、需求文档、设计规范、design 下 AI 创作面板与添加服务商说明、develop/对话数据与来源、测试用例。更新里程碑索引、本期 README、需求状态、开发任务和本日志。已实现决策并入基线，待评估事项转入归档说明，移除决策记录并更新引用。
- 检查与自检：核对当前期次、变更范围、链接和空白。仅文档变更，未执行单测或 E2E。独立回归及真机、真实渠道验证留给测试，未开新期。
