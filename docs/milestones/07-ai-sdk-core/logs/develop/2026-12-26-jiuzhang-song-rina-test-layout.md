# 第七期测试目录迁移

- 角色：开发
- 人员：Rina
- 分支：master
- 里程碑：07-ai-sdk-core

## 2026-12-26 07:53 集中测试文件

- 跳过 产品 / 设计，Jove 已明确指定目录结构，仅迁移测试。业务组件、接口契约和测试断言均未调整。
- 将 `apps/{web,server}/src/` 下的 60、50 个测试和 `packages/{shared,svg-engine,font-compiler}/src/` 下的 11、5、1 个测试移至 `test/unit/`，保留模块和内部路径，省略 src 层。更新模块导入和读取源文件的相对路径。跨角色仅将 `tests/e2e/` 整体改名为 `test/e2e/`，15 个脚本和 3 个配置文件逐字节一致。
- 更新 `vitest.config.ts`、Web 的 `tsconfig.json`、服务端和三个包的 `tsconfig.typecheck.json`。新增 `test/unit/package.json`，在 `pnpm-workspace.yaml`、`pnpm-lock.yaml`、`docker/Dockerfile` 和 `docker/build.sh` 同步测试包路径。使用原有 pnpm 缓存离线链接依赖，未变更依赖版本。根目录命令保持不变。
- 同步 `docs/README.md`、`docs/架构设计.md` 和本期开发任务。调整 `.collab/settings.json`，由 Collab 生成 `docs/agents/测试.md` 与 `AGENTS.md` 的配置标记。保留其他工作区改动。
- 清单核验通过。迁移前后 Vitest 按映射路径、名称及位置比较，均为 127 文件 887 项。反向还原导入、资源路径后，所有单测文件与原文件一致。Playwright 仅用 `--list` 比较完整套件，均为 15 文件 77 项。核对各 TypeScript 配置包含全部 142 个测试文件。
- 自检结果：`pnpm test` 增量 14 文件 135 项通过。覆盖服务端 app、db/client、modules/ai/sdk，Web 的 api/client、views/login/wall、HomeGalleryView、ProjectWorkbenchView、ProfileAboutPanel、AiConversation、ExternalLibraryModal、icon-rename，以及 shared/ai-intent、svg-engine/sanitize、font-compiler。保留 Fastify 弃用提示。
- `pnpm typecheck`、`pnpm build`、Collab check 和 `bash -n docker/build.sh` 通过。Vite 仍提示主包超过 500 kB。未跑全量单测、E2E 或 Docker 镜像构建，未推送。
- 待验证｜测试目录迁移与开发自检完成｜独立验收按 Jove 要求暂缓｜恢复后由测试角色开展正式验证。
