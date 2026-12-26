# 第五期全站详细设计稿与可编辑 SVG 套件

- 角色：设计
- 人员：Rina
- 里程碑：05-planning
- 跳过环节：无（以第五期产品需求文档与最终整合 Demo 为依据完成详细设计交付，待评审后交开发）

## 2026-12-24 07:23 补齐全站功能清单、26 张可编辑矢量 SVG 及需求验收对照

- 分支：master
- 状态：已完成｜全站 42 项功能清单、5 份详细设计文档与 26 张纯矢量可编辑 SVG 已交付至 `docs/milestones/05-planning/design/specs/`｜待 Jove 评审拍板遗漏与待确认项，评审通过后再移交开发实现

### 过程

以 `docs/milestones/05-planning/需求文档.md`、`product/新版功能与验收条件.md` 及 `design/final-demo/`（`studio.css`、`admin.css`、`magnetic.js`、`basket.js`、`portrait.js`、`libraries.js` 等）为唯一依据，补齐第五期全站详细设计交付套件：

1. 梳理全站 42 项功能（F01–F42），每项精确对应可编辑 SVG 图稿与交互说明章节。
2. 生成 26 张纯矢量可编辑 SVG（零 `<image>` 截图嵌入，全部文字保留为 `<text>` 节点，所有页面区块、模块阶段与控件按语义使用 `<g id="...">` 分组命名）：
   - `system/`（3 张）：三套主题日夜 Token 与品牌全点阵标识、排版与 `100dvh` 响应式壳层、首页第四套磁印时间轴与全站 9 类微动效规范。
   - `screens/`（11 张）：覆盖初始化与登录、首页广场、已发布库与检视、项目管理、工作台草稿与批量栏、版本与项目设置、AI 创作、平台管理（成员/备份、同步/AI）、个人中心（资料/密码/令牌、新增登录设备管理），每张均覆盖桌面 1440、手机 390/320 与夜间模式。
   - `modules/`（6 张）：添加图标五入口与导入 SVG、外部图库与服务器副本同步、跨项目导入与自定义图库三入口、AI 创作全流程与恢复、图标篮抽屉与复制预检、头像裁剪压缩与登录设备定向退出状态机。
   - `components/`（6 张）：顶栏/次导航/侧栏、按钮与表单六态及添加服务商单列对齐、图标单元格与主动多选、检视标题十字对齐与离底批量栏、非模态浮层/抽屉/弹窗/Toast、数据表与移动端卡片/状态条/空态。
3. 逐项对照第五期需求与验收条件形成验收对照表，列出 5 项遗漏/原型差异（L1–L5）及 4 项待 Jove/产品评审拍板的边界问题（Q1–Q4）。

### 改动文件

- 新增 `docs/milestones/05-planning/design/specs/README.md`
- 新增 `docs/milestones/05-planning/design/specs/全站功能清单与设计索引.md`
- 新增 `docs/milestones/05-planning/design/specs/页面与模块交互说明.md`
- 新增 `docs/milestones/05-planning/design/specs/复用组件与动效规范.md`
- 新增 `docs/milestones/05-planning/design/specs/第五期需求验收对照表.md`
- 新增 `docs/milestones/05-planning/design/specs/{system,screens,modules,components}/*.svg`（共 26 张可编辑矢量 SVG）
- 更新 `docs/milestones/05-planning/design/设计规范.md` 与 `docs/milestones/05-planning/design/README.md`（补充 `specs/` 入口链接）
- 新增本日志

### 检查结果

- XML 与可编辑性脚本校验通过：全部 26 张 SVG 均通过 `xml.etree.ElementTree` 解析，`<image>` 标签数均为 0，每张均含可编辑 `<text>` 节点（38–118 个）与语义命名 `<g id="...">` 分组（3–14 组）。
- 链接核验通过：`specs/` 下 5 份 Markdown 文档相对链接断链数为 0。
- 未提交原因：工作区存在先前会话的混合未提交变更，按协作规则保留现场不暂存、不提交、不 push。

### 自检结果

已核对全部色值 Token、控件高度（桌面 40px / 手机 44px）、添加服务商四字段独占整行、检视标题 1px 十字对齐、批量栏留底与安全区、磁印 4s/32s 时序及登录设备异常分支均与第五期需求文档及最终整合 Demo 一致。当前仅完成设计文档与可编辑 SVG 交付，未启动开发，待评审确认 L1–L5 与 Q1–Q4 后再移交开发。
