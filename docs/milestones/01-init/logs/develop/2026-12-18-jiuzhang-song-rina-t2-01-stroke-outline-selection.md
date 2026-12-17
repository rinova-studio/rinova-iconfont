# T2-01 纯描边转轮廓方案选型验证

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T2-01
- 跳过环节：产品、设计（前置技术选型验证，无需求与界面变化）

## 2026-12-18 00:36 完成纯描边转轮廓方案对比并锁定 stroke-outline（WASM）

- 分支：master
- 状态：已完成｜在 Node.js v22.24.0 环境对 `stroke-outline@0.1.8`、`outline-stroke@0.0.0`、Paper.js `0.17.0` 完成 200 枚 Lucide+Tabler 图标性能与 50 个用例保真度对比，并审查 `svg-outline-stroke@1.3.1` 原生依赖与抽样保真度；锁定 `stroke-outline@0.1.8`（中位 32.4ms/200 枚、0 失败、平均 IoU 0.9943、复合镂空精确）及 Node 22 兼容字体工具链；已写入 ADR-05、验证报告与核心引擎设计，并在 `packages/svg-engine` 锁定依赖；`pnpm typecheck`、`pnpm build` 通过｜待办：T2-02 按 ADR-05 实现纯描边转轮廓管线（含形状转路径与 `transform` 处理）与单元测试；T3-01 使用锁定字体工具版本｜下一负责人：开发（T2-02）

### 过程

- 验证环境：通过 nvm 安装 Node.js v22.24.0（darwin-arm64）；本机 Chrome 无头截图 + `pngjs` 计算栅格保真度；临时基准工程位于 `/tmp/rinova-stroke-bench`（未入库）。
- 样本：`lucide-static@1.94.0` 与 `@tabler/icons@3.59.0`（outline）各 100 枚（共 200 枚，无 `transform`/`<g>`）；保真度用例 40 个真实图标 + 10 个合成用例（round/butt/square 端点、miter/bevel/round 连接、复合镂空、圆角矩形/圆形镂空、椭圆弧）。
- 性能（200 枚描边转换，3 轮）：`stroke-outline` 中位 32.4ms、200/200；`outline-stroke` 中位 490.0ms、2 枚失败（`tabler:acrobatic`、`tabler:airpods-r`）且不支持 `miterlimit`；Paper.js 私有 `_getStrokeOutline` 中位 451.6ms、依赖私有 API 与 `paper.setup()`。
- 保真度（50 用例，96×96）：`stroke-outline` 平均 IoU 0.9943、最小 0.9715（圆形边缘抗锯齿阈值差异，外接框偏差 0px、面积差 ≤0.3%），复合/圆/圆角矩形镂空保持；`outline-stroke` 复合镂空 IoU 0.7228、外接框偏差 12px（轮廓错乱）；Paper.js 复合镂空 IoU 0.6615、面积损失 16.9%；`svg-outline-stroke@1.3.1` 依赖 `sharp@0.28.1` 原生 `.node` 与 libvips（约 63MB）并经 potrace 位图描摹，抽样 IoU 0.7587–0.9834；`svg-path-commander@2.4.3` 不含描边转轮廓算法。
- 字体链路：`stroke-outline` 200 枚完整编译（SVGFont→TTF→WOFF→WOFF2）中位 184.0ms（首次含 WASM 初始化 256.0ms），200 glyph，TTF 71.9KB / WOFF 23.7KB / WOFF2 19.4KB，签名有效；字形与轮廓归一化 IoU 0.90–1.00，镂空保持；发现 `svgicons2svgfont@16.0.0` 要求 Node ≥24.14.0，锁定 `15.0.1`（Node ≥20.11.1）配合 `svg2ttf@6.1.0`、`ttf2woff@3.0.0`、`wawoff2@2.0.1`。
- 文档与依赖：新增 `develop/描边转轮廓选型验证.md`；`决策记录.md` 新增 ADR-05 并移除已验证待办行；`核心引擎设计.md` 1.5 节补充实现方案；`packages/svg-engine` 添加 `stroke-outline@0.1.8` 并更新锁文件。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过。
- Node.js 22 基准脚本：转换/保真度/字体编译均执行并产出 `results.json` 数据（非单元测试）；未执行 `pnpm test`（测试角色负责）。

### 改动文件

- `packages/svg-engine/package.json`
- `pnpm-lock.yaml`
- `docs/milestones/01-init/决策记录.md`
- `docs/milestones/01-init/develop/核心引擎设计.md`
- `docs/milestones/01-init/develop/描边转轮廓选型验证.md`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t2-01-stroke-outline-selection.md`
