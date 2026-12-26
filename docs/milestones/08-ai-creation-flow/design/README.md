# AI 创作流程重建（对话时间线）· 正式设计稿目录

- 里程碑：`08-ai-creation-flow`
- 状态：已定稿，交接开发实施
- 详细规范：[第八期设计规范](../设计规范.md)
- 需求依据：[第八期需求文档](../需求文档.md)（9 条业务规则与 `AC08-01` – `AC08-12`）
- 离线交互预览：零构建依赖，直接在浏览器以 `file://` 打开 [timeline.html](timeline.html)（或通过 [index.html](index.html) 自动跳转）。

## 交互演示文件

| 文件 | 用途 |
| --- | --- |
| [timeline.html](timeline.html) | 唯一正式定稿交互演示（三栏对话时间线 + 新对话活字起点 + 行内 `@` 引用 + 原地推开对比 + 跨批次多选入稿 + 上下文标尺 + 右侧 `详情 \| Debug` 双页签） |
| [index.html](index.html) | 默认入口页，自动跳转至 [timeline.html](timeline.html) |
| [shared-engine.js](shared-engine.js) | 演示用多会话状态机、图标矢量样例、决策/流式/上下文预算与 Debug 诊断模拟引擎（非生产代码） |
| [shared-tokens.css](shared-tokens.css) | 复用 `apps/web/src/assets/tokens.css` 的瑞士精密铸造厂三色日夜令牌与共享样式 |

## 纯矢量可编辑视觉稿 SVG（`svg/`）

全部 6 张 SVG 均为纯矢量可编辑设计稿（零 `<image>` 截图嵌入、严格 `0px` 直角、`1px` 连续发丝线、语义化 `<g id="...">` 分组、可编辑 `<text>`）：

| 视觉稿 | 画布尺寸 | 覆盖内容 |
| --- | --- | --- |
| [01-workspace-architecture.svg](svg/01-workspace-architecture.svg) | `1600 × 1140` | 三栏对话时间线工作区全局架构、左右双侧栏展开/收起四态矩阵、关键尺寸表与第八期删减红线 |
| [02-new-session-and-composer.svg](svg/02-new-session-and-composer.svg) | `1600 × 1100` | 新对话工作台（Rinova 活字 R 制版头栏 + 项目样本参考 + 风格偏好 + 排印起手行 + 右栏基准联动）、行内 `@` 检索浮层与极简输入栏各状态（含流式停止、找回输入、超限拦截） |
| [03-chat-cards-and-decisions.svg](svg/03-chat-cards-and-decisions.svg) | `1600 × 1140` | 左右分置对话流排布、图标卡片四态精细解剖（顶层 `::after` 等宽 `2px` 选中框 + 光学准星 + 零高频 Toast 原则）及 5 类对话内决策与流式校验补缺卡片 |
| [04-compare-and-batch-commit.svg](svg/04-compare-and-batch-commit.svg) | `1600 × 1140` | 原地向上推开对比抽屉（零遮挡历史输入与继续对话）、跨批次多选入稿二次确认弹窗（含显示名称/英文标识/历史复用确认）、入稿与对比解耦规则及部分成功/失败重试/结果未知/无权限反馈 |
| [05-inspector-and-debug-panel.svg](svg/05-inspector-and-debug-panel.svg) | `1600 × 1120` | 右侧 `332px` 一体化面板双页签对照：`详情`（含 `16/24/32/48px` 四等分严格居中解剖、微调独立副本与来源溯源）与 `Debug`（完整请求链路诊断及关闭/空态/异常态） |
| [06-themes-and-responsive.svg](svg/06-themes-and-responsive.svg) | `1600 × 1080` | 雾蓝石青 / 陶土柔砂 / 鼠尾草玉 × 日夜六态令牌应用，以及 `821–1120px` 平板与 `≤820px` / `390px` 移动端单栏与侧栏抽屉适配 |

## 生产实现边界提醒

- 交互演示顶部的「第八期交互演示 · 时间线版」评审快捷控台（含场景按钮、模拟恢复、主题点、重置）**仅用于设计验收与评审，严禁带入生产代码**。
- 开发实施时须按项目现有 Vue 3 + TypeScript + `reka-ui` 原语及 `apps/web/src/assets/tokens.css` 重新实现，详见 [第八期设计规范 · 第 7 章](../设计规范.md#7-开发交接边界组件拆分建议与验证范围)。
