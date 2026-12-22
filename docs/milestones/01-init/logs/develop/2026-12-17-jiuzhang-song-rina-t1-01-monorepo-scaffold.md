# M1 团队与项目

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T1-01
- 跳过环节：设计（本任务为工程脚手架与脚本配置，不涉及界面变化）

## 2026-12-17 20:14 初始化 pnpm Monorepo 工程脚手架与脚本配置

- 分支：master
- 状态：已完成｜`pnpm install`、`pnpm typecheck`、`pnpm build` 均通过，服务端产物 `node apps/server/dist/index.js` 可正常启动输出｜未编写单元测试（本任务无业务逻辑）；`AGENTS.md` 协作配置中的单测/E2E/开发检查命令尚未同步；等待是否继续 T1-02｜下一负责人：开发，建议进入 T1-02（服务端骨架与 SQLite 持久化层）

### 过程

按 `开发任务.md` 的 M1 推荐顺序，从 `T1-01` 开始搭建工程骨架：

- 根配置：`package.json`（工作区脚本 `dev:web`、`dev:server`、`build`、`typecheck`、`test`、`test:e2e`）、`pnpm-workspace.yaml`（`apps/*`、`packages/*`、`tests/e2e`，允许 `esbuild` 构建脚本）、根 `tsconfig.base.json`（strict、`noUncheckedIndexedAccess`、`verbatimModuleSyntax` 等严格选项）、`.gitignore`、`vitest.config.ts`（测试与源码同目录 `*.test.ts`，`passWithNoTests`）。
- `packages/shared`：ESM 子包，`tsc` 输出 `dist/` 与类型声明，导出 `APP_NAME` / `APP_VERSION` 作为跨包引用验证。
- `apps/server`：ESM 子包，依赖 `@rinova/shared`，`tsx watch` 开发、`tsc` 构建，占位入口输出启动就绪信息。
- `apps/web`：Vue 3 + Vite 8 最小应用骨架，`vue-tsc` 类型检查，开发态 `/api` 代理至 `127.0.0.1:3000`，预览端口 `4173`。
- `tests/e2e`：Playwright 配置骨架（`*.spec.ts`、Chromium、自动构建并拉起前端本地预览服务，支持 `E2E_BASE_URL`）。
- 使用版本：TypeScript 5.9.3（遵循架构文档 TypeScript 5.x）、Vue 3.5.47、Vite 8.4.4、Vitest 5.1.2、Playwright 1.66.0、tsx 4.23.16、@types/node 22.20.8。

### 开发检查

- `pnpm typecheck`：通过（shared、server、web、tests/e2e 全部通过）。
- `pnpm build`：通过（shared、server、web 构建成功，web 产物输出至 `apps/web/dist`）。
- `node apps/server/dist/index.js`：输出 `Rinova Iconfont server scaffold ready`。
- 未执行任何测试（本任务无业务逻辑，且按约定开发不执行测试）。

### 改动文件

- `package.json`
- `pnpm-workspace.yaml`
- `pnpm-lock.yaml`
- `tsconfig.base.json`
- `.gitignore`
- `vitest.config.ts`
- `packages/shared/package.json`
- `packages/shared/tsconfig.json`
- `packages/shared/tsconfig.typecheck.json`
- `packages/shared/src/index.ts`
- `apps/server/package.json`
- `apps/server/tsconfig.json`
- `apps/server/tsconfig.typecheck.json`
- `apps/server/src/index.ts`
- `apps/web/package.json`
- `apps/web/tsconfig.json`
- `apps/web/vite.config.ts`
- `apps/web/index.html`
- `apps/web/src/env.d.ts`
- `apps/web/src/main.ts`
- `apps/web/src/App.vue`
- `tests/e2e/package.json`
- `tests/e2e/tsconfig.json`
- `tests/e2e/playwright.config.ts`
- `docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-01-monorepo-scaffold.md`


<!-- collab:docs-3.3 -->
### Collab 3.3

- L12 · 原配置记录保留。现行配置在 `.collab/settings.json`，修改后用 Collab 重新生成 `AGENTS.md`。
