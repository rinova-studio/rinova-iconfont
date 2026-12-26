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
- 需要产品确认的取舍见[决策记录](../../决策记录.md)，数据与流程见[对话数据与来源](../../develop/对话数据与来源.md)。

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
