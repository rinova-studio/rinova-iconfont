# context-window-design

- 角色：设计
- 人员：Rina
- 里程碑：07-ai-sdk-core

## 2026-12-26 18:02 完成 AI 创作工作区「上下文窗口」三套可交互视觉方案

- 分支：master
- 状态：已完成三套可交互离线演示与对比总览｜已通过 JS 语法、25 组场景×档位预算矩阵与模拟 DOM 渲染校验｜待 Rina / Jove 评审选型，未提交（工作区含其他未提交成果且需先定稿）｜下一负责人：Rina / Jove 审阅三套方案并确认选型或融合方向

### 过程

1. **现状与需求调研**：
   - 精读 `docs/设计规范.md`、`apps/web/src/assets/tokens.css`、`docs/design/AI创作面板设计说明.md`，对齐 Rinova Iconfont 瑞士精密铸造厂设计语言（纯白/暗色反色、`0px` 建筑直角、`1px` 连续发丝线、雾蓝石青 / 陶土柔砂 / 鼠尾草玉三套低饱和护眼色系、等宽数字 `tabular-nums`）。
   - 检索并阅读现行上下文窗口与预算代码：`apps/web/src/components/workbench/AiConversation.vue`、`ai-context.ts`、`AiWorkspace.vue`、`reasoning-effort.ts`、`apps/server/src/modules/ai/budget.ts`、`context.ts`、`model-specs.ts` 与 `packages/shared/src/ai-context.ts`，提炼真实业务字段（上下文窗口容量及来源、指令与工具、历史对话与画布、单次调用缓存命中/未命中/写入及输入命中率、推理档位与共享输出上限预留、早期压缩摘要与受保护原话、发送前预算阻断 `context_limit`）。
   - 精读 `docs/milestones/07-ai-sdk-core/需求文档.md`（含 commit `ac4a866` 补充的第 06 条「对话按实际发生顺序展示创作过程」及验收条件），将思考与工具调用的默认折叠、原位流式更新、不重置展开态、无摘要不补造、无命令不虚构、敏感命令脱敏、正文命令示例不生成调用条目等要求完整融入共享数据与三套演示。
2. **共享数据与预算引擎**：
   - 在 `shared-data.js` 构建零依赖共享模块，内置 5 组真实场景（初始空态 `2.5K/1M`、常规多轮 `24.8K/128K`、长历史关注态 `96.4K/128K`、临近预警 `116.2K/128K`、超限阻断 `131.5K/128K`）、5 档推理强度实时推演（默认 / 关闭 / 低 / 中 / 高）、任务类型预留推演以及 4 枚手绘 24×24 几何 SVG 候选。
   - 在 `shared-tokens.css` 复用 `apps/web/src/assets/tokens.css` 全部主题变量与 0px 直角基础样式，确保三套方案与总览页在 `file://` 下离线直开零外部依赖。
3. **三套差异化方案设计**：
   - **方案 A（精密游标标尺）**：紧贴输入栏上方锚定的 364px 紧凑浮层，采用瑞士游标卡尺分段刻度条（含 75%/90% 阈值刻痕）+ 标尺与图例悬停双向高亮联动 + 默认折叠的缓存/推理推演/摘要抽屉；对话流内采用低噪声单行标尺式过程折叠轨，支持点击「标尺定位」直连浮层对应分段。
   - **方案 B（径向仪表账本）**：输入栏上方双栏 556px 审计浮层（手机自动上下堆叠），左栏为 270° 刻度径向弧形仪表、模型规格卡与 5 档推理微调，右栏全展开精确到个位 token 的排印账本、正文/推理拆分与单次缓存审计；对话流内采用左侧 3px 状态色轨的双列审计卡片与键值表格，点击 token 徽标可定位账本科目。
   - **方案 C（底栏内联预算带）**：位于输入区上方正常文档流内的零遮挡内联展开面板，不遮挡任何对话气泡；常态为 34px 微缩预算带，展开呈现区块式空间图谱（Spatial Block Map）、任务类型×推理档位双维实时推演（量化可释放空间）与快捷决策入口；对话流内采用 1px 连续时序纵轨串联思考、正文与工具节点，点击「高亮预算分区」同屏联动底栏图谱。
4. **对比入口与文档**：
   - 创建 `index.html` 统一对比总览页，支持三套方案并排对比 / 单方案聚焦、一键同步切换 5 组场景、完成态/流式进行态、三套色系、日/夜主题与桌面/手机 390px 视口，并附差异维度对比矩阵与直达场景链接。
   - 创建 `README.md` 汇总设计思路、核心差异、场景覆盖与验收核对点。

### 改动文件

- `docs/milestones/07-ai-sdk-core/design/context-window/shared-tokens.css`（新增）
- `docs/milestones/07-ai-sdk-core/design/context-window/shared-data.js`（新增）
- `docs/milestones/07-ai-sdk-core/design/context-window/方案A-精密游标标尺.html`（新增）
- `docs/milestones/07-ai-sdk-core/design/context-window/方案B-径向仪表账本.html`（新增）
- `docs/milestones/07-ai-sdk-core/design/context-window/方案C-底栏内联预算带.html`（新增）
- `docs/milestones/07-ai-sdk-core/design/context-window/index.html`（新增）
- `docs/milestones/07-ai-sdk-core/design/context-window/README.md`（新增）
- `docs/milestones/07-ai-sdk-core/logs/design/2026-12-26-jiuzhang-song-rina-context-window-design.md`（新增）

### 检查结果

- 权限边界核对：`git status --short` 确认仅写入 `docs/milestones/07-ai-sdk-core/design/context-window/` 与 `docs/milestones/07-ai-sdk-core/logs/design/`，未触碰任何业务代码（`apps/`、`packages/`、`test/`）或其他角色文档；按要求未执行 `git commit` 和 `git push`。
- 静态资源与规范核对：4 份 HTML 及 `shared-tokens.css` 均无外部 CDN 请求、无断裂相对链接、无非 `0px` 圆角、无 emoji 替代图标；三套色系（雾蓝石青 / 陶土柔砂 / 鼠尾草玉）与日/夜变量完整对齐 `tokens.css`。

### 自检结果

- **JS 语法与预算引擎校验**：通过 Node `vm.Script` 校验 `shared-data.js` 与 4 份 HTML 内联脚本语法全部通过；在执行 5 组场景 × 5 档推理（共 25 组）计算矩阵时发现并修复了 `tokenLabel()` 中 `Number(...).replace` 的类型错误，修复后 25 组计算结果全部精确、无 `NaN`/`undefined`。
- **模拟 DOM 渲染校验**：在 Node 模拟 DOM 环境下对 4 份 HTML 遍历全部 5 组场景与流式态执行启动与渲染逻辑，零运行时异常，渲染输出无 `undefined`、`NaN` 或 `[object Object]`。
- **未验证项说明**：当前标准沙盒环境无法读取用户缓存目录中的 Playwright Chromium 二进制（`/Users/jove/Library/Caches/ms-playwright/...`），故未执行真实浏览器像素截图；请在本地浏览器以 `file://` 直接打开 `index.html` 及三套独立 HTML 核查实机视觉细节与动效手感。

## 2026-12-26 18:23 产出精简融合版（方案 C 零遮挡内联 × 方案 A 精密游标标尺）

- 分支：master
- 状态：已完成精简融合版可交互离线演示并更新总览入口｜已通过语法、5 场景×双态渲染及减法项清零核验｜待 Rina / Jove 复核，未提交未推送｜下一负责人：Rina / Jove 复核精简融合版并确认是否交接开发实施

### 过程

1. 按 Rina 与 Jove 评审确定的方向，新建独立离线演示 `方案融合-内联精密标尺.html`（复用 `shared-data.js` 与 `shared-tokens.css`，保留原 A/B/C 三份文件对照）：
   - **交互基础（方案 C）**：上下文面板置于输入区上方正常文档流内平滑展开/收起，完全零遮挡对话气泡；保留常驻微缩触发条、`Esc` 收起还焦、左对话右画布真实语境、5 组共享场景、完成态/流式态切换、三套色系、日/夜主题与桌面/手机 390px 预览。
   - **核心视觉（方案 A）**：采用瑞士精密游标分段标尺（`0px` 直角、`1px` 发丝线、`tabular-nums` 等宽数字、标尺分段与下方占用明细行双向悬停/聚焦高亮联动）。
   - **面板严格做减法**：仅保留 5 项信息——预计已用（token 与占比）、总容量、预计剩余、精密标尺、占用明细（指令与工具 / 当前对话 / 输出预留 / 预计剩余或超出额度）；彻底移除「关注区间」「早期摘要正文」「本轮预算推演」；当场景发生历史压缩（长历史 / 临近上限 / 超出预算）时仅展示一行简短提示「部分历史对话已压缩」。
   - **过程折叠保持独立**：对话流里的思考记录和工具记录各自独立折叠、点击独立展开/收起，流式切换保留展开状态，移除与上下文面板的强耦合跳转按钮。
2. 更新 `index.html` 与 `README.md` 顶部，补充「精简融合版 · 内联精密标尺」的醒目直达入口及页内全宽预览切换（原 A/B/C 对比入口完整保留）。

### 改动文件

- `docs/milestones/07-ai-sdk-core/design/context-window/方案融合-内联精密标尺.html`（新增）
- `docs/milestones/07-ai-sdk-core/design/context-window/index.html`（更新：顶部新增精简融合版直达条与页内聚焦预览）
- `docs/milestones/07-ai-sdk-core/design/context-window/README.md`（更新：顶部补充精简融合版直达入口与规格摘要）
- `docs/milestones/07-ai-sdk-core/logs/design/2026-12-26-jiuzhang-song-rina-context-window-design.md`（追加本节）

### 检查结果

- 磁盘文件核对：确认 `方案融合-内联精密标尺.html` 与原 A/B/C、`index.html`、`README.md`、`shared-data.js`、`shared-tokens.css` 均真实存在；`index.html` 全部 10 处与融合版 2 处相对引用均有效，无外部 CDN。
- 边界核对：`git status --short` 确认未触碰任何业务代码（`apps/`、`packages/`、`test/`）或其他角色文档，未提交、未推送。

### 自检结果

- **JS 语法与静态规范校验（通过）**：Node `vm.Script` 校验 `方案融合-内联精密标尺.html` 与更新后的 `index.html` 全部通过；严格 `0px` 圆角、零 emoji 替代图标。
- **5 场景 × 完成态/流式态模拟 DOM 渲染与减法清零校验（通过）**：
  - 全部 10 组组合渲染零异常，输出无 `undefined`、`NaN`、`[object Object]`；
  - 确认 5 项保留字段（预计已用、总容量、预计剩余、精密标尺、占用明细）在全部场景均正确渲染；
  - 确认 3 项已删除内容（「关注区间 / 空间关注」「早期摘要 / 压缩摘要 / 受保护原话 / `<details>`」「预算推演 / 任务类型」）及过程耦合按钮（「标尺定位 / 高亮预算分区」）均彻底清零；
  - 确认仅在发生历史压缩的 3 个场景（长历史 / 临近上限 / 超出预算）展示单行「部分历史对话已压缩」，空态与常规多轮不显示该提示。
- **未验证项说明**：受限于标准沙盒无法读取用户缓存中的 Chromium 二进制，未做真机像素截图，请在本地浏览器以 `file://` 直接打开验证。

## 2026-12-26 18:29 收紧精简融合版临近上限与超限态表达

- 分支：master
- 状态：已完成精简融合版临近上限/超限态收紧并同步文档｜已通过 JS 语法与全部 5 场景断言校验｜待 Rina / Jove 复核，未提交未推送｜下一负责人：Rina / Jove 确认最终收口意见

### 过程

1. 按 Rina 收紧意见更新 `方案融合-内联精密标尺.html`：
   - **移除临近上限整栏提示与建议按钮**：彻底删除「上下文空间紧张」「建议开启新创作或调低推理档位」整栏横幅以及面板内所有快捷操作按钮（`limit-bar`、`limit-btn` 与 `data-quick-action`）。
   - **临近上限（90%+）极简变色表达**：仅将「精密标尺」（轨道边框与当前对话段）与「预计剩余」（KPI 数值与明细行数值）切换为警示色 `var(--danger)`，底栏微缩触发条的迷你标尺主段与百分比徽标同步温和呼应警示色，不展示整栏提示横幅；「预计已用」数值保持正常强调色。
   - **真正超限（>100%）极简客观说明**：仅保留一行 `.overflow-note` 客观阻断说明（不含操作建议横幅或按钮），明确未静默降档或删减需求。
2. 同步更新 `index.html` 与 `README.md` 中精简融合版的对应说明。

### 改动文件

- `docs/milestones/07-ai-sdk-core/design/context-window/方案融合-内联精密标尺.html`（更新）
- `docs/milestones/07-ai-sdk-core/design/context-window/index.html`（更新：同步融合版顶部描述）
- `docs/milestones/07-ai-sdk-core/design/context-window/README.md`（更新：同步融合版状态表达说明）
- `docs/milestones/07-ai-sdk-core/logs/design/2026-12-26-jiuzhang-song-rina-context-window-design.md`（追加本节）

### 检查结果

- 权限边界核对：`git status --short` 确认仅改动 `docs/milestones/07-ai-sdk-core/design/context-window/` 与 `docs/milestones/07-ai-sdk-core/logs/design/`，未触碰任何业务代码或其他角色文档，未提交未推送。

### 自检结果

- **JS 语法校验（通过）**：Node `vm.Script` 校验 `方案融合-内联精密标尺.html` 与 `index.html` 均无语法错误。
- **5 场景 × 完成态/流式态模拟 DOM 断言（通过）**：
  - 全部场景无 `undefined`/`NaN`/`[object Object]`，面板内彻底无「上下文空间紧张 / 开启新创作 / 调低推理档位 / 切至低推理 / `<button`」残留；
  - `warning`（临近上限）场景断言：不渲染 `.overflow-note` 整栏提示；精密标尺带 `is-warn` 且当前对话段切换 `var(--danger)`；预计剩余 KPI 带 `is-alert` 且明细值变警示色；底栏微缩触发条同步呼应警示色；
  - `overflow`（超出容量）场景断言：渲染单行 `.overflow-note` 客观阻断说明且无建议按钮；
  - `empty` / `regular` / `long` 场景断言：无警示变色与阻断提示，5 项核心信息完整渲染。

## 2026-12-26 18:39 正式设计定稿与交接开发

- 分支：master
- 状态：已完成正式设计文档与唯一正式设计稿收口｜已通过目录清理核对、相对链接校验、无旧方案/已删项残留断言、JS 语法及 10 组模拟 DOM 渲染校验｜未提交未推送（工作区另有未提交的测试文档及 E2E 脚本，待统一安排）｜下一负责人：开发角色，按《设计规范.md》与 `design/context-window/index.html` 在现有 Vue 技术栈落地实现

### 过程

1. **撰写正式设计规范**：新建 `docs/milestones/07-ai-sdk-core/设计规范.md`，严格按已定稿的唯一方案「内联精密标尺」厘清交付范围、明确删减项与红线、与现行代码的变更对照、视觉规范（空间锚点/双端布局/尺寸排印/三色日夜变量/精密标尺/独立过程折叠条）、交互逻辑（`0fr ↔ 1fr` 平滑内联展开、`Esc` 逐层关闭守卫与还焦、双向悬停/聚焦高亮、思考与工具独立折叠及流式稳定态、无障碍属性）、完整状态矩阵（上下文 5 大状态 + 思考状态矩阵 + 工具状态矩阵 + 演示与生产边界）以及开发交接验收核对清单。
2. **正式设计稿目录唯一化收口**：
   - 将已确认收紧的「内联精密标尺」定稿提升为唯一入口 `docs/milestones/07-ai-sdk-core/design/context-window/index.html`，更新页面标题与顶栏为正式设计稿口径，并明确标注离线演示控制条非生产组件；移除旧跨帧同步代码。
   - 清理 `shared-data.js`、`shared-tokens.css` 与 `README.md` 中所有仅服务于旧探索稿的多余字段、样式与多方案表述，使设计稿、说明文档与《设计规范.md》完全一致。
   - 删除 4 份已淘汰/过渡探索稿：`方案A-精密游标标尺.html`、`方案B-径向仪表账本.html`、`方案C-底栏内联预算带.html`、`方案融合-内联精密标尺.html`。
3. **交接对象与交接物**：
   - 交接对象：开发角色（Developer）
   - 正式交接物：`docs/milestones/07-ai-sdk-core/设计规范.md`、`docs/milestones/07-ai-sdk-core/design/context-window/index.html`（及同目录 `shared-data.js`、`shared-tokens.css`、`README.md`）

### 改动文件

- `docs/milestones/07-ai-sdk-core/设计规范.md`（新增：第七期上下文窗口与过程折叠正式设计规范）
- `docs/milestones/07-ai-sdk-core/design/context-window/index.html`（更新：收口为唯一正式定稿交互演示）
- `docs/milestones/07-ai-sdk-core/design/context-window/shared-data.js`（更新：清理旧探索稿冗余字段，保留 5 场景与过程记录演示数据）
- `docs/milestones/07-ai-sdk-core/design/context-window/shared-tokens.css`（更新：清理旧探索稿冗余样式）
- `docs/milestones/07-ai-sdk-core/design/context-window/README.md`（更新：收口为正式设计稿目录说明）
- `docs/milestones/07-ai-sdk-core/design/context-window/方案A-精密游标标尺.html`（删除）
- `docs/milestones/07-ai-sdk-core/design/context-window/方案B-径向仪表账本.html`（删除）
- `docs/milestones/07-ai-sdk-core/design/context-window/方案C-底栏内联预算带.html`（删除）
- `docs/milestones/07-ai-sdk-core/design/context-window/方案融合-内联精密标尺.html`（删除）
- `docs/milestones/07-ai-sdk-core/logs/design/2026-12-26-jiuzhang-song-rina-context-window-design.md`（追加本节）

### 检查结果

- 目录收口核对：`docs/milestones/07-ai-sdk-core/design/context-window/` 仅保留 4 个正式定稿文件（`README.md`、`index.html`、`shared-data.js`、`shared-tokens.css`），4 份旧探索稿已彻底移除。
- 链接核对：`设计规范.md`（5 处链接）、`README.md`（5 处链接）与 `index.html`（2 处本地资源引用）全部有效，零外部 CDN。
- 权限边界与提交核对：`git status --short` 确认未修改任何业务代码（`apps/`、`packages/`、`test/`）或其他角色文档；因工作区当前另有未提交的测试文档及 E2E 脚本且待统一安排，本步未执行 `git commit` 与 `git push`。

### 自检结果

- **JS 语法与静态规范校验（通过）**：Node `vm.Script` 校验 `shared-data.js` 与 `index.html` 均无语法错误；`index.html` 与 `shared-tokens.css` 严格 `0px` 圆角、零 emoji 图标。
- **无旧方案与已删项残留断言（通过）**：自动化扫描 `设计规范.md` 与 `design/context-window/` 全部 4 个文件，确认零旧 A/B/C 竞选对照表述，且演示产物中零「关注区间 / 早期摘要 / 预算推演 / 上下文空间紧张 / 建议按钮 / 过程面板跳转耦合」残留。
- **10 组模拟 DOM 渲染断言（通过）**：覆盖全部 5 组上下文场景 × 完成态/流式进行态，零运行时异常、无 `undefined`/`NaN`/`[object Object]`；5 项核心信息必现；仅 `long`/`warning`/`overflow` 显示单行「部分历史对话已压缩」；`warning` 无整栏横幅且标尺/预计剩余/微缩条切换 `--danger`；`overflow` 仅展示单行客观 `.overflow-note` 阻断说明。
- **未验证项说明**：标准沙盒未开放浏览器二进制，未执行真机像素截图、软键盘抬起与屏幕阅读器实机测试，已写入《设计规范.md》第 5.2 节供开发落地后由测试验收覆盖。

## 2026-12-26 18:49 补齐 4 张纯矢量可编辑视觉稿 SVG 并同步文档索引

- 分支：master
- 状态：已完成第七期正式视觉稿 SVG 套件（4 张）补齐并同步《设计规范.md》与目录说明｜已通过 XML 合法性、坐标边界、纯矢量与零残留校验｜未提交未推送（待统一安排）｜下一负责人：开发角色，结合《设计规范.md》、交互稿 `index.html` 与 4 张视觉稿 SVG 落地实现

### 过程

1. 参照第五期 `docs/milestones/05-planning/design/specs/` 的纯矢量可编辑 SVG 标准，在 `docs/milestones/07-ai-sdk-core/design/context-window/svg/` 下新建 4 张基于唯一正式定稿「内联精密标尺」的纯矢量可编辑 SVG：
   - `01-context-window-overview.svg`（`1600 × 1080`）：桌面工作区完整语境（收起态 vs 内联展开零遮挡对照）、5 项核心信息与双向悬停高亮标注、组件尺寸排印与收口红线。
   - `02-context-window-states.svg`（`1600 × 1060`）：上下文窗口 5 大状态矩阵（初始空态 / 常规多轮 / 长历史单行压缩提示 / 临近上限 91% 仅标尺、预计剩余与触发条变 `--danger` 无整栏横幅 / 超出容量 103% 单行客观阻断说明无建议按钮）及状态规则与容量未知边界速查。
   - `03-process-fold-thinking-and-tools.svg`（`1600 × 1040`）：思考记录 4 态、工具记录 4 态（含脱敏命令、无命令省略命令行、校验拦截、正文命令示例不误生成工具条）及同轮交替穿插顺序与流式稳定性规则。
   - `04-themes-and-responsive.svg`（`1600 × 1060`）：雾蓝石青 / 陶土柔砂 / 鼠尾草玉 × 日间/夜间六态对照（含 91% 警示色对比）及 390px 手机端内联展开与底部安全区布局。
2. 同步在 `docs/milestones/07-ai-sdk-core/设计规范.md` 顶部及第 2、4、5 节链接这 4 张 SVG；在 `docs/milestones/07-ai-sdk-core/design/context-window/README.md` 补充 `svg/` 套件清单表。

### 改动文件

- `docs/milestones/07-ai-sdk-core/design/context-window/svg/01-context-window-overview.svg`（新增）
- `docs/milestones/07-ai-sdk-core/design/context-window/svg/02-context-window-states.svg`（新增）
- `docs/milestones/07-ai-sdk-core/design/context-window/svg/03-process-fold-thinking-and-tools.svg`（新增）
- `docs/milestones/07-ai-sdk-core/design/context-window/svg/04-themes-and-responsive.svg`（新增）
- `docs/milestones/07-ai-sdk-core/设计规范.md`（更新：顶部与对应章节补齐 4 张 SVG 链接）
- `docs/milestones/07-ai-sdk-core/design/context-window/README.md`（更新：补充 `svg/` 纯矢量视觉稿清单表）
- `docs/milestones/07-ai-sdk-core/logs/design/2026-12-26-jiuzhang-song-rina-context-window-design.md`（追加本节）

### 检查结果

- 工作区边界核对：`git status --short` 确认仅改动设计角色范围文件，未修改任何业务代码（`apps/`、`packages/`、`test/`）或其他角色文档，未提交、未推送。
- 链接核对：`设计规范.md` 全部 14 处相对链接与 `design/context-window/README.md` 全部 9 处相对链接均有效。

### 自检结果

- **XML 合法性与纯矢量约束（通过）**：Python `xml.etree.ElementTree` 解析全部 4 张 SVG 均合法：
  - `01-context-window-overview.svg`：`1600×1080`，`<g id>` 8 组，`<text>` 154 个，`<image>` 0 个；
  - `02-context-window-states.svg`：`1600×1060`，`<g id>` 13 组，`<text>` 197 个，`<image>` 0 个；
  - `03-process-fold-thinking-and-tools.svg`：`1600×1040`，`<g id>` 17 组，`<text>` 104 个，`<image>` 0 个；
  - `04-themes-and-responsive.svg`：`1600×1060`，`<g id>` 11 组，`<text>` 142 个，`<image>` 0 个。
- **坐标边界与规范核对（通过）**：所有 `<rect>` 与 `<text>` 均在各自 `viewBox` 边界内无越界；严格 `0px` 直角（零 `rx`/`ry`）；零 emoji；零旧方案（A/B/C）及已删项（关注区间 / 早期摘要正文 / 预算推演 / 临近上限整栏横幅与建议按钮）残留；精校展开面板底边与输入区顶边像素级齐平。
