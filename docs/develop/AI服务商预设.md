# AI 服务商预设与 Models.dev 目录同步

应用在运行期只读随包发布的完整服务商目录 `AI_PROVIDER_CATALOG`（`packages/shared/src/ai-provider-catalog.ts`）与离线 SVG Logo 资产（`apps/web/public/provider-logos/`），不向外部发请求。已有连接按保存值使用，升级不迁移；自定义入口持续支持本地与第三方兼容网关；预设只确定连接参数，模型仍须在服务商右侧主区添加并通过检测。

## 同步与更新

1. 执行 `node scripts/sync-ai-presets.mjs` 拉取最新 [Models.dev JSON](https://models.dev/api.json) 与对应厂商 SVG Logo；离线环境可传入提前下载的文件与 Logo 目录：`node scripts/sync-ai-presets.mjs <api.json> <logos-dir>`。目录采用 [MIT](https://raw.githubusercontent.com/anomalyco/models.dev/dev/LICENSE)，保留 [许可文件](../../scripts/models.dev.LICENSE)。
2. 脚本会全量收录目录中的全部服务商（不再限制 6 家），并自动分类：
   - **兼容服务商（`supported: true`）**：声明 `@ai-sdk/openai-compatible`、`@ai-sdk/openai`、`@ai-sdk/anthropic` 且具备合法固定 HTTP(S) 默认地址，以及已验证标准兼容端点的服务商（如 `openai`、`anthropic`、`openrouter`、`google`、`xai`、`groq`、`mistral`）。选中后自动匹配平台接口类型与默认 `Base URL`，允许直接修改地址或一键恢复默认。
   - **暂不兼容服务商（`supported: false`）**：依赖专用 SDK 协议（如 Amazon Bedrock、Azure、Vertex、Cohere 等）或默认地址含账户/租户占位符（如 Cloudflare Workers AI、Databricks 等）。弹窗目录中照常展示名称与 Logo，并明确标示 `暂不支持` 与原因，引导有兼容网关时切换「自定义」配置。
3. 全部 SVG Logo 在同步阶段清洗 XML 声明与注释、校验不含 `<script>` 或内联事件属性、按内容 SHA-256 去重后落盘至 `apps/web/public/provider-logos/`，由前端 `AiProviderLogo.vue` 离线按需加载并在夜间模式自动反色适配。
4. 更新目录后需重新执行 `pnpm typecheck`、`pnpm build` 与相关单测（[catalog.test.ts](../../test/unit/apps/server/modules/ai/catalog.test.ts)、[provider-presets.test.ts](../../test/unit/apps/web/components/admin/provider-presets.test.ts)），核对差异后随版本发布。
