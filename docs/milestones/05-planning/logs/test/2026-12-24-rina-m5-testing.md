# 第五期独立测试与回归

- 角色：测试
- 人员：Rina
- 里程碑：05-planning

## 2026-12-24 18:55 完成第五期第 1 轮独立测试与验收报告

- 分支：master
- 状态：需修复｜已完成第五期测试用例编写、开发改动与契约核对、类型检查与构建校验、42 文件增量单测（299/299 通过）以及新增 `m5-planning.spec.ts` 端到端与视觉回归（9/9 脚本跑通，登记缺陷 D-M5-01 至 D-M5-10，结论不通过）｜工作区含产品/设计未提交文件，且本轮验收结论为「不通过」，按协作规则不提交、不 push｜开发角色修复 D-M5-01 至 D-M5-10（并确认 D-M5-05 存量 E2E 显隐按钮选择器适配方案）后交回测试执行第 2 轮回归

### 过程

1. 按协作协议读取角色分工、工作流程、测试、日志与提交规范及模板；核对第五期需求文档、新版功能与验收条件、设计规范、开发任务、开发日志、最终原型核对清单与设计规格表。
2. 明确范围口径：交接原文中的「AI 抠图创作、添加图表」经检索仓库无对应功能（仅词典含 `"图表": "chart"`），按第五期 **AI 多轮创作（整页工作区）** 与 **添加图标（四项非模态菜单与单层弹窗）** 推导测试用例，覆盖 M5-A01..M5-H05。
3. 核对第五期开发改动涉及的 `packages/shared`、`apps/server`、`docs/接口契约.md` 与 `apps/web` 关键组件，并静态检查存量 E2E 影响面（确认 11 个脚本使用 `getByLabel('密码')`）。
4. 直接调用本地工作区二进制完成 `shared`、`svg-engine`、`font-compiler`、`server`、`web`（`vue-tsc` + `vite build`）与 `tests/e2e` 类型检查和构建；按影响范围执行 42 个增量单元测试文件。
5. 编写 `tests/e2e/m5-planning.spec.ts`（9 条串行用例），针对 `apps/server/dist/index.js` + 临时数据目录 `/tmp/rinova-e2e-m5` 与本地 mock Ollama 实跑，采集诊断日志与 35 张桌面（1440×900）、手机（390×844 / 320×568）与细节诊断截图；排除 3 处 CSS 过渡动画瞬拍假阳性后，复核实测截图并确认 D-M5-01 至 D-M5-10（7 项重要、3 组建议）。
6. 已清理全部临时服务后台进程；出具第 1 轮测试报告，明确通过项、未通过项、未验证范围与「不通过」验收建议。
7. 注意到报告定稿前产品侧并发提交更新了当前分支最新节点（新增第六期建档索引，未涉及 `apps/`、`packages/` 与 `tests/`），报告中已按实际基线与被测开发范围如实区分；未触碰产品/设计未提交文件。

### 改动文件

- `docs/milestones/05-planning/测试用例.md`（新建）
- `tests/e2e/m5-planning.spec.ts`（新建）
- `docs/milestones/05-planning/测试报告.md`（新建）
- `docs/milestones/05-planning/logs/test/2026-12-24-rina-m5-testing.md`（新建，本日志）

### 检查结果

- 类型检查与构建：全部通过（exit 0；`apps/web/dist/assets/index-PI9qdxEo.js` 为 `1,151.52 kB`，gzip `408.08 kB`，存在 > 500 kB 体积警告）。注：`pnpm typecheck && pnpm build` 在沙箱内因包管理器联网行为卡住，已改用本地工作区二进制直接完成等效校验。
- 单元测试（增量）：`42 passed (42)`、`299 passed (299)`、耗时 `2.10s`。
- 新增 E2E（`tests/e2e/m5-planning.spec.ts`）：`9 passed (27.0s)`（脚本主流程完整执行并输出诊断与截图；实测检出 7 项重要缺陷与 3 组建议缺陷，验收结论为「不通过」）。注：服务进程与 Playwright 因连接本地监听端口与 mock Ollama 在非沙箱模式执行。
- 存量 E2E：未执行；静态检索确认 11 份脚本包含 `getByLabel('密码')`，与新密码显隐按钮 `aria-label="显示密码"` 存在严格模式冲突（D-M5-05）。
- 未验证范围：未纳入 42 文件的其余单元测试、11 份存量 E2E、真机 iOS/Android 软键盘、系统标签栏 favicon 实显、真实公网云端 AI 与上游 Iconify 同步、429 限流、离线出网阻断、整站备份包上传还原闭环、Docker 部署与离线 `.run` 包，以及单测已覆盖但未端到端复现的部分子分支（见测试报告）。

### 自检结果

- 角色边界：仅写入测试范围文档与 E2E 脚本，未修改应用源码、单元测试、`接口契约.md`、产品/设计文档或既有未提交文件。
- 未提交说明：第 1 轮验收结论为「不通过」，且工作区存在产品/设计未提交文件，按协作规则保留现场不提交、不 push。
- 交接说明：交回 **开发** 角色处理 D-M5-01 至 D-M5-10（优先修复 D-M5-01 至 D-M5-07，并协调 D-M5-05 存量 E2E 选择器适配）；另提示产品/设计同步 `需求文档.md` 与 `设计规范.md` 中阶段状态表述。开发修复后交回测试执行第 2 轮增量回归。

## 2026-12-24 19:49 完成第五期第 2 轮缺陷复验与有条件通过报告

- 分支：master
- 状态：有条件通过｜已复验开发修复的 D-M5-01 至 D-M5-10（全部关闭），类型检查/构建、35 文件 222 项增量单测、`m5-planning.spec.ts`（9/9 含严格断言）及核心截图复核全部通过；抽检存量 `u08-primitives.spec.ts` 确认密码选择器冲突解除，但记录 1 项旧脚本选择器漂移（D-M5-11）及外部环境未覆盖范围｜待产品/用户确认第五期有条件签收，并另排存量 E2E 适配与环境依赖项补测｜交回产品/用户决定签收与收尾

### 过程

1. 按协作规范重新读取分支、时间、最新提交历史与开发第 2 轮修复日志，确认本轮被测为第五期第 1 轮全部缺陷（D-M5-01 至 D-M5-10）的修复改动；并发提交仅涉及第六期建档与设计稿，未改动应用代码与测试。
2. 逐项审阅关键修复 diff（`BrandLogo.vue`、`RInput.vue`、`RSelect.vue`、`IconInspectorPanel.vue`、`inspector-optical.ts`、`IconSpecimenGrid.vue`、`AdminAiConfigPanel.vue`、`AdminSiteBackupPanel.vue`、`ImportSvgModal.vue`、`AvatarCropModal.vue`、`avatar-crop.ts`、`HomeGalleryView.vue`、`ProfileView.vue`、`Masthead.vue`、`App.vue`、`base.css`、`ai-workspace.css`）。
3. 将 `tests/e2e/m5-planning.spec.ts` 中的第 1 轮诊断项升级为严格断言，同步显隐按钮文案为 `显示明文 / 隐藏明文`，修正 `/login` 夜间模式类名断言为 `invert`，支持 `M5_SHOTS_DIR` 保留第 1 轮历史截图。
4. 直接调用本地工作区二进制执行类型检查与生产构建，运行 35 个受影响单元测试文件（全部通过）。
5. 启动独立服务进程与 `/tmp/rinova-e2e-m5` 数据目录，执行 `m5-planning.spec.ts` 全套 9 条严格用例并采集 34 张第 2 轮截图；抽检存量 `u08-primitives.spec.ts`，验证 `getByLabel('密码')` 严格模式冲突已解除，同时发现第 121 行 `getByRole('tab', { name: '备份与恢复' })` 因第五期平台管理左侧栏改版而超时（登记为 D-M5-11 存量脚本待适配项）。
6. 人工逐张核对 12 张修复与稳态核心截图（包含 `03c-dot-r-only.png` 点阵 `R` 像素、`06/07` 手机单列、`08/09` Subgrid 与悬停防压字、`13/14/15` 弹窗底栏与顶部 Toast、`17/28` 显隐与 6 位强度、`21` 移动端单一「新创作」、`23` 角色标签紧凑、`25` 定制备份选择区、`27` 裁剪虚线圆 `inset: 0`、`32` 稳态深色设备页），确认全部 10 项修复落地且排除第 1 轮暗色瞬拍假阳性；已清理临时服务后台进程。
7. 追加第 2 轮测试报告，明确结论为「有条件通过」，不回改第 1 轮记录。

### 改动文件

- `tests/e2e/m5-planning.spec.ts`（更新第 2 轮严格断言与 `M5_SHOTS_DIR` 支持）
- `docs/milestones/05-planning/测试报告.md`（追加第 2 轮复验结果与结论）
- `docs/milestones/05-planning/logs/test/2026-12-24-rina-m5-testing.md`（追加本节）

### 检查结果

- 类型检查与构建：全部通过（exit 0；`apps/web/dist/assets/index-BQ5nhkdo.js` 为 `1,137.82 kB`，gzip `407.29 kB`，仍存在 `> 500 kB` 体积警告）。
- 单元测试（增量）：`35 passed (35)`、`222 passed (222)`、耗时 `2.32s`。
- 新增 E2E（`tests/e2e/m5-planning.spec.ts`）：`9 passed (32.9s)`（全部严格断言通过，无未修复缺陷）。
- 存量 E2E 抽检（`u08-primitives.spec.ts`）：`getByLabel('密码')` 登录及 `/home`、`/projects`、`/admin` 成员页通过；第 121 行因旧 `role="tab"` 选择器漂移超时（登记 D-M5-11）。
- 未验证范围：其余 10 份存量 E2E 脚本、未纳入 35 文件的单元测试、真机 iOS/Android 软键盘、系统标签栏 favicon 实显、真实公网 AI 与上游 Iconify 同步、429 限流、离线出网阻断、整站备份上传还原闭环、Docker 部署与离线 `.run` 包，以及报告中列明仅单测覆盖的子分支。

### 自检结果

- 角色边界：仅改动测试角色负责的 E2E 脚本、测试报告与测试日志，未触碰源码、单测、`接口契约.md` 或工作区既有产品/设计未提交文件。
- 历史记录：第 1 轮报告与日志内容保持原样未回改，第 2 轮结论与证据采用追加方式记录。
- 提交说明：仅精确暂存并提交本角色 4 份新建/更新文件（`测试用例.md`、`测试报告.md`、`logs/test/2026-12-24-rina-m5-testing.md`、`tests/e2e/m5-planning.spec.ts`），绝不触碰其他未提交文件，不执行 `git push`。

## 2026-12-24 20:17 完成第五期第 3 轮复验与 M05-UI-01 全站 36px 实测

- 分支：master
- 状态：需修复｜已完成第五期本批 8 项交付与 `M05-UI-01` 全站 `36px` 控件实测、41 文件 300 项增量单测、类型检查/构建及核心截图核查，检出 1 项重要缺陷（D-M5-12：`ManualCopyModal` 叠放于 `closable: false` 的 `RModal` 上无法按 `Escape` 关闭）与 1 项待产品/设计确认的口径项（D-M5-13），结论不通过｜本轮不通过，按协作规则保留现场不提交、不 push｜开发角色修复 D-M5-12，产品/设计确认 D-M5-13 后交回测试执行第 4 轮快速复验

### 过程

1. 读取最新分支状态、产品人工验收缺陷 `M05-UI-01` 及开发本轮交付日志，确认本轮范围涵盖全站 `36px` 统一、平台管理去重标题、成员真实头像、头像精简提示、访问令牌「名称」更名与安全复制、版本管理结构化数量、Google SVG 滤镜兼容及四项导入弹窗收口。并发提交仅涉及第六期设计稿，未改动应用代码与测试。
2. 同步 `tests/e2e/m5-planning.spec.ts` 中检视器操作按钮高度断言（`44px → 36px`），新建 `tests/e2e/m5-round3-audit.spec.ts`（`R3-01`–`R3-04`）专门执行 `M05-UI-01` 全站 `36px` 实测、同排对齐与交互态校验以及本批全部 8 项功能核查。
3. 直接调用本地工作区二进制执行类型检查与生产构建，运行 41 个增量单元测试文件（含 `svg-engine` 滤镜与单色、`sync-service`、`clipboard`、`avatar-crop` 等）。
4. 启动独立服务进程与 `/tmp/rinova-e2e-m5` 数据目录，先后执行 `m5-planning.spec.ts`（9/9 通过）与 `m5-round3-audit.spec.ts`（`R3-01`/`R3-02`/`R3-04` 通过；`R3-03` 在 `ManualCopyModal` 按 `Escape` 关闭断言处失败）。定位 `RModal.vue` L25–L29 在捕获阶段无条件吞掉 `Escape`，登记为 **D-M5-12**。
5. 人工审查本轮核心截图（含 `r3-home-1440`、`r3-usage-390`、`r3-ai-studio-1440/390`、`r3-admin-members-avatar-1440/390`、`r3-admin-backup-1440`、`r3-admin-ai-1440`、`r3-versions-1440/390`、`r3-profile-tokens-1440`、`r3-manual-copy-1440`、`r3-import-svg-filter-1440`、`r3-custom-lib-zip-1440`、`r3-external-lib-390`），并整理记录 Hero 搜索框（`54px/50px`）与 `AiStudio` 紧凑微按钮（`26.6–34.0px`）供产品/设计确认（**D-M5-13**）；已清理临时服务后台进程。
6. 追加第 3 轮测试报告，不回改第 1、2 轮历史记录。

### 改动文件

- `tests/e2e/m5-planning.spec.ts`（检视器按钮高度断言由 `44` 同步为 `36`）
- `tests/e2e/m5-round3-audit.spec.ts`（新建）
- `docs/milestones/05-planning/测试报告.md`（追加第 3 轮复验结果与结论）
- `docs/milestones/05-planning/logs/test/2026-12-24-rina-m5-testing.md`（追加本节）

### 检查结果

- 类型检查与构建：全部通过（exit 0；`apps/web/dist/assets/index-BtcxrWz_.js` 为 `1,140.91 kB`，gzip `407.78 kB`）。
- 单元测试（增量）：`41 passed (41)`、`300 passed (300)`、耗时 `2.53s`。
- `m5-planning.spec.ts`：`9 passed`（检视器按钮 `36px`，第 1/2 轮缺陷无复发）。
- `m5-round3-audit.spec.ts`：`R3-01`、`R3-02`、`R3-04` 通过；`R3-03` 失败（**D-M5-12**：`ManualCopyModal` 在 `:closable="false"` `RModal` 上无法按 `Escape` 关闭）。
- 未验证范围：`R3-03` 末段点击「我已保存」清空明文断言（被 D-M5-12 中断）、真实公网 Google/Iconify 在线同步、存量 11 份旧 E2E 适配（D-M5-11）、真实公网 AI、整站备份上传还原闭环、Docker 部署与 `.run` 包、真机软键盘。

### 自检结果

- 角色边界：仅修改/新增测试脚本、测试报告与测试日志，未改动应用源码、单元测试、`接口契约.md` 或产品/设计文档。
- 历史记录：第 1、2 轮报告与日志原样保留，第 3 轮采用追加方式记录。
- 未提交说明：第 3 轮结论为「不通过」，按协作规则保留现场不执行 `git commit` 和 `git push`，交回开发修复 **D-M5-12** 并请产品/设计确认 **D-M5-13**。

## 2026-12-24 20:25 完成第五期第 4 轮快速复验（D-M5-12 闭环）

- 分支：master
- 状态：有条件通过｜已复验开发修复的 D-M5-12（LIFO 弹窗层级栈），5 文件 21 项增量单测、前端类型检查/构建及 `m5-planning.spec.ts` + `m5-round3-audit.spec.ts` 全套 13 条 E2E 全部通过（含 `R3-03` 双次 `Escape`、`body.no-scroll` 生命周期与精确明文清除）｜剩 D-M5-13 待产品/设计确认、D-M5-11 存量旧 E2E 待适配及外部环境依赖项待补测｜交回产品/用户决定第五期签收与收尾

### 过程

1. 核对分支、时间与最新修复改动，审阅 `escape-guard.ts`、`escape-guard.test.ts`、`RModal.vue`、`ManualCopyModal.vue` 差异，确认 LIFO 弹窗层级栈与 `body.no-scroll` 联动方案清晰。并发设计提交仅涉及第六期登录页设计稿，未影响代码与测试。
2. 执行前端 `vue-tsc`、生产构建、E2E `tsc` 及 5 个受影响单元测试文件（全部通过）。
3. 补强 `tests/e2e/m5-round3-audit.spec.ts` 中 `R3-03` 断言（首按 `Escape` 仅关 `ManualCopyModal` 并保持 `body.no-scroll`、次按 `Escape` 被 `:closable="false"` 底层弹窗阻断、点「我已保存」清除本次创建的精确明文令牌并释放 `body.no-scroll`）。
4. 重置 `/tmp/rinova-e2e-m5` 数据目录并启动独立服务进程，依次实跑 `m5-planning.spec.ts` 与 `m5-round3-audit.spec.ts`（13/13 全绿）；人工核对稳态 `r3-token-created-1440.png` 截图；清理临时服务后台进程。
5. 追加第 4 轮测试报告与本日志，不回改第 1–3 轮历史记录；仅精确暂存并提交本角色 4 份测试文件，不触碰产品/设计未提交文件，不执行 `git push`。

### 改动文件

- `tests/e2e/m5-planning.spec.ts`（第 3 轮同步检视器按钮高度 `36px`，随本轮提交）
- `tests/e2e/m5-round3-audit.spec.ts`（新建并补强 `R3-03` 叠层 `Escape` 与明文清除断言，随本轮提交）
- `docs/milestones/05-planning/测试报告.md`（追加第 4 轮复验结果与有条件通过结论）
- `docs/milestones/05-planning/logs/test/2026-12-24-rina-m5-testing.md`（追加本节）

### 检查结果

- 类型检查与构建：通过（exit 0；`apps/web/dist/assets/index-DigU4yy0.js` 为 `1,141.11 kB`，gzip `407.96 kB`）。
- 单元测试（增量）：`5 passed (5)`、`21 passed (21)`、耗时 `105ms`（其中 `escape-guard.test.ts` `10/10` 通过）。
- E2E 全套：`m5-planning.spec.ts`（9/9）+ `m5-round3-audit.spec.ts`（4/4）= `13 passed (42.4s)`。
- 未验证范围：存量 11 份旧 E2E 适配（D-M5-11）、真实公网 Google/Iconify 同步与公网 AI、整站备份上传还原闭环、Docker 部署与 `.run` 包、真机软键盘。

### 自检结果

- 角色边界：仅改动测试脚本、测试报告与测试日志，未触碰应用源码、单测、`接口契约.md` 或工作区既有产品/设计未提交文件。
- 历史记录：第 1–3 轮报告与日志保持原样未回改，第 4 轮以追加方式记录，日志不含 commit 哈希。
- 提交说明：仅精确提交以上 4 份测试文件，不执行 `git push`。

## 2026-12-24 20:57 完成第五期第 5 轮复验（Toast 右下角统一与动态避让）

- 分支：master
- 状态：有条件通过｜已复验 Toast 右下角统一与底部工具栏动态避让改动，类型检查/构建、5 文件 24 项增量单测、`m5-planning.spec.ts`（9/9）及 `m5-round5-toast.spec.ts`（1/1，7 组实测场景 `overlaps: []`）均通过，无新增缺陷｜仍剩 D-M5-13 待产品/设计确认、D-M5-11 存量旧 E2E 待适配及外部环境依赖项待补测｜交回产品/用户决定第五期签收与收尾

### 过程

1. 核对分支、时间与最新提交，审阅 `base.css`、`RToast.vue`、`toast-position.ts` 与 `toast-position.test.ts` 改动差异；并发设计提交仅涉及第六期登录页设计稿，未影响代码与测试。
2. 执行前端 `vue-tsc`、生产构建、E2E `tsc` 及 5 个受影响单元测试文件（全部通过）。
3. 编写 `tests/e2e/m5-round5-toast.spec.ts`（`R5-01`），启动独立服务进程与 `/tmp/rinova-e2e-m5` 数据目录，先跑 `m5-planning.spec.ts`（9/9 无回归），再跑 `m5-round5-toast.spec.ts` 实测普通页、桌面/手机多选底栏、图标篮抽屉、桌面/手机外部图库弹窗、头像裁剪弹窗与 AI 工作区 CSS 基线。
4. 逐张核查 7 张实测截图（`r5-toast-home-1440`、`r5-toast-dock-1440/390`、`r5-toast-basket-1440`、`r5-toast-ext-modal-1440/390`、`r5-toast-crop-modal-1440`），确认所有场景 Toast 均稳居右下角且与底部工具栏零重叠；清理临时服务后台进程。
5. 追加第 5 轮测试报告与本日志，不回改第 1–4 轮历史记录；仅精确提交本轮 3 份测试文件，不触碰产品/设计未提交文件，不执行 `git push`。

### 改动文件

- `tests/e2e/m5-round5-toast.spec.ts`（新建）
- `docs/milestones/05-planning/测试报告.md`（追加第 5 轮复验结果与结论）
- `docs/milestones/05-planning/logs/test/2026-12-24-rina-m5-testing.md`（追加本节）

### 检查结果

- 类型检查与构建：通过（exit 0；`apps/web/dist/assets/index-C5wtiepB.js` 为 `1,143.84 kB`，gzip `409.49 kB`）。
- 单元测试（增量）：`5 passed (5)`、`24 passed (24)`、耗时 `151ms`（其中新增 `toast-position.test.ts` `8/8` 通过）。
- `m5-planning.spec.ts`：`9/9` 通过（无回归）。
- `m5-round5-toast.spec.ts`：`1 passed (8.0s)`（7 组实测场景 `overlaps: []`，均位于右下角）。
- 未验证范围：AI 工作区高 `.composer` 下实时触发 Toast 截图（仅验证单测与 CSS 基线 `bottom: 84px / 128px`）、存量 11 份旧 E2E 适配（D-M5-11）、真实公网 Google/Iconify 与公网 AI、整站备份上传还原闭环、Docker 部署与 `.run` 包、真机软键盘。

### 自检结果

- 角色边界：仅新增/修改测试脚本、测试报告与测试日志，未触碰应用源码、单测、`接口契约.md` 或产品/设计未提交文件。
- 历史记录：第 1–4 轮报告与日志原样保留，第 5 轮采用追加方式记录，日志不含 commit 哈希。
- 提交说明：仅精确提交以上 3 份测试文件，不执行 `git push`。

## 2026-12-24 22:03 归档同步长期回归基线

- 角色：测试，人员：Rina，分支：master，里程碑：05-planning。
- 过程：核对验收条件与第五轮报告，提取正常、边界、异常及权限用例，补充默认控件实测和通知避让场景。
- 改动文件：docs/测试用例.md、docs/test/交互与登录设备.md、本日志。
- 检查结果：第五轮有条件通过。保留 D-M5-11 的 11 份旧 E2E 维护、D-M5-13 特殊尺寸口径、真实外部依赖、整站备份上传恢复、部署、真机软键盘与 AI 实时通知截图跟踪。
- 自检结果：核对索引、45 个用例编号和文档差异。仅同步回归预期，未运行测试、未修改本期用例及报告或变更结论。
