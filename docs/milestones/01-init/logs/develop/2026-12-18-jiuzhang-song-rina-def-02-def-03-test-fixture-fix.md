# DEF-02/DEF-03 T2 单测断言与夹具修复

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：DEF-02、DEF-03
- 跳过环节：产品、设计（仅修正单元测试断言与夹具，无需求与界面变化）

## 2026-12-18 00:58 修正维护测试草稿修订号断言并补齐 Unicode 分配器图标夹具

- 分支：master
- 状态：已完成｜已修正 `maintenance.test.ts` 中未计入分组创建 `draftRevision + 1` 的 4 处版本断言并补充分组创建后的修订号断言；已为 `unicode-allocator.test.ts` 直接分配用例补充 `project_icons` 图标夹具以满足 `project_unicodes.icon_id` 外键；`pnpm typecheck`、`pnpm build` 通过；按约定开发未执行 `pnpm test`｜待办：测试角色回归 DEF-02、DEF-03 并更新测试报告｜下一负责人：测试（回归 DEF-02、DEF-03）

### 过程

- 根因确认：
  - DEF-02：`maintenance.test.ts` 首个用例在同一测试内先调用 `POST /api/projects/:id/groups` 创建分组（按契约分组创建递增 `draftRevision`），但后续项目修订号断言按未创建分组计算；实现行为符合契约，需将分组创建、导入、PATCH 编辑、清空、改名、再次导入与确认复用后的预期修订号修正为 `1/3/4/5/7`。
  - DEF-03：`unicode-allocator.test.ts` 直接调用 `allocateUnicode`/`allocateUnicodes` 时传入未插入 `project_icons` 的图标 ID，`project_unicodes.icon_id` 外键约束导致插入失败；产品接口路径（`unicodes.test.ts`）先创建图标再分配编码不受影响，需在单测中补齐图标夹具。
- 修复：
  - `apps/server/src/modules/icons/maintenance.test.ts`：在分组创建后断言项目 `draftRevision = 1`；将编辑后、清空后、改名后与无变化幂等后的预期修订号由 `2/3/4/6` 修正为 `3/4/5/7`。
  - `apps/server/src/modules/icons/unicode-allocator.test.ts`：新增 `insertIcons(...ids)` 夹具（写入最小 `project_icons` 行）；在最小空闲分配用例前插入 `icon-1`、`icon-2`、`icon-3`，在批量分配与耗尽用例前插入 `a`–`g`。
- 说明：未修改任何运行时代码；测试角色本轮的 `测试用例.md`、`测试报告.md` 与测试日志保留在工作区未暂存，未纳入本步提交。

### 开发检查

- `pnpm typecheck`：通过（shared、svg-engine、server、web、tests/e2e）。
- `pnpm build`：通过。
- 未执行任何测试（`pnpm test` 交由测试角色回归）。

### 改动文件

- `apps/server/src/modules/icons/maintenance.test.ts`
- `apps/server/src/modules/icons/unicode-allocator.test.ts`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-def-02-def-03-test-fixture-fix.md`
