# 发布项目草稿变更状态补充

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T3-03、T3-06、T3-07（草稿状态联动）
- 跳过环节：产品、设计（后端项目摘要状态补充，无需求与界面变化）

## 2026-12-18 01:38 为已发布项目计算 synced / changed 草稿状态

- 分支：master
- 状态：已完成｜新增 `modules/releases/draft-status.ts` 比较最新版本快照与当前草稿（含配置、分组、草稿待发删除记录），`projects` 服务在项目详情/列表/归档/解除归档/更新字体配置响应中将已发布项目 `draftStatus` 区分为 `changed` 或 `synced`；补充发布测试断言；`pnpm typecheck` 与全量单测通过｜待办：无｜下一负责人：开发（T3-05/T3-07 及后续任务）

### 过程

- `isProjectDraftChanged(orm, project)` 读取最新 `releases`/`release_icons`、当前草稿与分组、`project_draft_deletions` 与字体配置，复用 `computeReleaseDiff` 判断是否存在未发布变更。
- `projects/service.ts` `toProjectSummary` 接受 `draftChanged`，`latestReleaseId` 非空时输出 `synced` / `changed`；列表、详情、归档/解除归档、字体配置修改响应均传入实时计算结果。
- `releases.test.ts` 增加发布后 `draftStatus=synced`、修改草稿后 `changed` 的断言。

### 开发检查

- `pnpm typecheck`：通过。
- `pnpm test`（集成运行）：46 文件 397 用例通过（含本补充）。

### 改动文件

- `apps/server/src/modules/releases/draft-status.ts`
- `apps/server/src/modules/projects/service.ts`
- `apps/server/src/modules/releases/releases.test.ts`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-release-draft-status.md`
