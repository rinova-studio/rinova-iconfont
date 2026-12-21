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

## 2026-12-22 04:42 · 开发 · Rina · master · 03 验收后补充

跳过 产品 / 设计：Jove 授权直接将技术计数改为模型公开设计构思，沿用已有创作台和单次生成请求。

- 共享事件 `packages/shared/src/ai-stream.ts`、服务端 `apps/server/src/modules/ai/{service,candidate-stream,generation.test}.ts` 更新提示、首字段增量解析及单测。
- 前端 `apps/web/src/components/workbench/InlineCreatorView.vue` 与 `apps/web/src/api/ai.test.ts` 改为显示构思更新，去掉片段和字符统计。
- 同步 `docs/接口契约.md`、[03 补充](../../develop/AI创作流式生成.md) 与本日志。

待验证｜pnpm typecheck 和 pnpm build 通过，5173 已返回新版组件，3000 已重载，直连与代理健康正常｜未执行测试或真实模型请求｜测试角色验证逐步显示、缺失或拒绝说明、逐枚校验、停止和异常恢复。

## 2026-12-22 04:48 · 开发 · Rina · master · 03 验收后补充

跳过 产品 / 设计：Jove 指定在生成按钮旁直接增加推理强度，复用 RSelect。

- 只读核对当前模型及官方接口说明。更新 `packages/shared/src/ai.ts`、`apps/server/src/modules/ai/{service,provider,generation.test}.ts`，按实际端点和模型返回档位、校验并映射上游参数。
- 更新 `apps/web/src/api/ai.ts`、`apps/web/src/components/workbench/{InlineCreatorView.vue,reasoning-effort.ts,reasoning-effort.test.ts}`，记忆有效选择并在提交前刷新能力。
- 同步 `docs/接口契约.md`、[03 补充](../../develop/AI创作流式生成.md) 和本日志。

待验证｜pnpm typecheck、pnpm build 通过，5173 返回新版控件和存储模块，3000 已重载，直连及代理健康正常｜未执行测试或付费请求｜测试角色验证请求参数、切换与记忆、停止和异常处理。

## 2026-12-22 06:30 · 开发 · Rina · master · 03 验收后补充

跳过 产品 / 设计：Jove 明确要求直接修复 MiniMax-M4 四案创作、增加双端排障并防止接口异常触发退出。沿用既有主题组件和权限，不更改原验收范围。

- 直接在原项目检查上游文档和代码。旧实现固定 4096 并合并多种终止原因，旧提示无法确认历史根因。四案 Anthropic MiniMax-M4 采用 16384，保留逐枚校验、取消及已发布结果。更新 `packages/shared/src/ai-stream.ts`、`apps/server/src/modules/ai/{candidate-stream,generation.test,provider,routes,service}.ts`、`apps/web/src/api/{ai,ai.test}.ts`。
- 服务端分配请求标识、限制本地日志大小、分开标记会话缺失、无效、过期或停用，关闭含网址的默认请求日志。更新 `apps/server/src/{app,diagnostics,plugins/auth-guard,modules/auth/service,modules/auth/auth.test}.ts`。浏览器在 `apps/web/src/api/{client,client.test,diagnostics}.ts` 增加离线诊断和当前会话判断。
- 身份未知时保留地址并阻止挂载，重试通过守卫后恢复。网络及普通服务异常保留当前用户。同步 `apps/web/src/App.vue`、`main.ts`、`router/index.ts`、`stores/{auth,auth.test}.ts`、`components/admin/AdminSiteBackupPanel.vue`、`components/layout/Masthead.vue`、`views/ProjectWorkbenchView.vue`。
- 同步 `docs/接口契约.md`、`docs/架构设计.md`、本里程碑的 `开发任务.md`、[排障与验证说明](../../develop/AI创作流式生成.md#生成异常与登录保护)和本日志。原项目 5173 提供新版模块，3000 已自动重载，代理健康响应带请求标识。未动独立工作树、真实模型配置和他人测试文件。

待验证｜修正首次检查发现的 UUID 类型问题后，pnpm typecheck 与 pnpm build 均通过，Vite 提示前端分块超过 500 kB｜开发未执行测试、未调用收费上游，旧故障无终帧证据｜测试角色 Selina 按增量说明验证终止分类、部分保留、主动停止、诊断脱敏与轮换、冷启动重试、运行中身份和未保存操作保护。

## 2026-12-22 06:38 · 开发 · Rina · master · 03 验收后补充

跳过 产品 / 设计：Jove 指定为 MiniMax-M4 开放现有默认、低、中、高选择并自行体验。已知四案耗尽 16384，没有推理占比证据。

- 核对官方说明及原项目只读配置投影，命中一条启用的国内 Anthropic 兼容 M4。通过 `packages/shared/src/ai.ts` 共用能力同步管理、创作和调整。更新 `apps/server/src/modules/ai/provider.ts` 的 output_config.effort 映射与 `apps/server/src/diagnostics.ts` 的档位记录，不改额度或配置。
- 补充 `apps/server/src/modules/ai/{catalog,generation}.test.ts`，同步 `docs/接口契约.md`、本里程碑 `开发任务.md`、[强度补充](../../develop/AI创作流式生成.md#minimax-m4-强度补充)及本日志。

待验证｜修正新增单测可选字段类型后 pnpm typecheck、pnpm build 通过，Vite 提示分块超过 500 kB。5173 已提供含国内端点的新模块，3000 重载，代理健康响应正常｜未执行测试或付费请求，真实生成效果未知｜Selina 独立验证档位、默认省略、请求与日志，Jove 自行体验。

## 2026-12-22 06:47 · 开发 · Rina · master · 03 验收后补充

跳过 产品 / 设计：Jove 指定统一五档，取代之前的模型白名单，沿用现有选择器。

- 核对三类协议官方说明。更新 `packages/shared/src/{ai,ai-stream}.ts` 和 `apps/server/src/modules/ai/{catalog,catalog.test,provider,generation.test,service}.ts`。移除域名和模型档位限制，默认省略，关闭显式映射，区分参数拒绝和其他异常。不再按模型设置 Chat Completions 温度，M4 预算保持原值。
- 更新 `apps/web/src/api/{ai,ai.test}.ts`、`apps/web/src/components/admin/AdminAiConfigPanel.vue`、`apps/web/src/components/workbench/{AiWorkspace.vue,reasoning-effort.ts,reasoning-effort.test.ts,use-ai-request.ts}`。保留个人偏好隔离，说明静默忽略风险。
- 同步 `docs/接口契约.md`、本期 `开发任务.md`、[开发说明](../../develop/AI创作流式生成.md)和本日志。原服务 3000 重载，5173 已提供关闭选项，代理健康响应正常。

待验证｜pnpm typecheck、pnpm build 通过，Vite 有分块体积提示｜未运行测试、调用付费模型或改配置｜Selina 验证五档、兼容提示、无重发、停止与局部调整。

## 2026-12-22 06:54 · 开发 · Rina · master · 03 登录保护补充

跳过 产品 / 设计：Jove 指定将全屏提示改为轻量重连弹窗，沿用平台主题与按钮。

- `apps/web/src/App.vue` 和 `apps/web/src/components/layout/AuthReconnect.vue` 在冷启动时保持中性背景，延迟显示等待文字。失败后显示单个原生 dialog，焦点进入重连按钮，Esc 或收起后可再打开，窄屏限制宽高。浏览器 online 或手动重试仍走原守卫，不轮询、不刷新页面。运行中普通接口异常继续保留已挂载页面。
- `apps/web/src/stores/auth.ts`、`apps/web/src/stores/auth.test.ts` 保留重连中的提示并合并并发请求，确认身份、明确未登录或待初始化后收起。同步本期 `开发任务.md` 和本日志。接口未变。

待验证｜pnpm typecheck、pnpm build 通过，Vite 有分块体积提示。原项目 5173 已提供新组件｜开发未运行测试｜Selina 验证焦点、窄屏、手动与联网重试、地址保留、未授权隔离和编辑状态。

## 2026-12-22 07:00 · 开发 · Rina · master · 03 重连覆盖层修正

跳过 产品 / 设计：Jove 实测发现重连背景白屏，指定修复运行中页面保留与冷启动骨架。原根组件让路由与弹窗互斥，运行中也没有复核入口。

- `apps/web/src/App.vue`、`components/layout/{AuthReconnect,RouteSkeleton}.vue` 将弹窗独立于页面渲染。首次导航未确认时复用品牌、导航和登录布局，仅按路由名称选取不可交互的静态骨架。已进入的页面保留原组件，收起后只留浮动入口。更新 `components/base/{escape-guard,escape-guard.test}.ts`，避免 Esc 同时影响底层抽屉、弹窗和工作台。
- `apps/web/src/main.ts`、`router/index.ts`、`api/{client,client.test,diagnostics}.ts`、`stores/{auth,auth.test}.ts` 在断网、通用连接异常和受保护路径切换时合并会话复核。临时失败保留当前身份和地址，复核成功时不替换用户对象、不自动重发业务或跳转。明确失效、停用、换号或失去管理权限时隔离原内容。补充并发、恢复、过期、独立凭证和旧响应保护单测。
- 同步 `docs/架构设计.md`、本期 `开发任务.md` 和本日志。无接口变更，无页面或敏感内容缓存。整页刷新无法保留内存中的未保存内容。

待验证｜修正新增诊断结果枚举遗漏后 pnpm typecheck、pnpm build 均通过，Vite 提示分块体积。核对原项目 5173 返回的新模板中页面和弹窗分开判断，骨架和复核逻辑均可加载，代理健康响应正常｜开发未执行测试或浏览器交互验收｜Selina 验证运行中断线、失败切页、未保存状态、收起和恢复、真实失效、冷启动与刷新各路由骨架、窄屏和键盘。
