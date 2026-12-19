# v1-1-ux-requirements

- 角色：产品
- 人员：Rina
- 里程碑：02-ux-design-optimization

## 2026-12-19 16:01 完成 V1.1 交互流程与产品体验优化需求定稿

- 分支：feat/v1.1
- 状态：已完成｜已完成现有 V1.0 全站走查，结合用户确认的极简架构方向编写并定稿里程碑 02 `需求文档.md`｜无阻塞｜下一负责人：设计（按本期 `需求文档.md` 输出完整流程的交互视觉稿 HTML Demo 与 `设计规范.md`）

### 过程

1. 走查现有 V1.0 前端路由、顶栏、项目列表、工作台、多来源图标库、版本交付、平台管理及核心弹窗/抽屉，定位信息架构割裂、消费态与生产态混杂、单图双保存、多选条延迟、内部需求编号外露等核心痛点。
2. 与用户确认 V1.1 重构方向：
   - 首页作为已发布图标库广场（卡片墙 + 纯净项目使用页）；
   - 项目管理作为团队工作台入口，所有本地图标、外部图标引入、分组微调、字体配置与版本管理全部收敛到具体项目内部统一闭环；
   - 平台管理精简为纯粹运维层（成员账号管理、备份与恢复、离线同步总开关），移除平台级图标源集中管控。
3. 编写 `docs/milestones/02-ux-design-optimization/需求文档.md`，明确信息架构、全流程交互需求、文案洁净规范、能力保留边界及 U01–U07 验收口径。

### 改动文件

- `docs/milestones/02-ux-design-optimization/需求文档.md`
- `docs/milestones/02-ux-design-optimization/logs/product/2026-12-19-jiuzhang-song-rina-v1-1-ux-requirements.md`

## 2026-12-19 21:31 补充需求 U08：基于开源组件库的全站基础与通用组件体系

- 分支：feat/v1.1
- 状态：已完成｜已在里程碑 02 `需求文档.md` 追加第 7 节（V1.1 补充需求：全站基础与通用组件体系及验收口径 U08）｜注：用户口述组件库名为「rinova-cn-view」，文档暂按 `shadcn-vue` 开源组件体系标注并在交接中提示确认｜下一负责人：设计（基于第 7 节组件清单产出完整设计系统规范、逐组件 SVG 设计稿与可交互 HTML 演示文件）

### 过程

1. 响应用户走查反馈：界面仍存在多处原生下拉框（Select）、复选框（Checkbox）、滑块（Slider）与内联开关，与本站 `0px` 建筑直角、三套低饱和护眼色系和夜间模式存在割裂。
2. 在 `docs/milestones/02-ux-design-optimization/需求文档.md` 末尾新增第 7 节（补充需求与 `U08` 验收口径），不改动已验收通过的历史 `U01–U07` 口径。
3. 明确三大类组件清单（基础原语与表单控件 / 容器导航与反馈 / 站点业务通用组件）、交互与无障碍原则，以及设计侧三项交付物（设计系统规范、逐组件 SVG 设计稿、可交互 HTML 演示文件）。

### 改动文件

- `docs/milestones/02-ux-design-optimization/需求文档.md`
- `docs/milestones/02-ux-design-optimization/logs/product/2026-12-19-jiuzhang-song-rina-v1-1-ux-requirements.md`
