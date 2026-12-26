# AI 创作流程重建设计定稿与交接

- 角色：设计
- 人员：Rina
- 里程碑：08-ai-creation-flow

## 2026-12-26 22:47 完成第八期对话时间线设计规范、交互定稿与 6 张纯矢量视觉稿 SVG

- 分支：master
- 状态：已完成｜第八期唯一正式方案「对话时间线」交互定稿、完整《设计规范.md》、`design/README.md` 与 6 张纯矢量可编辑视觉稿 SVG 均已产出并通过校验｜待开发角色按规范拆解任务并落地实现；真机/浏览器端到端与后端持久化留待开发与测试阶段验证｜下一负责人：开发角色，依据《设计规范.md》、交互稿 `design/timeline.html` 与 `design/svg/` 6 张视觉稿拆解《开发任务.md》并实施

### 过程

1. **多轮评审收口唯一方案 A「对话时间线」**：
   - 基于第八期《需求文档.md》（9 条业务规则与 `AC08-01` – `AC08-12`）与全站瑞士精密铸造厂设计语言，淘汰并删除画廊与分支画幅两套探索稿，唯一保留并打磨 `design/timeline.html`（及跳转入口 `design/index.html`、`design/shared-engine.js`、`design/shared-tokens.css`）。
   - 核心交互定稿要点：
     - 三栏架构（左 `204px` 项目级历史对话列表 + 中 `1fr` 左右分置时间线 + 右 `332px` 一体化 `详情 | Debug` 侧栏），左右双栏均支持平滑展开/收起与 `inert` 隔离；彻底移除「新创作」入口及强制重置流程。
     - 新对话空态采用正宗 Rinova 活字 `R` 分层制版视觉（`BrandPlateIllustration`）+ 项目已有图标参考条（实时联动右栏预览）+ 风格偏好词条 + 排印快捷起手行。
     - 自然左右分置聊天布局（用户靠右浅主色气泡 + 行内可点击 `@` 核对标签，AI 靠左 + 独立折叠思考/工具 `<dl>` + 图标卡带，系统入稿记录与更早历史折叠条居中）；卡片选中外框采用顶层 `::after` 均匀 `2px` 边框与光学准星动效，取消高频干扰 Toast。
     - 底部单锚点「原地向上推开对比抽屉」全程不遮挡历史对话与输入区；独立绿色「待入草稿」托盘与对比集合彻底解耦（可重叠、不限数量、跨会话不合并），补齐单张/多选二次确认（显示名称 + 英文标识 + 历史标识复用确认）及部分成功、失败仅重试、结果未知与无写权限反馈。
     - 输入栏精简去掉 `＋`/`@` 按钮、单多色按钮与上方芯片条，支持输入框内直接 `@` 检索插入，右对齐「模型 + 推理强度 + 发送/停止/已阻断」；承接内联精密标尺上下文窗口（`34px`、5 项核心信息、单行压缩提示、超限客观阻断不含「新创作」）。
     - 右侧面板整合为 `详情 | Debug` 双页签：移除顶栏游离 Debug 按钮与浮窗；`详情` 严格保证 `16/24/32/48px` 四等分居中，默认收起 `手动微调`（独立副本与撤销/重做栈）与 `来源` 溯源链，底栏仅留唯一 `加入草稿` 按钮；`Debug` 还原现行 `AiDebugPanel` 诊断链路。
2. **产出 6 张纯矢量可编辑视觉稿 SVG（`design/svg/`）**：
   - `01-workspace-architecture.svg`（`1600 × 1140`）：三栏全局架构、双侧栏展开/收起四态、尺寸表与第八期删减红线。
   - `02-new-session-and-composer.svg`（`1600 × 1100`）：新对话活字制版起点、行内 `@` 检索浮层、极简输入栏与流式/超限态。
   - `03-chat-cards-and-decisions.svg`（`1600 × 1140`）：左右分置时间线、图标卡片四态与 `::after` 边框规范、安静反馈原则及 5 类对话内决策/流式补缺卡。
   - `04-compare-and-batch-commit.svg`（`1600 × 1140`）：原地推开对比抽屉、跨批次多选确认弹窗（含历史复用确认）、入稿与对比解耦及部分成功/失败重试/结果未知/无权限反馈。
   - `05-inspector-and-debug-panel.svg`（`1600 × 1120`）：右侧 `332px` 一体化面板 `详情`（含四尺寸居中标注）与 `Debug` 双页签完整对照及边界态。
   - `06-themes-and-responsive.svg`（`1600 × 1080`）：雾蓝石青 / 陶土柔砂 / 鼠尾草玉 × 日夜六态令牌应用，以及 `821–1120px` 平板与 `390px` 移动端单栏/抽屉适配。
3. **撰写正式设计规范与目录说明**：
   - 编写 `docs/milestones/08-ai-creation-flow/设计规范.md`（覆盖定稿架构、与现行代码对照、8 条删减红线、三栏与响应式规范、令牌排印、9 大模块像素级与交互状态规范、`z-index` 与 `Esc` 逐层关闭、12 组验收条件 `AC08-01`–`AC08-12` 映射表及前端组件拆分建议）。
   - 编写 `docs/milestones/08-ai-creation-flow/design/README.md` 索引交互演示、6 张 SVG 视觉稿与生产实现边界。

### 改动文件

- `docs/milestones/08-ai-creation-flow/设计规范.md`（新增：第八期详细设计规范与开发交接清单）
- `docs/milestones/08-ai-creation-flow/design/README.md`（新增：设计稿与 SVG 索引说明）
- `docs/milestones/08-ai-creation-flow/design/index.html`（新增：默认跳转入口）
- `docs/milestones/08-ai-creation-flow/design/timeline.html`（新增：唯一正式定稿交互演示）
- `docs/milestones/08-ai-creation-flow/design/shared-engine.js`（新增：离线演示状态机与 Debug 模拟引擎）
- `docs/milestones/08-ai-creation-flow/design/shared-tokens.css`（新增：瑞士精密铸造厂共享令牌与样式）
- `docs/milestones/08-ai-creation-flow/design/svg/01-workspace-architecture.svg`（新增）
- `docs/milestones/08-ai-creation-flow/design/svg/02-new-session-and-composer.svg`（新增）
- `docs/milestones/08-ai-creation-flow/design/svg/03-chat-cards-and-decisions.svg`（新增）
- `docs/milestones/08-ai-creation-flow/design/svg/04-compare-and-batch-commit.svg`（新增）
- `docs/milestones/08-ai-creation-flow/design/svg/05-inspector-and-debug-panel.svg`（新增）
- `docs/milestones/08-ai-creation-flow/design/svg/06-themes-and-responsive.svg`（新增）
- `docs/milestones/08-ai-creation-flow/logs/design/2026-12-26-jiuzhang-song-rina-ai-creation-flow.md`（新增：本设计日志）

### 检查结果

- 角色与写入范围核对：`git status --short` 确认全部改动严格位于设计角色写入范围（`docs/milestones/08-ai-creation-flow/设计规范.md`、`design/`、`logs/design/`），未触碰业务代码（`apps/`、`packages/`、`test/`）及其他角色文档。
- 文档链接核对：`设计规范.md` 41 处与 `design/README.md` 16 处相对链接全部有效；零归档里程碑跨期链接；离线演示资源零外部 CDN URL。
- 仅设计文档与静态演示稿，未执行业务程序编译或测试。

### 自检结果

- **交互演示校验（通过）**：Node.js `vm.Script` 校验 `shared-engine.js` 与 `timeline.html` 内联脚本无语法错误；模拟执行全部对话/引用/决策/局部精修/Debug 记录与开关分支（11 条诊断记录），零运行时异常，顶栏无游离 Debug 按钮且无 `debug-float` 残留；交互演示已经 Jove 审阅确认定稿。
- **6 张纯矢量 SVG 校验（通过）**：Python `xml.etree.ElementTree` 解析全部合法，零 `<image>` 嵌入，严格 `0px` 直角（零 `rx`/`ry`），所有 `<rect>` 与 `<text>` 坐标及估算文本宽度均在 `viewBox` 安全边界内（0 告警）：
  - `01-workspace-architecture.svg`：`1600×1140`，`<g id>` 9 组，`<text>` 122 个；
  - `02-new-session-and-composer.svg`：`1600×1100`，`<g id>` 4 组，`<text>` 112 个；
  - `03-chat-cards-and-decisions.svg`：`1600×1140`，`<g id>` 5 组，`<text>` 118 个；
  - `04-compare-and-batch-commit.svg`：`1600×1140`，`<g id>` 7 组，`<text>` 119 个；
  - `05-inspector-and-debug-panel.svg`：`1600×1120`，`<g id>` 5 组，`<text>` 121 个；
  - `06-themes-and-responsive.svg`：`1600×1080`，`<g id>` 6 组，`<text>` 132 个。
- **未验证项说明**：真实后端持久化与多项目隔离、真实 `@ai-sdk/vue` 流式中断与网络超时「结果未知」回放、移动端软键盘抬起与读屏实机播报，已列明于《设计规范.md》第 7.3 节交由开发落地与测试验收覆盖。
