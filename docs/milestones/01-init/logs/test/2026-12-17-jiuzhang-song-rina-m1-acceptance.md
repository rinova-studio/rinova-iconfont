# M1 验收测试

- 角色：测试
- 人员：Rina
- 里程碑：01-init
- 关联：M1（T1-01–T1-09）

## 2026-12-17 23:59 执行 M1 验收：单元测试与 E2E，登记 DEF-01

- 分支：master
- 状态：需修复｜基线 `df3ad6d`；`pnpm test` 22 文件 147 用例中 146 通过、1 失败（DEF-01：`packages/svg-engine/src/sanitize.test.ts:83` 用例输入转义错误，实现行为符合规范）；`pnpm test:e2e` 4 个 M1 关键场景全部通过；服务重启持久化与生产静态托管冒烟通过；Docker 镜像因本机 daemon 不可用未验证｜待办：开发修复 DEF-01 并补充/修正单元测试后交回测试回归；Docker 环境补验 H09；`AGENTS.md` 协作配置的 `test.unit_cmd`/`test.e2e_cmd` 需同步；按测试细则本轮结论不通过未提交测试产物｜下一负责人：开发（修复 DEF-01 后交回测试复验）

### 过程

按测试角色从需求与 M1 交付计划独立推导用例并写入 `docs/milestones/01-init/测试用例.md`（A 初始化与登录、B 个人资料与密码、C 管理员成员管理、D 共享项目、E 图标分组、F 单枚 SVG 导入、G 浏览搜索与预览、H 部署/持久化/契约，共 9 组 57 条）：

- 单元测试：执行 `pnpm test`。结果 21/22 测试文件通过、146/147 用例通过；唯一失败为 DEF-01（`sanitize.test.ts:83`，输入 `java\\nscript` 实际为字面反斜杠+`n`，不构成危险协议，测试预期与输入不符）。
- E2E：调整 `tests/e2e/playwright.config.ts` 为由服务端生产构建静态托管 + 干净 `DATA_DIR=/tmp/rinova-e2e-data`、端口 `3100` 的 Chromium/Chrome 串行环境（本机缓存缺少 Playwright 1.66 对应 Chromium 1259，改用本机 Chrome `channel: 'chrome'`）；新增 `tests/e2e/m1-acceptance.spec.ts` 覆盖初始化/登录/守卫、成员管理与权限隔离/停用/重置、个人资料/头像/改密、项目/分组/粘贴与文件导入/搜索/预览调节/非法内容拦截/重复标识/取消不写入/删除分组移入未分组/改名/刷新与跨浏览器共享浏览。首轮因测试断言对重定向 query 编码与头像缓存参数 `?v=1` 假设过严失败两次，修正断言后 4/4 通过（属测试脚本问题，非产品缺陷）。
- 持久化验证：`DATA_DIR` 临时目录启动服务→初始化/建项目/导入 `home`→停止→同目录重启→登录并查询项目与 `q=house` 命中；`.secret` 不变、`tmp/` 残留被清理。
- 静态托管冒烟：`/`、`/setup` 返回前端 HTML，`/assets/*` 返回构建资源，`/api/health` 返回 200，`/api/nope` 与缺失资源返回 JSON 404。
- 环境说明：`AGENTS.md`「协作配置」中 `test.unit_cmd`/`test.e2e_cmd` 仍为空；本轮因用户明确要求 M1 验收，使用 `package.json` 已配置的 `pnpm test` / `pnpm test:e2e` 执行，并在报告中注明。
- 按「不通过不提交」规则，本轮测试产物保留在工作区未提交。

### 改动文件

- `docs/milestones/01-init/测试用例.md`
- `docs/milestones/01-init/测试报告.md`
- `docs/milestones/01-init/logs/test/2026-12-17-jiuzhang-song-rina-m1-acceptance.md`
- `tests/e2e/playwright.config.ts`
- `tests/e2e/m1-acceptance.spec.ts`

## 2026-12-18 00:01 回归 DEF-01：单元测试全部通过

- 分支：master
- 状态：已完成（DEF-01 回归通过）｜基线 `817c32a`；执行 `pnpm test`：22/22 测试文件、147/147 用例全部通过（1.39s），DEF-01 原失败用例及新增制表符/XML 实体换行/`vbscript:` 回归向量通过，连续复验失败计数清零并关闭 DEF-01；E2E 因本轮仅改单元测试文件未重跑，沿用第 1 轮 4/4 通过；Docker daemon 仍不可用，H09 未验证｜待办：Docker 镜像在可用环境补验；`AGENTS.md` 测试命令配置同步；M1 测试产物可提交｜下一负责人：开发/用户（补验 H09 与配置同步，确认 M1 收尾）

### 过程

- 核对开发修复提交 `817c32a`：仅改动 `packages/svg-engine/src/sanitize.test.ts` 用例输入并新增 3 个回归向量，新增开发日志，无运行时代码变更。
- 执行 `pnpm test`（Vitest）：`Test Files 22 passed (22)`、`Tests 147 passed (147)`；确认 DEF-01 关闭（复验通过，计数清零）。
- 确认本机 `docker info` 不可用，H09 维持未验证；E2E 按增量原则未重跑。
- 在 `docs/milestones/01-init/测试报告.md` 追加第 2 轮与截至第 2 轮结论（有条件通过）。
- 本轮必要回归检查通过，提交第 1–2 轮测试产物（测试用例、测试报告、测试日志、E2E 脚本与配置）。

### 改动文件

- `docs/milestones/01-init/测试报告.md`
- `docs/milestones/01-init/logs/test/2026-12-17-jiuzhang-song-rina-m1-acceptance.md`
- 同批提交第 1 轮产物：`docs/milestones/01-init/测试用例.md`、`tests/e2e/playwright.config.ts`、`tests/e2e/m1-acceptance.spec.ts`

## 2026-12-18 00:21 补验 H09：Docker 镜像构建与容器运行通过

- 分支：master
- 状态：已完成（H09 通过，M1 测试验收结论更新为通过）｜基线 `7d6e006`；`docker build` 成功（337MB），容器以非 root `rinova` 运行，健康检查 `healthy`，`/`、`/setup`、`/assets/*` 与 `/api/health` 正常，`/api/nope` 返回 JSON 404；生产依赖仅含服务端运行依赖；`/data` 单卷初始化与 `docker restart` 后旧会话/项目/图标/关键词搜索/新登录均保留；`--network none` 离线启动健康检查与页面正常；已清理验证容器、卷与镜像｜待办：`AGENTS.md` 协作配置测试/检查命令由开发同步；里程碑文档状态由开发/用户收尾｜下一负责人：开发/用户（协作配置同步与 M1 收尾）

### 过程

- 本机 Docker daemon 已可用（Server 29.9.2，linux/aarch64）。首次构建因基础镜像与 Alpine 包下载网络较慢被中止，重试复用缓存后构建成功，未改动 Dockerfile。
- 启动容器挂载命名单卷 `rinova-m1-verify-data:/data` 并映射 `3199:3000`，逐项验证用户、健康检查、静态托管、生产依赖、`/data` 目录结构、初始化/建项目/导入闭环、容器重启持久化与 `--network none` 离线启动。
- 清理验证容器、临时卷与验证镜像，未触碰本机其它无关容器/卷。
- 在 `docs/milestones/01-init/测试报告.md` 追加第 3 轮与截至第 3 轮结论（通过），提交测试报告与日志。

### 改动文件

- `docs/milestones/01-init/测试报告.md`
- `docs/milestones/01-init/logs/test/2026-12-17-jiuzhang-song-rina-m1-acceptance.md`


<!-- collab:docs-3.3 -->
### Collab 3.3

- L11 · 原配置记录保留。现行配置在 `.collab/settings.json`，修改后用 Collab 重新生成 `AGENTS.md`。
- L21 · 原配置记录保留。现行配置在 `.collab/settings.json`，修改后用 Collab 重新生成 `AGENTS.md`。
- L54 · 原配置记录保留。现行配置在 `.collab/settings.json`，修改后用 Collab 重新生成 `AGENTS.md`。
