# AI 配置主流服务地址预设与模型自动获取

- 角色：开发
- 人员：Rina
- 里程碑：无（第 5 轮测试全通过且零新缺陷后，按用户要求新增 AI 配置增强能力）
- 跳过环节：产品、设计（用户直接提出清晰功能要求，复用既有 `RSelect` 与 `.ai-skin` 设计体系）

## 2026-12-20 10:24 主流模型供应商地址预设与模型列表拉取实现完成

- 分支：master
- 状态：已完成｜`pnpm typecheck` 与 `pnpm build` 全量 6 个子包通过，原生表单控件扫描 0 命中｜无阻塞｜交接给测试角色执行 `pnpm test`（含新增服务端单测）与 AI 配置 E2E 验收

### 过程

1. **测试第 5 轮核查**
   - 核对 [测试报告.md](../../milestones/03-workspace-usability/测试报告.md) 第 5 轮结论：`pnpm build`、`pnpm typecheck`、`pnpm test`（79/79，629/629）、`pnpm test:e2e`（16/16）全部通过，DEF-M3-01 至 DEF-M3-08 全量闭环，零新缺陷。
2. **共享契约与主流供应商预设（`packages/shared/src/ai.ts`）**
   - 新增 `AI_ENDPOINT_PRESETS`（18 项主流云端与本地服务地址预设：OpenAI、Anthropic Claude、Google Gemini OpenAI 兼容、DeepSeek、阿里云百炼/通义千问 DashScope、智谱 AI BigModel、Moonshot/Kimi、火山引擎方舟 Ark、硅基流动 SiliconFlow、OpenRouter、xAI Grok、Groq、Mistral AI、MiniMax，以及 Ollama、LM Studio、vLLM、LocalAI 本机地址）。
   - 新增 `aiListModelsSchema`、`AiListModelsInput`、`AiModelOption`、`AiListModelsResponse`。
3. **服务端地址解析与模型列表接口（`apps/server/src/modules/ai/`）**
   - 重构 `provider.ts`：`resolveChatEndpoint` 与 `resolveModelsEndpoint` 统一兼容 `/v1`、`/v3`、`/api/paas/v4`、`/v1beta/openai`、`/compatible-mode/v1`、Anthropic `/v1/models`、Ollama `/api/tags` 及裸域名地址，避免为智谱 v4 / 火山方舟 v3 / Gemini OpenAI 兼容地址误拼重复 `/v1`。
   - 新增 `listAiProviderModels`（自动解析 `data[]` / `models[]` / 数组响应、去重排序、15s 超时控制与错误密钥脱敏）。
   - 在 `service.ts` 与 `routes.ts` 新增管理员专属接口 `POST /api/admin/ai-config/models`，支持直接使用表单输入密钥或复用服务端已加密保存的密钥，云端/自定义缺密返回 400、上游异常返回 502 且绝不回显明文密钥。
   - 在 `ai.test.ts` 补齐地址解析、三大协议（OpenAI 兼容 / Anthropic / Ollama）模型列表拉取及 `POST /api/admin/ai-config/models` 鉴权与密钥复用单元测试。
4. **前端 AI 配置页与接口契约（`apps/web` + `docs/接口契约.md`）**
   - `apps/web/src/api/ai.ts` 接入 `adminListModels`。
   - `AdminAiConfigPanel.vue` 新增「供应商服务地址预设」`RSelect` 下拉（按云端/本地/自定义模式自动匹配选项，选中自动回填服务地址与协议；下方 `Base URL` 输入框保持可自由编辑，修改为非预设地址时下拉自动显示「自定义服务地址」）。
   - 调整表单顺序将 API Key 置于模型选择之前；模型名称默认使用 `RSelect` 下拉 +「获取模型列表」按钮（支持多模型列表时自动显示关键词筛选框，保留「接口不支持拉取？手动填写」折叠兜底），彻底免去常规手填。
   - 同步更新 `docs/接口契约.md`，补齐 `POST /api/admin/ai-config/models` 契约说明。

### 改动文件

- `packages/shared/src/ai.ts`
- `apps/server/src/modules/ai/provider.ts`
- `apps/server/src/modules/ai/service.ts`
- `apps/server/src/modules/ai/routes.ts`
- `apps/server/src/modules/ai/ai.test.ts`
- `apps/web/src/api/ai.ts`
- `apps/web/src/components/admin/AdminAiConfigPanel.vue`
- `docs/接口契约.md`
- `docs/logs/develop/2026-12-20-rina-ai-config-presets-and-models.md`

## 2026-12-27 07:43 · 添加服务商与模型配置简化

- 角色开发，人员 Rina，分支 detached HEAD（354a89b），里程碑外独立调整。跳过 产品 / 设计：Jove 已明确指定开发直接完成四项。不改第八期创作流程。
- 核对 Models.dev MIT 许可和官方协议。六家预设随包发布，自定义保留。模型名可省略，重名按服务商与序号区分。编辑沿用密文，跨来源须确认，保留重测。首页只去掉入口说明。
- 改动文件包括 apps/web/src/components/admin/AdminAiConfigPanel.vue、apps/web/src/views/HomeGalleryView.vue、packages/shared/src/ai.ts、apps/server/src/modules/ai/catalog.ts、scripts/sync-ai-presets.mjs、docs/develop/AI服务商预设.md、docs/接口契约.md、test/unit/apps/server/modules/ai/catalog.test.ts、test/unit/apps/web/views/HomeGalleryView.test.ts 和本日志。
- 自检通过 pnpm typecheck、pnpm build、git diff --check。pnpm test 增量覆盖服务端 AI catalog、provider、ai，前端 model-tests、HomeGalleryView，共 5 文件 63 项通过。同步脚本读取真实目录无已审项差异，模拟换址与缺项返回 1。
- 交测试核对双 Tab、同名与别名、跨来源取消和确认、清除与重测、首页跳转。未执行 E2E、真实密钥调用或设备验收。未 push。

## 2026-12-27 08:00 · 合并表单中的辅助操作

- 开发 Rina，分支 master，里程碑外独立调整。跳过 产品 / 设计：Jove 指定直接调整两处控件。
- 仅改 apps/web/src/components/admin/AdminAiConfigPanel.vue 和本日志。获取模型列表放在模型 ID 标签右侧，窄屏允许换行，获取中显示状态，筛选和选择放到输入框下方。编辑已有密钥时在 API Key 标签右侧勾选清除，可取消，仍在保存时生效。添加服务商和接口不变。
- 自检通过前端 typecheck、build、git diff --check，增量单测 model-tests 与 catalog 共 35 项通过。单测未覆盖界面排版。交测试核对窄屏、获取后筛选与手填、取消清除及保存。未执行 E2E，未 push。

## 2026-12-27 08:04 · 添加模型使用单一组合框

- 开发 Rina，分支 master，里程碑外独立调整。跳过 产品 / 设计：Jove 已指定单框交互及范围。
- 修改 apps/web/src/components/admin/AdminAiConfigPanel.vue，新增同目录 model-combobox.ts 和 test/unit/apps/web/components/admin/model-combobox.test.ts，追加本日志。保留获取按钮及错误反馈，获取后聚焦并展开，输入过滤、点击或键盘选择、允许自由 ID，编辑保留只读。未改接口或添加服务商。
- 前端 typecheck、build、git diff --check 通过。pnpm test 增量覆盖 model-combobox、model-tests、escape-guard 共 27 项通过，其中新增 8 项测试交互状态与按键。未执行 E2E 或浏览器实测，交测试核对焦点、浮层、触屏与真实获取失败。未 push。

## 2026-12-27 08:06 · 模型列表操作列单行显示

- 开发 Rina，分支 master，里程碑外布局修正。跳过 产品 / 设计：Jove 指定三按钮保持一行，不改功能。
- 仅修改 apps/web/src/components/admin/AdminAiConfigPanel.vue 样式和本日志。操作列宽 152px，按钮和文字不折行，首项预留状态图标空间。列表可用宽度不超过 620px 时操作组跨列，极窄时组内可横向滚动。
- 前端 typecheck、build 和 git diff --check 通过，model-tests 增量单测 9 项通过。未运行 E2E 或浏览器实测，交测试核对排队中、测试中及窄屏显示。未 push。
