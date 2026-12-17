# T1-06 基础 SVG 安全净化与单枚导入/浏览后端

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T1-06
- 跳过环节：设计（本任务为 SVG 引擎与图标导入/浏览后端接口，不涉及界面变化）

## 2026-12-17 20:31 实现基础 SVG 安全净化管线、单枚导入分析与提交、图标分页搜索接口

- 分支：master
- 状态：已完成｜`pnpm typecheck`、`pnpm build` 通过；冒烟验证分析返回净化后 SVG 与 `home-icon` 建议标识、提交写入图标并返回默认变换与来源信息、重名返回 `409 ICON_SLUG_CONFLICT`、危险 SVG 返回 `400 UNSAFE_SVG_CONTENT`、按关键词搜索命中且项目 `draftRevision`/`iconCount` 更新；已编写共享包、引擎与图标模块单元测试（开发未执行，待测试角色执行）｜待办：测试执行 T1-06 单测；中文词典/拼音建议、规范化图形指纹、多色检测与单色转换待 T2-02/T2-03｜下一负责人：开发，建议进入 T1-07（前端基础壳、设计令牌与认证/资料/成员页）或 T1-08（前端项目索引与字形标本基础工作台）

### 过程

- 新建 `packages/svg-engine`：引入 `@xmldom/xmldom@0.9.12`，实现 `sanitizeSvg`、`computeGraphicHash` 与 `SvgEngineError`：
  - 解析前拒绝 DOCTYPE/实体声明与首尾混合文本；解析失败映射 `SVG_PARSE_ERROR`，多根/混合兄弟节点映射 `MULTIPLE_SVGS_NOT_ALLOWED`；
  - 按白名单保留矢量元素（`svg`、`g`、`path`、`circle`、`ellipse`、`rect`、`line`、`polyline`、`polygon`、`defs`、`linearGradient`、`radialGradient`、`stop`、`clipPath`、`mask`、`use`），静默移除 `<title>`/`<desc>`/`<metadata>` 与注释/文本节点，其余元素拒绝 `UNSAFE_SVG_CONTENT`；
  - 拒绝 `on*` 事件属性、`javascript:`/`vbscript:` 协议（去除空白、控制字符与反斜杠后检测）、外部引用（`href`/`xlink:href` 仅允许 `use` 的 `#id`、拒绝 `src`、CSS `@import`、`url(http(s)://...)`/`url(//...)`）；
  - 解析或由正向 `width`/`height` 推导规范 `viewBox`，要求至少一个可视绘制节点具有非空几何（`polygon` 至少 3 点、`polyline` 至少 2 点、`line` 非零长度、`use` 需合法 `#id`），否则 `EMPTY_SVG_CANVAS`；输出带 `xmlns` 的净化 SVG；`computeGraphicHash` 计算 SHA-256 指纹。
- 共享包：新增 `icons.ts`（`iconSlugSchema`、`iconKeywordsSchema`、`importAnalyzeSchema`、`importCommitSchema`、`listIconsQuerySchema`、`IconItem`、`IconTransform`/`DEFAULT_TRANSFORM`、`IconSourceMeta`、`ImportAnalysis`、`IconListResponse`，以及 ASCII 文件名 → 建议标识/显示名称函数）；错误码新增 `SVG_PARSE_ERROR`、`MULTIPLE_SVGS_NOT_ALLOWED`、`UNSAFE_SVG_CONTENT`、`EMPTY_SVG_CANVAS`、`ICON_SLUG_CONFLICT`、`ICON_NOT_FOUND`。
- 服务端 `modules/icons`：
  - `POST /api/projects/:id/imports/analyze`：校验未归档项目，执行安全净化与画布校验，返回 `sanitizedSvg`、`viewBox`、`suggestedSlug`、`suggestedDisplayName`、`slugAvailable`（不写库）；
  - `POST /api/projects/:id/imports/commit`：重新净化校验后在 `BEGIN IMMEDIATE` 事务内校验标识唯一与分组归属，写入 `project_icons`（默认 `mode = font`、`unicode = null`、默认变换、`sourceMeta` 区分 `local_file`/`paste`），递增项目 `draftRevision` 刷新 `updatedAt` 并返回 `201 { icon }`；
  - `GET /api/projects/:id/icons`：支持 `q`（标识/显示名称/关键词不区分大小写子串匹配并转义通配符）、`groupId`（分组 ID 或 `ungrouped`）、`page`/`pageSize` 分页（默认 1/24，上限 100），按创建时间与 ID 倒序返回 `icons/total/page/pageSize/totalPages`；
  - `GET /api/projects/:id/icons/:iconId`：返回单个图标详情，缺失返回 `404 ICON_NOT_FOUND`。
- 工程配置：服务端新增 `@rinova/svg-engine` workspace 依赖；根脚本 `dev:*` 与 `typecheck` 改为先构建全部 `packages/*`。
- 文档同步：`接口契约.md` 补充图标对象、SVG 安全规则、导入分析与提交、图标列表与详情接口及错误码。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过。
- 引擎边界冒烟：合法 SVG 输出含规范化 `viewBox` 与 `xmlns`；脚本/事件/外部引用/DOCTYPE/多根/空画布分别返回对应错误码；带 `xmlns:xlink` 的外部 `xlink:href` 被拒绝，内部 `#id` 引用保留。
- 服务冒烟：`imports/analyze` 返回建议标识 `home-icon` 与可用状态；`imports/commit` 返回图标对象且 `sourceMeta.kind = "paste"`；重复标识 `409`；含 `<script>` 返回 `400 UNSAFE_SVG_CONTENT`；`icons?q=house` 命中已导入图标；项目详情 `draftRevision = 1`、`iconCount = 1`。
- 未执行任何单元测试（测试角色负责）。

### 改动文件

- `package.json`
- `pnpm-lock.yaml`
- `packages/shared/src/icons.ts`
- `packages/shared/src/icons.test.ts`
- `packages/shared/src/error-codes.ts`
- `packages/shared/src/index.ts`
- `packages/svg-engine/package.json`
- `packages/svg-engine/tsconfig.json`
- `packages/svg-engine/tsconfig.typecheck.json`
- `packages/svg-engine/src/index.ts`
- `packages/svg-engine/src/sanitize.ts`
- `packages/svg-engine/src/sanitize.test.ts`
- `apps/server/package.json`
- `apps/server/src/app.ts`
- `apps/server/src/modules/icons/service.ts`
- `apps/server/src/modules/icons/routes.ts`
- `apps/server/src/modules/icons/icons.test.ts`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-06-svg-import.md`
