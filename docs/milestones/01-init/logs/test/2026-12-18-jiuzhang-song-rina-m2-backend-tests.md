# M2 后端增量测试（T2-01–T2-05）

- 角色：测试
- 人员：Rina
- 里程碑：01-init
- 关联：M2（T2-01–T2-05）

## 2026-12-18 00:57 执行 T2 相关增量单测与 M1 E2E 回归，登记 DEF-02、DEF-03

- 分支：master
- 状态：需修复｜基线 `ca8ef9a`；增量单元测试 15 个 T2 相关文件 132 用例中 129 通过、3 失败（DEF-02：`maintenance.test.ts` 版本断言未计入分组创建 +1；DEF-03：`unicode-allocator.test.ts` 未插入图标夹具触发外键约束）；M1 E2E 回归 4/4 通过；按测试细则本轮结论不通过未提交测试产物｜待办：开发修复 DEF-02、DEF-03 后交回测试回归；T2-06–T2-08 尚未开发｜下一负责人：开发（修复 DEF-02、DEF-03 后交回测试复验）

### 过程

- 范围与基线：`git rev-parse --short HEAD` 为 `ca8ef9a`；起始时已跟踪文件干净，仅存在既有未跟踪配置 `.claude/`、`AGENTS.md`、`CLAUDE.md`、`docs/agents/`。T2 已落地后端与引擎提交为 `24bedb6`（T2-02）、`9bdec0b`（T2-03）、`c159fb9`（T2-04）、`ca8ef9a`（T2-05），核对开发日志与接口契约后确定本轮增量范围为共享包、svg-engine 与服务端相关测试 15 个文件。
- 测试用例推导：按需求文档与产品细化规则补充 `docs/milestones/01-init/测试用例.md` 的 M2 部分（A–K 共 63 条，覆盖离线命名、规范化指纹与重图、批量导入/冲突/历史复用、多色与单色转换、Unicode 分配与永久性、纯描边转轮廓、单图维护/替换/删除、光学微调与下载、字体配置、Unicode 搜索、契约与安全）。
- 单元测试（增量）：
  - 命令：`pnpm exec vitest run` 指定 `packages/shared/src/{icons,projects,transform}.test.ts`、`packages/svg-engine/src/{color,fingerprint,sanitize,stroke-outline,transform-svg}.test.ts`、`apps/server/src/modules/icons/{icons,imports-batch,maintenance,unicode-allocator,unicodes}.test.ts`、`apps/server/src/modules/projects/{font-config,projects}.test.ts`。
  - 结果：`Test Files 13 passed | 2 failed (15)`、`Tests 129 passed | 3 failed (132)`，耗时约 1.03s。
  - 通过文件：T2-01/T2-02 引擎与共享包全部通过；T2-03 批量导入与历史标识、T2-04 单色/用途切换与 Unicode 集成、T2-05 字体配置、删除/替换/微调/单图下载/Unicode 搜索等用例通过；既有 `icons.test.ts` 与 `projects.test.ts` 回归通过。
  - 失败 1（DEF-02）：`apps/server/src/modules/icons/maintenance.test.ts` 第 251 行 `AssertionError: expected 3 to be 2`。测试内先创建分组（契约规定分组创建递增项目 `draftRevision`），随后导入与 PATCH 编辑后修订号为 3，断言仍按未创建分组计算；后续第 266/290/354 行预期 3/4/6 也需相应为 4/5/7。用例在首处中止，后续改名历史记录与历史复用确认分支未得到运行验证；同文件其余 5 个用例（删除、替换、微调、下载、Unicode 搜索）通过。
  - 失败 2（DEF-03）：`apps/server/src/modules/icons/unicode-allocator.test.ts` 第 52、72 行调用分配器时使用未写入 `project_icons` 的图标 ID，触发 `SqliteError: FOREIGN KEY constraint failed`（`project_unicodes.icon_id` 外键）。同文件 1 个范围定义用例通过；`unicodes.test.ts` 全部通过，确认通过真实接口先创建图标再分配编码的产品路径无异常，属单测夹具缺失。
- E2E 回归：执行 `pnpm test:e2e`（Playwright + 本机 Chrome，生产构建静态托管 + 同源 API + 干净 `/tmp/rinova-e2e-data`），4 个 M1 场景全部通过（12.3s），确认 T2 后端改动未破坏既有前端导入、项目、分组、搜索与共享浏览路径。
- 未覆盖项与原因：T2-06 批量操作与草稿批量下载、T2-07 前端抽屉/字体配置弹窗、T2-08 前端批量操作与 M2 E2E 尚未开发；其余 14 个无直接改动的既有单测文件按增量原则未重跑；`AGENTS.md` 中测试命令仍为空，沿用 `package.json` 脚本。
- 结论：**不通过**（M2 后端增量）——需开发修复 DEF-02、DEF-03 后交回测试回归；按「不通过不提交」规则，本轮测试产物保留在工作区未提交，未修改任何开发代码。

### 改动文件

- `docs/milestones/01-init/测试用例.md`
- `docs/milestones/01-init/测试报告.md`
- `docs/milestones/01-init/logs/test/2026-12-18-jiuzhang-song-rina-m2-backend-tests.md`

## 2026-12-18 00:59 回归 DEF-02、DEF-03：T2 相关单测全部通过

- 分支：master
- 状态：已完成（DEF-02、DEF-03 回归通过，T2-01–T2-05 后端与引擎增量测试通过）｜基线 `8679624`；重跑 15 个 T2 相关测试文件：15/15 文件、132/132 用例通过（952ms）；`maintenance.test.ts` 6/6、`unicode-allocator.test.ts` 3/3 全部通过，连续复验失败计数清零并关闭两项缺陷；E2E 本轮无运行时变化未重跑，沿用第 4 轮 4/4 通过｜待办：T2-06–T2-08 尚未开发；`AGENTS.md` 测试命令配置同步；M2 后续验收｜下一负责人：开发/用户（继续 T2-06 或后续任务）

### 过程

- 核对开发修复提交 `8679624`：仅修改 `apps/server/src/modules/icons/maintenance.test.ts`（补分组创建后修订号断言并修正 4 处预期）、`apps/server/src/modules/icons/unicode-allocator.test.ts`（新增 `insertIcons` 夹具并插入用例所需图标行）及新增开发日志，无运行时代码变更。
- 执行 15 个 T2 相关测试文件的增量回归（`pnpm exec vitest run …`）：`Test Files 15 passed (15)`、`Tests 132 passed (132)`，耗时 952ms；确认 DEF-02 原失败用例完整链路通过（含改名历史记录与历史复用确认）、DEF-03 两个分配器用例通过。
- E2E 未重跑：本轮仅单测文件变化，无运行时行为变化，第 4 轮 M1 E2E 4/4 通过仍有效。
- 判定 DEF-02、DEF-03 关闭（复验通过，复验失败计数清零），在 `docs/milestones/01-init/测试报告.md` 追加第 5 轮与截至第 5 轮结论（通过），本轮必要回归检查通过，提交第 4–5 轮测试产物。

### 改动文件

- `docs/milestones/01-init/测试报告.md`
- `docs/milestones/01-init/logs/test/2026-12-18-jiuzhang-song-rina-m2-backend-tests.md`
- 同批提交第 4 轮产物：`docs/milestones/01-init/测试用例.md`

## 2026-12-18 01:09 执行 T2-06 批量操作与草稿 SVG 导出增量测试：全部通过

- 分支：master
- 状态：已完成（T2-06 后端增量测试通过）｜基线 `e4529f2`；执行 16 个 T2 相关单测文件：16/16 文件、141/141 用例通过（1.24s）；`pnpm test:e2e` M1 关键路径 4/4 通过（12.5s）；无新增缺陷；本轮必要测试通过，提交测试产物｜待办：T2-07 前端抽屉/导入/字体配置弹窗与 T2-08 前端批量操作条/M2 新增 E2E；`AGENTS.md` 测试命令配置同步｜下一负责人：开发/用户（继续 T2-07 或后续任务）

### 过程

- 范围与基线：`git rev-parse --short HEAD` 为 `e4529f2`；起始时已跟踪文件干净，仅存在既有未跟踪配置；核对开发日志 T2-06 与接口契约，确认本轮测试范围为 T2-06 新增的共享批量 Schema、服务端批量操作与 SVG 导出，并回归 T2-01–T2-05 既有测试文件及 M1 E2E 关键路径。
- 用例补充：按产品「图标批量操作」、编码分配规则与接口契约独立推导，在 `docs/milestones/01-init/测试用例.md` 追加 T2-06 用例 L–S 共 34 条。
- 单元测试（增量）：执行 `pnpm exec vitest run` 指定 16 个测试文件（shared `icons/projects/transform`；svg-engine `color/fingerprint/sanitize/stroke-outline/transform-svg`；server `icons/icons/imports-batch/maintenance/unicode-allocator/unicodes/batches` 与 `projects/font-config/projects`）：`Test Files 16 passed (16)`、`Tests 141 passed (141)`，耗时 1.24s；T2-06 新增 `batches.test.ts` 全部通过，既有 T2-01–T2-05 与项目/Font 配置用例无回归。
- E2E 回归：执行 `pnpm test:e2e`（Playwright + 本机 Chrome，生产构建静态托管 + 同源 API + 干净 `/tmp/rinova-e2e-data`），M1 4 个关键场景全部通过（12.5s），确认新增批量路由与列表搜索重构未影响既有前端路径。
- 未覆盖项与原因：T2-07/T2-08 前端能力与 M2 新增 E2E 尚未开发；其余 14 个无直接改动的既有测试文件按增量规则未重跑；`AGENTS.md` 测试命令仍为空，沿用 `package.json` 脚本；批量写操作无逐项 `expectedVersion` 为契约约定，本轮未做并发压测。
- 结论：本轮 T2-06 增量测试通过，无新增缺陷；在 `docs/milestones/01-init/测试报告.md` 追加第 6 轮与截至第 6 轮结论（通过），提交本轮及新增用例测试产物。

### 改动文件

- `docs/milestones/01-init/测试用例.md`
- `docs/milestones/01-init/测试报告.md`
- `docs/milestones/01-init/logs/test/2026-12-18-jiuzhang-song-rina-m2-backend-tests.md`
