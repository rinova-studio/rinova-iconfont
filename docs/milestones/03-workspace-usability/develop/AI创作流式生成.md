# AI 创作流式生成

2026-12-21 · 里程碑 03 验收后补充 · 待测试

原四轮验收及 T3-01 至 T3-09 的签收范围不变。本补充沿用 T3-03 的 AI 服务和 T3-07 的内嵌创作台，不新开里程碑。只调整新增图标时的文本生成，局部重绘、密钥配置、模型列表和已有 JSON 调用继续可用。

## 用户能看到什么

1. 提交后保留本次描述，原按钮切换为「停止生成」并显示已用秒数。提交、连接、接收回复和完成由实际请求与响应触发。时钟只计时。
2. 模型在同一次回复中先用一两句自然中文介绍设计构思，例如如何用轮廓或留白强调主题。页面随模型实际输出更新文字，不显示回复片段数、字符统计、私有推理、原始 JSON 或未校验的 SVG。没有说明时直接接收候选。
3. 一次请求最多四枚。服务识别闭合的候选对象，逐枚完成安全净化、单色处理和复杂度检查。首枚通过后替换上一批并载入画布，后续只追加，避免覆盖正在精修的方案。缺失或拒绝的数量在结束时计入未采用。
4. 主动停止后显示「已停止生成」，可立即再次生成。切换创作页签、项目、模式或卸载时取消请求。浏览器断开后服务中止上游 fetch。已展示的合格结果保留，本次没有合格结果时标明「上次候选」。旧请求无权更新下一次的视图。
5. 模型报错、响应不完整、浏览器断流、全部候选不合格分别提示，保留已通过校验的部分。异常不会显示为正常结束，也不会自动重试产生额外请求。

## 实现边界

- 复用 [生成接口](../../../接口契约.md#post-apiaigenerate)，通过 Accept 协商 SSE。OpenAI 兼容和 Anthropic 读取 SSE，Ollama 读取原生 NDJSON。生成路径不再设置固定 45 秒截止时间。网络、代理和模型自身仍可能中断。
- 流式解析依赖模型按约定先返回可选 concept 字符串，再返回 candidates 数组。模型一次发完、字段顺序变化或代理缓冲时，可能到末尾才能展示。上游必须支持流式输出和相应终帧。取消会关闭上游请求，远端是否立即停止计费由提供方决定。

## 2026-12-22 · 公开设计构思更新（待验证）

模型按提示在最终答复首字段写公开构思。服务端只从该字段取汉字、数字、空格和常用中文标点，最多 120 字。超长、出现不支持的字符或代码时隐藏说明，保留候选生成。前端按每次收到的最新文本更新，不模拟打字，不追加第二次模型请求。

## 2026-12-22 · 推理强度（待验证）

生成按钮旁使用「推理强度」下拉框。默认不传强度，服务商决定实际行为。浏览器按账号、服务模式、协议和模型分别记忆，选择默认会清除该项。加载和提交前获取模型能力，失效选项回到默认。生成中锁定选项，停止操作同时覆盖提交前的状态查询和生成流。

| 支持的服务与协议 | 模型 | 页面可选项 |
| --- | --- | --- |
| DeepSeek | deepseek-flash、deepseek-v4-pro | 默认、低、高 |
| OpenAI | GPT-5.2、5.4、5.4 mini、5.4 nano、5.5 及代码中列明的快照 | 默认、低、中、高 |
| MiniMax Anthropic 兼容接口 | MiniMax-M4 | 默认、低、中、高 |
| 其他端点、协议或未核实的模型 | 全部 | 仅默认 |

[DeepSeek 官方说明](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/) 将 medium 映射到 high，故不重复显示中档。max 超出本次选择范围。[OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) 采用 reasoning_effort，已核实的模型请求省略自定义 temperature。档位依据 [GPT-5.2](https://developers.openai.com/api/docs/models/gpt-5.2)、[GPT-5.4](https://developers.openai.com/api/docs/models/gpt-5.4)、[mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini)、[nano](https://developers.openai.com/api/docs/models/gpt-5.4-nano) 和 [GPT-5.5](https://developers.openai.com/api/docs/models/gpt-5.5) 的模型页。

## 待测试角色验证

- 用模拟上游核对默认字段缺省、低中高实际传参、未知端点与非法档位拒绝。回归账号隔离、刷新记忆、切换模型、生成中停止与连续请求。

- 使用可控的模拟上游，覆盖三种协议、跨字节分片、延迟超过 45 秒、构思跨帧转义、缺失说明、异常内容过滤、危险 SVG 混入、部分成功和全部拒绝。
- 验证首枚先显示、手动切换和精修不被覆盖、小屏滚动能随时停止，以及减少动画选项。
- 在连接前、接收中和首枚后停止，检查代理断连、上游取消、保留结果、立即重试、切换项目与组件卸载。
- 覆盖 HTTP 拒绝、流中错误、缺失终帧、截断 JSON 和错误脱敏。回归旧 JSON、配置测试和局部修改。

## 生成异常与登录保护

2026-12-22 · 03 验收后补充 · 待独立测试

### 模型与解析

[MiniMax 的 Anthropic 兼容说明](https://platform.minimax.io/docs/api-reference/text-anthropic-api)列出 MiniMax-M4，思考与答复共用 `max_tokens`。原实现固定 4096，且不同终止方式共用同一条错误，无法根据旧提示还原某一次失败原因。仅 Anthropic 协议、模型 ID 完整匹配 MiniMax-M4（忽略大小写）、一次生成四枚时请求 16384，含默认四枚和普通 JSON 生成。按四案预留的预算并非官方极限，也不保证代理支持。模型别名、其他模型、连接测试和局部调整不提额。无自动重试，不调整推理参数。实际耗时和计费可能随模型输出增加。

依照 [Anthropic SSE 事件顺序](https://platform.claude.com/docs/en/build-with-claude/streaming) 处理公开正文、终止原因及结束帧，累计输出用量取上游报告值。思考和签名不参与候选解析。末帧同时有正文和停止原因时先交付已闭合且通过校验的候选。正常结束后再检查完整 JSON。错误只传固定分类，主动停止仍中止请求、保留已展示方案。

### 如何排查

1. 在发生问题的浏览器和原站点打开开发者工具，进入「应用 → 本地存储」，查找 `rinova.diagnostics.v1`。也可在该站点控制台执行下面的只读命令。按时间找到失败行和 `requestId`，同一来源保留最近 100 条。无网络时仍可记录。关掉存储、清除站点数据或多页同时写入可能使部分记录缺失。

   ```js
   console.table(JSON.parse(localStorage.getItem('rinova.diagnostics.v1') || '[]'))
   ```

2. 在服务主机本地查看 `DATA_DIR/diagnostics/events.jsonl`。开发环境默认从仓库根执行下面的命令。服务第一次产生相关事件时创建文件，写入达到 1 MiB 前轮换，只另留上一卷 `events.jsonl.1`。服务重启不清理记录。诊断目录不开放 HTTP 读取。

   ```sh
   tail -n 40 apps/server/data/diagnostics/events.jsonl
   grep -F -- '替换为请求标识' apps/server/data/diagnostics/events.jsonl*
   ```

3. 时间为 UTC，`elapsedMs` 为请求经过的毫秒数。服务端分配 `X-Request-Id`，未收到响应头或代理移除该头时，浏览器只有本地标识，可结合时间和阶段定位。不要分享 Cookie、密钥、个人资料、请求体或整份网络抓包。诊断不采集这些字段，也不记录原始路径、参数、模型正文、SVG、构思或私有推理。

| 观察到的记录 | 解释 |
| --- | --- |
| `ai.generate` | 按 `started`、`connected` 和结果关联。看 `phase`、协议、上游状态、帧数、请求数、通过数、拒绝数。未返回数量可由请求数减去通过与拒绝数量得到。 |
| `output_limit` | 明确收到 `max_tokens` 或 `length`。查看 `stop`、`budget`、`outputTokens`，上游未报告用量时不猜测。 |
| `interrupted`、`format`、`provider`、`invalid` | 依次为连接或终帧缺失、格式错误、上游服务或其他终止、候选校验失败。服务器侧 `client_closed` 仅表示客户端连接已关闭，结合浏览器 `cancelled` 区分主动取消与掉线。 |
| `auth.status`、`auth.me` | 浏览器区分 `network`、`timeout`、`service_error`、`invalid_response` 与明确的 `unauthenticated`、`disabled_account`。前四类保留地址、等待手动重试。 |
| `auth.runtime`、`auth.download`、`auth.redirect` | 浏览器记录普通接口或下载失败与触发跳转的原因。仅当前会话明确失效或停用才被动退出。主动退出、整站恢复后的重新登录、初始化完成后的入口跳转单独区分。 |
| 服务端认证失败 | `missing_credentials`、`invalid_session`、`expired_session`、`invalid_token`、`disabled_account` 分别表示未取得凭证、会话查无记录、查到已过期会话、令牌无效、账号停用。浏览器已删除过期 Cookie 或记录已清理时，服务端只能记录实际观察到的缺失或无效。 |

### 测试交接

- 使用隔离数据和受控模拟上游验证 M4 四案预算、其他模型与用途兼容、私有块过滤、部分合格后达到上限、断流和格式错误、手动停止、旧请求迟到及不自动重发。不得调用用户付费配置。
- 分别在启动状态与身份查询阶段模拟网络错误、超时、后端重启、5xx、非 JSON、缺字段和非会话 401。确认受保护页面未挂载、原地址保留、重试能恢复并继续执行管理员权限检查。
- 在有未保存操作时验证业务或供应商错误、下载失败、普通 403 和独立令牌失效均不跳登录。验证明确会话 401、停用、主动退出和跨会话迟到响应，检查无重复跳转。
- 复核关联标识、日志脱敏、离线诊断、轮换、重启后回查及不可写时业务不受影响。

## MiniMax-M4 强度补充

2026-12-22 · 待测试。已观察到四案请求耗尽 16384 且没有候选，无法据此推算思考占比。按 [MiniMax 模型调用](https://platform.minimax.io/docs/guides/text-generation)和[模型档位说明](https://platform.minimax.io/docs/api-reference/text-openai-api)，M4 默认 max，平台只开放手选 low、medium、high。选择「默认」省略参数，供应商决定实际强度。降低档位可能减少思考开销，无法保证每次产出四枚。

管理页模型默认、成员可用能力、创作与调整共用同一判断。仅允许指定 HTTPS 端点和确切模型，见[接口契约](../../../接口契约.md#post-apiaigenerate)。前端优先使用有效个人偏好，再使用管理员初始档。选择默认可清除个人偏好。服务端不强制补写管理初始档。流式、普通生成和局部调整走相同的 Anthropic 请求映射，四案 16384 和其他用途原有额度均不变。生成诊断中 `effort` 表示本次发送的档位，`default` 表示未发送，不代表上游实际使用量。

测试交接覆盖管理默认变更、个人选择与清除、生成和重绘的请求体、非白名单端点或模型拒绝、额度及日志。用隔离配置和模拟上游，实际付费体验由 Jove 自行决定。
