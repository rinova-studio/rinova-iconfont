# AI 服务商预设发版审核

应用只读随包发布的 `AI_CLOUD_PRESETS`。已有连接按保存值使用，升级不迁移。自定义支持本地、第三方和变化后的地址。预设只确定连接参数，模型仍须添加并通过检测。

## 同步

1. 在仓库根目录执行 `pnpm build:packages`，再执行 `node scripts/sync-ai-presets.mjs > /tmp/ai-presets.json`。离线可传入提前下载的 [Models.dev JSON](https://models.dev/api.json) 文件路径。目录采用 [MIT](https://raw.githubusercontent.com/anomalyco/models.dev/dev/LICENSE)，保留 [许可文件](../../scripts/models.dev.LICENSE)。
2. 检查 JSON 中的 changes。来源 ID、api、npm 变化或条目消失会返回 1，下载或解析失败也须停止审核。candidates 仅列出其他声明 OpenAI 兼容的 HTTPS 候选。脚本不请求候选地址、不携带密钥、不写入预设。
3. 对照厂商官方文档检查域名、地区、路径、鉴权头、聊天接口与模型列表。确认项目适配器拼接后的实际 URL，排除用户信息、查询串、重定向或需租户参数的地址。目录中的 npm 仅用于发现变更，不安装。禁止用生产密钥试探候选。
4. 审核通过后手工同步 [共享预设](../../packages/shared/src/ai.ts)、[脚本映射](../../scripts/sync-ai-presets.mjs)、下表和[端点断言](../../test/unit/apps/server/modules/ai/catalog.test.ts)。重新构建、比对并运行受影响单测，检查差异后随版本发布。

## 已审核映射

| 目录 ID | 官方依据 | 适配方式 |
| --- | --- | --- |
| deepseek | [DeepSeek](https://api-docs.deepseek.com/) | OpenAI 兼容，目录根地址使用平台的 /v1 前缀 |
| openai | [OpenAI](https://platform.openai.com/docs/api-reference/chat/create) | 目录无 api，按官方 Chat Completions 地址 |
| anthropic | [Claude](https://platform.claude.com/docs/en/build-with-claude/working-with-messages) | 目录无 api，按官方 Messages 地址 |
| moonshotai-cn | [Kimi](https://platform.moonshot.cn/docs/api/chat) | 中国站 OpenAI 兼容 |
| siliconflow-cn | [硅基流动](https://docs.siliconflow.cn/docs/api/chat-completions-post) | 中国站 OpenAI 兼容 |
| openrouter | [OpenRouter](https://openrouter.ai/developers) | 目录使用专用包，平台走兼容 Chat Completions |
