# AI 创作流式生成

2026-12-21 21:59 · 开发 · Rina · master · 03-workspace-usability 验收后补充

跳过 产品 / 设计：Jove 明确要求直接开发并记入 03，保留原四轮验收结论。本次沿用创作台与原服务配置。

## 改动

- `packages/shared/src/ai-stream.ts`、`packages/shared/src/index.ts` 定义事件与分帧。
- `apps/server/src/modules/ai/` 下的 `provider.ts`、`candidate-stream.ts`、`service.ts`、`routes.ts` 读取上游流，逐枚净化校验并发送 SSE，断连取消，保留 JSON 协议。
- `apps/web/src/api/client.ts`、`apps/web/src/api/ai.ts`、`apps/web/src/components/workbench/InlineCreatorView.vue` 接收事件，展示公开设计方向、已用时间与候选，支持停止和重试。
- `apps/server/src/modules/ai/generation.test.ts` 和 `apps/web/src/api/ai.test.ts` 补充协议、校验、取消和断流单测。
- `docs/接口契约.md`、本里程碑的 `README.md`、`开发任务.md`、[AI 创作流式生成](../../develop/AI创作流式生成.md) 和本日志同步范围与交接。

待验证｜pnpm typecheck 与 pnpm build 通过，5173 首页、组件、流模块可达，3000 源码进程已重载，直连与代理健康正常｜开发未执行测试，未发起真实模型请求｜测试角色按补充文档增量验证，重点覆盖长等待、停止及断连、错误脱敏和部分结果。
