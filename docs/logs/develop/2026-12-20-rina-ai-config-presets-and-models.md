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
