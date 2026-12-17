# M2–M5 与 V1.0 最终验收

- 角色：测试
- 人员：Rina
- 里程碑：01-init
- 关联：T2-07、T2-08、T3-01–T3-07、T4-01–T4-05、T5-01–T5-05（R01–R26）

## 2026-12-18 02:01 全量单测、E2E 与 Docker 最终验收

- 分支：master
- 状态：已完成｜全量单测 600/600、全仓构建、E2E 6/6（新增 M2–M5 主链路与离线模式 2 个场景）、Docker 最终镜像构建/运行/离线启动均通过；无未关闭缺陷｜下一负责人：开发（T5-05 文档与里程碑收尾）

### 过程

- 按需求与契约补充并执行 E2E：
  - `tests/e2e/m2-m5-acceptance.spec.ts`：项目导入与抽屉、发布向导发布 `v1` 及 ZIP 下载、归档只读/解除、`/admin` 添加本地 JSON 图标源并设团队默认、`/library` 跨库搜索/预览/购物车批量导入并保留 `sourceMeta`、`/admin` 整站备份导出/分析/确认恢复/整站自动备份一键还原。
  - `tests/e2e/m5-offline.spec.ts`：`OFFLINE_MODE=true` 独立服务离线横幅、Iconify 目录 503 离线提示、本地 JSON 源离线搜索并导入项目。
- 执行 `pnpm test`：67 文件 600 项全部通过；执行 shared/server/web 类型检查与 `pnpm build` 通过。
- 执行 `pnpm test:e2e`：6/6 通过（M1 4 + M2–M5 1 + 离线 1）。
- Docker：构建 `rinova-iconfont:v1-final`，验证非 root uid=100、字体编译包存在、健康检查与静态托管、容器内初始化→建项目→导入→发布 `v1`→下载 ZIP→整站备份导出、`--network none` 离线启动健康检查通过；清理验证容器与卷。
- 缺陷：测试中发现 T5-03 单测夹具双重 gzip 问题（DEF-04），已由开发修正并回归通过，0/2 关闭。

### 改动文件

- `tests/e2e/m2-m5-acceptance.spec.ts`
- `tests/e2e/m5-offline.spec.ts`
- `docs/milestones/01-init/测试用例.md`
- `docs/milestones/01-init/测试报告.md`
- `docs/milestones/01-init/logs/test/2026-12-18-jiuzhang-song-rina-m2-m5-final-acceptance.md`

### 未覆盖项

- 真实外网 Iconify 整集同步/定时调度的浏览器 E2E 由单元测试覆盖，避免自动化依赖外网。
- 整站恢复跨部署空白恢复、回滚与启动自愈由整站备份集成单测覆盖。
