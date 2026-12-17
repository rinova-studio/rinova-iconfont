# T3-01 字体编译与不可变发布 ZIP 引擎

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T3-01
- 跳过环节：产品、设计（按既定需求、核心引擎设计与 ADR-05 实现底层编译引擎，无界面与需求变更）

## 2026-12-18 01:26 建立 packages/font-compiler 并实现字体编译与发布 ZIP 管线

- 分支：master
- 状态：已完成｜新增 `@rinova/font-compiler` workspace 包：实现字体图标源图选择（多色取已确认且未过期的单色结果，否则取原图）、保存微调矩阵应用、描边转轮廓、1000 UPM（ascent 850 / descent 150）字形归一化、SVG Font → TTF → 按勾选生成 WOFF/WOFF2、相对路径字体 CSS、仅 SVG 项目短路、`svg/` 原色调整后 SVG、`manifest.json`、离线 `demo.html`、`THIRD_PARTY_LICENSES.txt` 骨架与完整 ZIP；单图标失败按 `{ iconId, slug, reason }` 汇总抛出；补充 `*.test.ts` 单测（仅编写未执行）；`pnpm --filter @rinova/font-compiler build` 与 `typecheck` 通过｜待办：测试执行本包单测；T3-03 将本引擎接入发布编排与原子落盘；M4 补全第三方许可正文｜下一负责人：测试（或由用户安排继续 T3-03）

### 过程

- 新包与依赖（`packages/font-compiler`）：
  - `package.json`：名称 `@rinova/font-compiler`，`type: module`，`main/types/exports` 对齐 `@rinova/svg-engine`；依赖 `@rinova/shared`、`@rinova/svg-engine`、`@xmldom/xmldom@0.9.12`、`fflate@0.8.2`，并按 ADR-05 锁定 `svgicons2svgfont@15.0.1`、`svg2ttf@6.1.0`、`ttf2woff@3.0.0`、`wawoff2@2.0.1`；`pnpm install --filter @rinova/font-compiler...` 更新锁文件。
  - `tsconfig.json` / `tsconfig.typecheck.json`：沿用 `svg-engine` 模板（NodeNext、ES2022 + DOM、`exclude` 单测用于构建，typecheck 包含单测）。
  - `src/vendor.d.ts`：为无类型声明的 `svg2ttf`（MicroBuffer 结果，通过 `toArray()` 提取字节）、`ttf2woff`、`wawoff2` 补充本地模块声明。
- 核心模块：
  - `src/types.ts`：`CompileReleaseInput`、`ReleaseIconSnapshot`、`CompileReleaseResult`、`CompiledFontBundle`、`CompileFontInput`、`PreparedFontGlyph`、`ReleaseManifest` 与图标/字体配置子类型。
  - `src/errors.ts`：`FontCompilerError`（`code`：`INVALID_INPUT` / `INVALID_FONT_CONFIG` / `ICON_COMPILE_FAILED` / `FONT_BUILD_FAILED` / `ZIP_BUILD_FAILED`；`failures: { iconId, slug, reason }[]`）。
  - `src/fonts.ts`：
    - `resolveFontConfig` 复用 `@rinova/shared` 的 `fontConfigSchema` 校验并规范化 `fontDir` 与 `formats` 顺序；存在字体图标时强制至少一种格式。
    - `prepareFontGlyph`：多色字体图标要求 `monochromeSvg` 且 `monochromeStale === false`（否则报错），单色取 `originalSvg`；校验 Unicode 位于 `U+E000–U+F8FF`；经 `applyTransformToSvg` 应用保存微调 → `outlineStrokes` 描边转纯填充路径 → 以 `parseViewBox` 等比缩放居中到 `1000 × 1000` 画布（外包裹归一化矩阵 `<g>`），返回 1000 UPM 字形 SVG。
    - `compileFontBundleFromGlyphs` / `compileFontFiles`：`SVGIcons2SVGFontStream`（`fontHeight: 1000`、`ascent: 850`、`descent: 150`、`fixedWidth: true`、按图标已分配 Unicode 绑定码位与 `slug` 作为 glyph name）→ `svg2ttf`（时间戳取发布生成时间）→ 按 `formats` 顺序生成 WOFF（`ttf2woff`）、WOFF2（`wawoff2` 异步），仅输出勾选格式；返回内存文件映射与 CSS。
    - `buildFontCss`：`@font-face` 仅列出勾选格式（顺序 `woff2` → `woff` → `truetype`），路径由 `posix.join(fontDir, fileName.ext)` 生成；输出 `.baseClass` 与每个字体图标 `.prefix+slug::before { content: "\exxxx"; }`；字体名统一经字符串转义。
  - `src/artifacts.ts`：
    - `buildReleaseManifest` / `buildManifestIcons`：记录 `schemaVersion: 1`、`generator`、项目信息、版本、生成时间、`hasFontIcons`、规范化 `fontConfig`（含 `cssPath` 与 `fontFiles`）及全部图标 `slug/displayName/keywords/mode/svgPath/className/unicode/unicodeLabel/isMulticolor/source`；仅字体图标提供 `className` 与 Unicode 引用，仅 SVG 图标置 `null`。
    - `buildDemoHtml`：完全离线自包含页面，内联样式；字体图标并列展示字体图形与原色 SVG，仅 SVG 图标按原色展示；展示接入说明、文件关系与复制用引用代码；不输出任何外链或脚本。
    - `buildThirdPartyLicenses`：按图标列出来源类型、来源名称、图标集、原始标识、作者、许可与地址，作为 M4 完善前的许可声明骨架。
  - `src/release.ts`：`compileReleaseArtifacts` 全流程内存构建：校验项目/版本/配置、图标 `slug` 合法性与重复、字体图标 Unicode 合法性与重复、逐图标烘焙 `svg/<slug>.svg`（始终使用 `originalSvg` + 保存 `transform`，保留多色与渐变，已转单色的字体图标在 `svg/` 中仍保留原图）并准备字体字形；收集全部失败后一次抛出 `FontCompilerError`，不产出任何残缺文件；仅 SVG 项目短路跳过字体与 CSS；成功时组装全部文件并 `fflate.zipSync` 返回 `zipFileName`（`<projectSlug>-<version>.zip`）、`zip`、`files`、`filePaths`、`manifest`、`fontFiles`、`cssPath`。
  - `src/index.ts`：导出 `compileReleaseArtifacts`、`compileFontFiles`、`prepareFontGlyph`、`buildFontCss`、`buildManifestIcons`、`buildReleaseManifest`、`buildDemoHtml`、`buildThirdPartyLicenses`、`FontCompilerError` 及全部类型。
- 单元测试（`src/font-compiler.test.ts`，仅编写未执行）：覆盖默认配置三格式编译与 ZIP/文件映射一致性、自定义目录/文件名/仅 WOFF2/TTF、空目录字体路径、仅 SVG 项目短路（空格式与已配置格式均不产字体/CSS）、多色未转换或过期报错、多图标失败汇总、重复标识/编码、非法字体配置、微调烘焙与多色 SVG 保留、单色字形取源、描边转填充、多色已转单色发布时原图与字体差异、`compileFontFiles` 元数据与失败、CSS 格式与选择器生成。

### 开发检查

- `pnpm --filter @rinova/font-compiler build`：通过（`tsc -p tsconfig.json`，生成 `dist/`）。
- `pnpm --filter @rinova/font-compiler typecheck`：通过（包含单测文件类型检查）。
- 未执行任何单元测试、E2E 或 `vitest`／`pnpm test`（由测试角色执行）；字体二进制实际生成与字形渲染由所编写单测在测试阶段验证。

### 遗留与建议

- 接口契约建议补充 `@rinova/font-compiler` 导出与 `CompileReleaseInput`／`CompileReleaseResult`／`ReleaseManifest` 字段说明：`manifest.json` 图标使用 `className`（`prefix + slug`）而非 `class` 字段；仅 SVG 项目的 `fontConfig.formats` 保留项目配置，`cssPath` 为 `null`、`fontFiles` 为空数组，是否 `hasFontIcons: false` 以区分；CSS 文件固定在包根目录 `${fileName}.css`，字体文件在 `${fontDir}${fileName}.{woff2,woff,ttf}`。
- `svg/` 目录中已转单色并用于字体的多色图标仍输出发布时调整后的原始多色 SVG（产品验收要求），字体字形使用 `monochromeSvg`。
- `THIRD_PARTY_LICENSES.txt` 目前为来源清单骨架，M4 需补充完整许可正文与在线/本地图标库的第三方合规声明。
- 版本号由调用方传入并校验不含路径分隔符与控制字符；T3-03 发布编排需继续负责版本号业务校验、临时目录编译与原子 rename。

### 改动文件

- `packages/font-compiler/package.json`
- `packages/font-compiler/tsconfig.json`
- `packages/font-compiler/tsconfig.typecheck.json`
- `packages/font-compiler/src/types.ts`
- `packages/font-compiler/src/errors.ts`
- `packages/font-compiler/src/vendor.d.ts`
- `packages/font-compiler/src/fonts.ts`
- `packages/font-compiler/src/artifacts.ts`
- `packages/font-compiler/src/release.ts`
- `packages/font-compiler/src/index.ts`
- `packages/font-compiler/src/font-compiler.test.ts`
- `pnpm-lock.yaml`（新增 `@rinova/font-compiler` 及其锁定依赖）
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t3-01-font-compiler.md`
