# DEF-01 sanitize 单元测试用例输入修复

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：DEF-01
- 跳过环节：产品、设计（仅修正单元测试输入并补充回归向量，无需求与界面变化）

## 2026-12-18 00:01 修正 DEF-01 危险协议用例转义并补充回归向量

- 分支：master
- 状态：已完成｜已将 `packages/svg-engine/src/sanitize.test.ts` 第 83 行输入由字面 `\\n` 修正为真实换行 `\n`，并补充制表符、XML 实体换行（`&#10;`）与 `vbscript:` 三个危险协议回归向量；使用构建产物冒烟确认 4 类变体均返回 `UNSAFE_SVG_CONTENT`；`pnpm typecheck`、`pnpm build` 通过；按约定开发未执行 `pnpm test`｜待办：测试角色执行 `pnpm test` 回归 DEF-01；Docker 镜像 H09 仍待可用 Docker 环境补验｜下一负责人：测试（回归 DEF-01 并更新测试报告）

### 过程

- 根因确认：`sanitize.test.ts` 第 83 行源码为 `java\\nscript`，TS 字符串求值为字面反斜杠 + `n`，归一化为 `javanscript:`，并非 `javascript:`/`vbscript:` 协议，导致断言「Expected UNSAFE_SVG_CONTENT」失败；`sanitizeSvg` 的协议拦截实现符合规范，未改动实现。
- 修复：将该用例改为单反斜杠 `\n`（运行时为真实换行），同时补充：
  - `style="fill:url(java\tscript:alert(1))"`（制表符）；
  - `fill="java&#10;script:alert(1)"`（XML 实体换行）；
  - `fill="vbscript:msgbox(1)"`（`vbscript:` 协议）。
- 说明：测试角色本轮产物（测试用例、测试报告、测试日志、E2E 脚本与配置）保留在工作区未暂存，未纳入本步提交。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过。
- 冒烟脚本（`packages/svg-engine/dist/index.js`）：上述 4 类输入均抛出 `SvgEngineError`，`code = UNSAFE_SVG_CONTENT`。
- 未执行任何测试（`pnpm test` 交由测试角色回归）。

### 改动文件

- `packages/svg-engine/src/sanitize.test.ts`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-def-01-sanitize-test-fix.md`
