# T2-02 SVG 引擎进阶能力与离线中文词典

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T2-02
- 跳过环节：产品、设计（引擎与共享包能力实现，无需求与界面变化）

## 2026-12-18 00:43 实现离线词典拼音建议、规范化指纹、多色检测/单色转换、统一变换与纯描边转轮廓管线

- 分支：master
- 状态：已完成｜共享包新增离线中文 UI 图标词典 + `pinyin-pro` 建议标识、统一光学变换矩阵与校验 Schema；SVG 引擎新增规范化指纹、多色/渐变检测、单色转换、SVG 变换烘焙与 `stroke-outline` 纯描边转轮廓管线；更新服务端文件名建议断言与接口契约、核心引擎设计；`pnpm typecheck`、`pnpm build` 通过，并通过构建产物冒烟核对关键行为；已为新增/变更逻辑编写单元测试（开发未执行，待测试角色执行）｜待办：测试执行 T2-02 单元测试；T2-03/T2-04 将多色检测/单色转换/指纹接入导入与单色接口；T2-07 使用共享变换矩阵与烘焙；T3-01 使用 `outlineStrokes` 与锁定字体工具链｜下一负责人：开发（T2-03 或 T2-04）

### 过程

- 离线中文词典与标识建议（`packages/shared`）：
  - 新增 `src/dict/zh-icon-dict.json`（197 个常见导航/操作/状态/系统管理词条，如 `用户管理 → user-management`、`订单中心 → order-center`、`首页 → home`）；
  - `icons.ts` 的 `suggestSlugFromFileName` 改为：ASCII 规范化 + 词典最长匹配分词组合（如 `用户管理中心 → user-management-center`）+ 未命中中文片段调用 `pinyin-pro@3.29.5`（`toneType: 'none', separator: '-', type: 'string'`）兜底（如 `星河入口 → xing-he-ru-kou`、`Hello 世界 → hello-shi-jie`），最终清洗并校验 `iconSlugSchema`，不合法返回 `null`；
  - 服务端 `imports/analyze` 自动复用新建议逻辑；同步更新 `接口契约.md` 与 `icons.test.ts` 断言。
- 统一光学变换（`packages/shared/src/transform.ts`）：
  - 新增 `iconTransformSchema`、`parseViewBox`、`identityMatrix`、`multiplyMatrices`、`applyMatrix`、`isIdentityMatrix`、`matrixScaleFactor`、`matrixToSvgString`、`parseSvgTransform`（支持 `matrix`/`translate`/`scale`/`rotate`/`skewX`/`skewY` 及多段组合）、`composeTransformMatrix`、`transformToSvgAttribute`；
  - 明确 `offsetX`/`offsetY` 以 viewBox 宽高百分比计（`dx = offsetX / 100 × width`，`dy = offsetY / 100 × height`），顺序为中心平移到 `(cx+dx, cy+dy)` → 旋转 → 翻转缩放 → 移回 `(-cx,-cy)`；同步更新 `核心引擎设计.md` 1.4 节。
- 规范化图形指纹（`packages/svg-engine/src/fingerprint.ts`）：
  - `canonicalizeSvg` 解析并重序列化：属性按字典序排序，去除 `class`/`data-*`/`xmlns`/`xmlns:*` 与 `title`/`desc`/`metadata`/注释；规范化颜色（`#FFF` → `#ffffff`、`#RGBA` 展开、`rgb()/rgba()` 与常见命名色 → 十六进制、关键字小写）、数值（去多余尾零/前导零、路径命令与数值空白归一）、`style` 声明按属性排序并归一颜色/数值；`computeGraphicHash` 对规范化 XML 计算 SHA-256；`sanitize.ts` 保留错误类与哈希再导出，错误类拆至 `errors.ts` 避免循环依赖。
- 多色检测与单色转换（`packages/svg-engine/src/color.ts`）：
  - `analyzeSvgColors`/`detectMulticolor`：继承解析 `fill`/`stroke`/`stroke-width`/宽透明度与 `style` 覆盖，忽略 `none`/`transparent`/`currentColor`，检测 `linearGradient`/`radialGradient` 声明或 `url(#...)` 引用，以及 `use` 内部引用；渐变或去重颜色数 > 1 判为多色；
  - `convertToMonochrome`：移除渐变与 `stop` 定义（清理空 `defs`），将所有可见填充/描边统一为 `currentColor`、不可见设为 `none`，显式保留 `fill-rule="evenodd"`、描边宽度/端点/连接、非颜色 `style` 声明与 `use` 的 `href`，不修改原输入。
- SVG 变换烘焙（`packages/svg-engine/src/transform-svg.ts`）：`applyTransformToSvg` 对默认变换原样返回，其余以外层 `<g transform="matrix(...)">` 包裹全部子节点，保留原始多色与渐变。
- 纯描边转轮廓管线（`packages/svg-engine/src/stroke-outline.ts`）：
  - 懒初始化 `stroke-outline@0.1.8` WASM；支持 `path`/`circle`/`ellipse`/`rect`（含圆角）/`line`/`polyline`/`polygon` 转绝对路径，继承 `fill`/`stroke`/线宽/端点/连接/miterlimit/fill-rule/透明度与 `transform`，并支持内部 `use` 展开；
  - 先用 `stroke-outline` Path 解析并展开弧线为绝对命令，再按累计矩阵变换路径坐标并按矩阵缩放因子缩放线宽，调用 `buildOutline` 生成 `nonzero` 轮廓；保留填充分支（含 `evenodd`）与颜色/`currentColor`，忽略不可见图形，输出仅含绝对 `<path>` 的 SVG。
- 导出与文档：`packages/svg-engine/src/index.ts` 导出全部新函数；`接口契约.md` 新增「共享包导出（开发契约）」并记录 T2-02 变更。
- 测试：新增 `packages/shared/src/transform.test.ts`、`packages/svg-engine/src/{fingerprint,color,transform-svg,stroke-outline}.test.ts`，更新 `icons.test.ts`、`sanitize.test.ts` 与服务端 `icons.test.ts`。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过（shared JSON 词典复制至 `dist/dict/`，server 与 web 构建成功）。
- 构建产物冒烟（Node 脚本）：`用户管理.svg → user-management`、`星河入口.svg → xing-he-ru-kou`、`首页.svg → home`、`2home.svg → null`；规范化哈希对属性顺序/颜色/数值等价输入一致；多色/渐变检测与单色转换输出符合预期；`outlineStrokes` 7 种基础图形均输出绝对 `<path>`、round/butt 端点边界、复合镂空 4 轮廓、`translate/scale` 与 `use` 继承均符合预期。
- 未执行任何单元测试（`pnpm test` 由测试角色执行）。

### 改动文件

- `packages/shared/package.json`
- `packages/shared/src/dict/zh-icon-dict.json`
- `packages/shared/src/icons.ts`
- `packages/shared/src/icons.test.ts`
- `packages/shared/src/index.ts`
- `packages/shared/src/transform.ts`
- `packages/shared/src/transform.test.ts`
- `packages/svg-engine/src/errors.ts`
- `packages/svg-engine/src/sanitize.ts`
- `packages/svg-engine/src/sanitize.test.ts`
- `packages/svg-engine/src/fingerprint.ts`
- `packages/svg-engine/src/fingerprint.test.ts`
- `packages/svg-engine/src/color.ts`
- `packages/svg-engine/src/color.test.ts`
- `packages/svg-engine/src/transform-svg.ts`
- `packages/svg-engine/src/transform-svg.test.ts`
- `packages/svg-engine/src/stroke-outline.ts`
- `packages/svg-engine/src/stroke-outline.test.ts`
- `packages/svg-engine/src/index.ts`
- `apps/server/src/modules/icons/icons.test.ts`
- `pnpm-lock.yaml`
- `docs/milestones/01-init/接口契约.md`
- `docs/milestones/01-init/develop/核心引擎设计.md`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t2-02-svg-engine-advanced.md`
