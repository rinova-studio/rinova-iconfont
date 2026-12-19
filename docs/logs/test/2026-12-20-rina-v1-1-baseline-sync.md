# v1-1-baseline-sync

- 角色：测试
- 人员：Rina
- 里程碑：无（里程碑 02 归档后遗留清理回归与根层用例基线合入）

## 2026-12-20 00:26 回归验证旧文件清理并合入根层 `docs/测试用例.md`

- 分支：feat/v1.1
- 状态：通过｜针对 `refactor(web): remove unreferenced legacy V1.0 views, components, and switch-btn CSS`（删除 9 个未引用旧 `.vue` 文件及 `.switch-btn` 死样式）执行全量单元测试与受影响 E2E 增量回归，全部通过；同步将 V1.1 与 U08 长期回归用例（`V11-01`–`V11-08`）以最终形态合入根层 `docs/测试用例.md`，并提交里程碑 02 测试报告、测试用例及 `tests/e2e/*` 改动

### 验证结果

| 类型 | 命令 | 结果 |
| --- | --- | --- |
| 单元测试 | `pnpm test`（`vitest run`） | 通过：**72/72 文件、615/615 用例**，耗时 `3.61s` |
| 增量 E2E | `pnpm --filter @rinova/e2e exec playwright test v11-acceptance.spec.ts u08-primitives.spec.ts` | 通过：**6/6 用例**，耗时 `17.2s` |

### 改动文件

- `docs/测试用例.md`（追加 `V11-01`–`V11-08` 长期回归用例）
- `docs/milestones/02-ux-design-optimization/测试用例.md`
- `docs/milestones/02-ux-design-optimization/测试报告.md`
- `tests/e2e/m1-acceptance.spec.ts`
- `tests/e2e/m2-m5-acceptance.spec.ts`
- `tests/e2e/m5-offline.spec.ts`
- `tests/e2e/u08-primitives.spec.ts`
- `tests/e2e/v11-acceptance.spec.ts`
- `docs/logs/test/2026-12-20-rina-v1-1-baseline-sync.md`
