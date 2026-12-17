# T1-08 前端项目索引与字形标本基础工作台

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T1-08
- 跳过环节：产品（需求已由 R03/R04/R06/R10 与 T1-05/T1-06 契约明确）；设计（按 `设计规范.md` 与 `rinova-foundry-web.html` 既定视觉稿落地，无新增设计变更）

## 2026-12-17 20:39 实现共享项目索引页与字形标本基础工作台

- 分支：master
- 状态：已完成｜`pnpm typecheck`、`pnpm build` 通过；浏览器实测空列表状态、新建项目并进入工作台、新建分组、粘贴 SVG 校验/导入并实时投影、按关键词搜索与清空筛选、前景色/底色预览切换、删除分组后图标归入未分组、项目改名均符合预期；已编写工具函数单元测试（开发未执行，待测试角色执行）｜待办：测试执行 T1-08 单测与 E2E；文件上传导入的浏览器实测待测试角色覆盖；图标抽屉/批量操作待 T2-07/T2-08；字体配置待 M2；版本交付待 M3｜下一负责人：开发，建议进入 T1-09（单容器 Docker 部署与 M1 单元测试/契约收口）

### 过程

- 前端 API 与 Store：
  - `api/projects.ts` 封装项目列表/创建/详情/改名、分组列表/创建/删除、图标列表分页筛选、导入分析/提交接口；
  - `stores/projects.ts` 管理项目列表查询（请求序号防竞态）、创建与改名；`stores/specimen.ts` 管理当前项目、分组与未分组计数、图标分页列表、搜索词/激活分组/页码、悬停图标、预览参数（字号 20–54、前景色、底色）与投影图标计算。
- 工具：`utils/svg.ts` 的 `prepareSvgForPreview` 将图标预览统一为 `currentColor` 并支持前景色内联覆盖；`parseKeywordsInput` 支持中英文逗号分词与去重；`utils/format.ts` 提供时间与 Unicode 格式化。
- 项目索引 `/projects`（`views/ProjectsView.vue`）：
  - 页面标题、搜索框（250ms 防抖服务端搜索 `q`）与 `+ 新建项目` 主按钮；
  - 行式项目列表展示序号、名称、标识、草稿状态标签（草稿为空/未发布有草稿/草稿有变更/与最新一致/归档只读/发布中）、图标数、最新版本、创建者与更新时间，提供「改名」「打开 →」；
  - 空状态区分「团队还没有项目」与「没有匹配的项目」并给出新建/清空搜索入口；新建项目弹窗校验名称与可选标识，创建成功后直接进入工作台；改名弹窗调用 `PATCH /api/projects/:id`。
- 字形标本工作台 `/projects/:projectId`（`views/ProjectWorkbenchView.vue`）：
  - 开屏标本舞台：左侧项目标识/草稿修订号 Kicker、超大标题、说明与 `+ IMPORT SVG` / `ICONIFY LIBRARY` / `FONT CONFIG`（占位提示）操作；右侧实时 96px 投影台（28px 制图方格、克莱因蓝十字线、顶部 Unicode/来源元信息、底部 `.icon-{slug}` 与名称/修改人/时间），随矩阵悬停实时切换；
  - 排印标尺（吸顶于顶栏下）：全部/自定义分组/未分组切换与计数、`+ 分组`、`删此组`、搜索框与清空、字号滑块、前景色色块循环（默认/克莱因蓝/危险红）、画布底色循环（DEFAULT/WHITE/DARK）；
  - 建筑感字形矩阵：`repeat(auto-fill, minmax(176px, 1fr))` 等比方格、1px 网格、悬停整格克莱因蓝反白、左上 Unicode/SVG、右上分组或 `SVG ONLY`、底部显示名称与英文标识；分页控件在 `totalPages > 1` 时展示；
  - 新建分组弹窗与删除分组二次确认弹窗，删除后图标归入未分组并刷新项目与分组计数；项目不可用时展示返回项目索引入口。
- 单枚导入弹窗（`components/workbench/ImportSvgModal.vue`）：支持「上传 SVG 文件」（自动读取并分析）与「粘贴单枚 SVG 源码」双模式；调用 `imports/analyze` 展示净化预览、`VIEWBOX` 与建议标识/名称，填写英文标识、显示名称、关键词与所属分组后调用 `imports/commit`；展示内容校验错误、标识冲突与字段校验错误；取消不写入项目。
- 路由与顶栏：`/` 重定向至 `/projects`，新增 `/projects/:projectId` 工作台路由；顶栏「字形标本」在工作台路由激活、「项目索引」在列表路由激活。
- 其余占位路由（`/library`、`/versions`）保持不变。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过。
- 浏览器冒烟（本地后端 + Vite 开发服务器）：登录后 `/projects` 展示空状态；新建项目「管理后台 / admin-console」进入 `/projects/:id` 空工作台；新建分组「导航」；粘贴单枚 SVG 校验通过并填写 `home`、`首页`、关键词 `主页, 房子, house`、分组 `导航` 导入成功，舞台投影与矩阵显示该图标、分组计数更新；搜索 `house` 命中、搜索 `zzz` 显示无结果空态并可一键清空筛选；前景色切换为克莱因蓝、底色切换为 WHITE 后单元格样式与图形颜色生效；删除分组「导航」后提示图标移至未分组，分组条变为 `全部 (1) / 未分组 (1)`，单元格右上显示「未分组」；返回项目索引改名「新管理后台」成功。
- 未执行任何单元测试（测试角色负责）。

### 改动文件

- `apps/web/src/api/projects.ts`
- `apps/web/src/stores/projects.ts`
- `apps/web/src/stores/specimen.ts`
- `apps/web/src/utils/svg.ts`
- `apps/web/src/utils/svg.test.ts`
- `apps/web/src/utils/format.ts`
- `apps/web/src/components/SvgGlyph.vue`
- `apps/web/src/components/workbench/ImportSvgModal.vue`
- `apps/web/src/views/ProjectsView.vue`
- `apps/web/src/views/ProjectWorkbenchView.vue`
- `apps/web/src/router/index.ts`
- `apps/web/src/components/layout/Masthead.vue`
- `docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-08-project-workbench.md`
