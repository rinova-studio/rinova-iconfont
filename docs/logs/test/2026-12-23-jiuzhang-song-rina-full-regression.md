# 全量回归测试

- 角色：测试
- 人员：Rina
- 里程碑：无
- 跳过环节：产品、设计、开发（用户直接授权以测试角色对现行基线执行全量回归）

## 2026-12-23 19:24 执行全量单元测试与全量 Playwright E2E 回归

- 分支：master
- 状态：已完成｜构建、类型检查、原生控件静态扫描、全量单测（93/93 文件、767/767 用例）与全量本地 E2E（49 通过、1 跳过、0 失败）均完成，测试报告已落盘｜公网 Iconify 上游 HTTP 429 限流导致 `M3-R7-03-live` 跳过未验，Docker 实机清单及非自动化项待专项覆盖｜交用户审阅测试报告；建议项 QA-FULL-01 与既留项 QA04-01/03/04 交开发评估

### 过程

1. 核对现行 [需求文档.md](../../需求文档.md)、`docs/product/` 四份产品细则、[测试用例.md](../../测试用例.md) 及近期开发交付日志，确认工作区干净且无进行中里程碑；经用户明确授权直接以测试角色执行全量单元测试与全量 Playwright E2E 回归。
2. 执行生产构建、全仓及 E2E 类型检查、原生表单控件静态扫描和全量单元测试（`pnpm test`），均一次通过（93 文件 767 用例，0 失败）。
3. 沙盒内首次尝试运行 `pnpm test:e2e` 因本地端口监听与健康检查受限超时，改在允许本机端口绑定环境中以独立临时数据目录和独立端口执行全量 Playwright E2E：
   - 初跑（端口 `39610`）：49 项中 35 通过、7 失败、7 因串行依赖未运行。逐项对照现行源码与需求文档核实，全部 7 处失败均属历史 E2E 脚本未跟进界面改版（`m2-m5-acceptance`、`m5-offline`、`m3-acceptance`、`m3-r7-ai-workspace`、`m3-r8-adjust`）、硬编码 `127.0.0.1:3100`（`m3-r6`、`m3-r7`、`m3-r8`）或共享数据库启用库污染（`m4-opt` `R2-08` / `R5-工具栏`），未发现生产功能缺陷。
   - 适配上述 7 份 E2E 脚本并复跑（端口 `39611`）：48/49 通过，唯一失败项为 `M3-R7-03` 直连公网 `https://api.iconify.design/collection?prefix=lucide` 遭遇上游 HTTP 429（平台返回 `502 SOURCE_UNAVAILABLE`）。按既定限流边界立即停止公网请求，将 `M3-R7-03` 拆分为本地鉴权/参数校验项与需显式开启 `RINOVA_LIVE_ICONIFY=1` 的公网只读项 `M3-R7-03-live`，并同步修正 [测试用例.md](../../测试用例.md) 中 `M3-02` 与 `OPT-01` 的口径冲突。
   - 最终复跑构建、类型、全量单测与全量 E2E（端口 `39612`）：全量单测 93/93 文件 767/767 用例通过；全量 E2E 49 通过、1 跳过（`M3-R7-03-live`）、0 失败。
4. 编写正式测试报告 [2026-12-23-全量回归测试.md](../../test/reports/2026-12-23-全量回归测试.md)，记录测试范围、未覆盖项、新增建议项 `QA-FULL-01` 及既留项复核现象，结论为**有条件通过**。

### 改动文件

- `tests/e2e/m2-m5-acceptance.spec.ts`
- `tests/e2e/m3-acceptance.spec.ts`
- `tests/e2e/m3-r6-ai-presets.spec.ts`
- `tests/e2e/m3-r7-ai-workspace.spec.ts`
- `tests/e2e/m3-r8-adjust.spec.ts`
- `tests/e2e/m4-opt.spec.ts`
- `tests/e2e/m5-offline.spec.ts`
- `docs/测试用例.md`
- `docs/test/reports/2026-12-23-全量回归测试.md`
- `docs/logs/test/2026-12-23-jiuzhang-song-rina-full-regression.md`

### 检查结果

- `pnpm build`：通过（exit 0）
- `pnpm typecheck`：通过（exit 0）
- `pnpm --filter @rinova/e2e typecheck`：通过（exit 0）
- 原生表单控件静态扫描（`apps/web/src/`、`packages/`）：0 命中
- `pnpm test`（全量 `vitest run`）：通过 93/93 文件、767/767 用例，耗时 3.29s
- `pnpm test:e2e`（独立端口 `39612`、临时目录 `/tmp/rinova-e2e-full-reg-3`）：通过 49、跳过 1（`M3-R7-03-live`，公网 Iconify 限流门控）、失败 0，耗时 1.3m

### 自检结果

- 核对角色写入范围：仅修改 E2E 测试脚本、根层测试用例、新建测试报告与测试日志，零改动生产代码与协议文档，未回改任何已归档里程碑。
- 核对链接与格式：报告与日志相对路径有效，根层 `docs/测试用例.md` 无里程碑链接，时间取自上海时区 `date` 命令，日志未记录 commit 哈希。
- 核对提交范围：已清理 `/tmp/rinova-e2e-full-reg*` 临时数据目录，无无关暂存或未跟踪产物，仅提交本步测试脚本、用例、报告与日志，未执行 `git push`。
