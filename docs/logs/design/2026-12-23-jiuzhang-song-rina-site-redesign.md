# site-redesign

- 角色：设计
- 人员：Rina
- 里程碑：无
- 跳过环节：产品（用户直接提出全站设计优化需求，现行需求以 `需求文档.md` 为准；涉及需求取舍的条目已列为「需产品确认」）

## 2026-12-23 20:02 全站深度优化设计与交互 Demo

- 分支：master
- 状态：待验证｜已完成全站设计说明、可离线打开的交互 Demo 与桌面/手机自动走查（23 项通过，无报错）｜「需产品确认」4 项待产品决策；方案待用户评审，未同步到现行 `设计规范.md`｜用户评审 Demo 与设计说明，产品确认 AI 创作记录持久化等事项后再交开发

### 过程

- 按用户要求以独立设计师视角工作，唯一依据为当前正式产品与现有设计架构；未打开仓库内任何其他 Demo（`docs/design/demo-*`、`rinova-*.html`、`platform-experience/`、`AI创作面板/*.html`、里程碑视觉稿）。
- 现状调研：用 1.1.0 构建产物在临时 `DATA_DIR`（/tmp）启动本机服务，灌入示例项目，桌面 1440 与手机 390 逐页截图；两名只读调研代理复核 `apps/web/src` 的 AI 创作链路和全站页面，得出诊断清单（会话易失、新方向与修改混淆、手机端顶栏重叠、管理页无响应式等）。截图仅存放在会话临时目录，未进入仓库。
- 使用项目内 UI/UX Pro Max 生成设计系统建议：自动推荐的深色 OLED 风格与品牌纯白画布冲突，未采用；采纳 App Shell 结构、Minimalism & Swiss 风格条目及无障碍、触控、动效、表单、AI 交互（流式、IME Enter）检查项。
- 设计方向：保留瑞士精密铸造厂品牌语言，重排信息架构（⌘K 全局搜索、手机底部导航、创作台来源页签），逐页优化，并重新设计 AI 创作：单一时间线连续对话、目标签区分新方向与修改、修改不覆盖的版本树、悬置稿、加入后继续改与更新草稿、待加入托盘改名校验、按项目持久化的创作记录、AI 调整会话。
- 构建 `docs/design/site-redesign/` 原生 HTML/CSS/JS Demo（无构建、`file://` 可直接打开）；平台管理与个人资料页由一个子代理按同一组件约定实现，其余由本人完成并统一走查修正。
- 走查中修复：AI 工作区根类名与 `.tag.ai` 等冲突导致布局错乱、创作台空间不足（来源栏改为页签）、手机待加入视图空白、导览按钮遮挡操作、项目列表列宽漂移等。

### 改动文件

- `docs/design/site-redesign/index.html`
- `docs/design/site-redesign/css/app.css`
- `docs/design/site-redesign/js/glyphs.js`、`data.js`、`core.js`、`components.js`、`shell.js`、`pages-consume.js`、`workbench.js`、`studio.js`、`ai.js`、`pages-admin.js`
- `docs/design/site-redesign/设计说明.md`
- `docs/design/site-redesign/screenshots/*.png`
- `docs/logs/design/2026-12-23-jiuzhang-song-rina-site-redesign.md`

### 检查结果

- 全部 JS 通过 `node --check`。
- Playwright（本机 Chrome，`file://`）静态巡检 21 个页面 × 桌面/手机，控制台与页面错误 0。
- 流程巡检 23 项全部通过，明细见设计说明第 9 节。
- 未执行 `pnpm typecheck` / `pnpm build`：本步不涉及正式产品代码。

### 自检结果

- 同会话自检，非独立复核。
- 未验证：真实 AI 模型质量与耗时、正式组件库（reka-ui）落地效果、Safari / 真机触控手势；Demo 中生成、发布、备份、同步均为前端模拟。
- 工作区另有未跟踪目录 `docs/design/platform-experience/`（非本步产生），未读取、未改动、未提交。

## 2026-12-23 23:35 本地 final-demo 交互与布局修正

- 分支：master
- 状态：设计自检完成，交 Jove 审阅。按用户要求直接调整未跟踪原型，跳过产品环节，未进入正式开发或测试。

### 过程

根据前一轮浏览器巡检，分离页面转场和局部反馈，压缩手机工具区，为多选栏留出空间，调整对话滚动和焦点。按项目过滤历史，停止生成时取消定时任务，按关联 ID 更新 AI 草稿，为重复复制分配空闲标识和编码。

### 改动文件

- `design-redesign/final-demo/index.html`
- `design-redesign/final-demo/功能核对清单.md`

### 检查结果

内联脚本语法检查通过。隔离 Chromium 桌面 1600×1000、手机 390×844 自检通过，另查 320、360 宽度。首勾、后续勾选、更多菜单的动效采样分别为两项、一项、一项。手机列表滚动 90px 后返回位置保持。两次新方向加入后草稿 13 → 14 → 15，精修后仍为 15。项目 B 历史从 0 到 1。停止后约 67ms 重发仅显示新结果。三次复制的编码为 E008、E009、E00A。

### 自检结果

仅设计自检，未覆盖 Safari、真机键盘、正式产品或独立验收。旧记录缺少关联 ID 时另存，未迁移历史数据。原型及清单原本未跟踪，按要求不暂存、不提交、不推送。
