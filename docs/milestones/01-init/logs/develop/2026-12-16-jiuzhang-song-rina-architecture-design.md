# 首版架构设计

- 角色：开发
- 人员：Rina
- 里程碑：01-init

## 2026-12-16 23:02 完成 V1.0 系统架构设计、数据模型、核心引擎设计与关键技术决策

- 分支：master
- 状态：已完成｜已完成技术栈确认并产出项目与里程碑入口索引、`架构设计.md`、`数据模型与存储.md`、`核心引擎设计.md` 与 `决策记录.md`，完整覆盖 R01–R26 与设计规范｜待用户评审架构设计后拆分 `开发任务.md` 并启动 M1 仓库初始化与开发｜等待用户评审确认架构方案

### 过程

接手设计阶段交接的 `需求文档.md`（R01–R26 及 5 份产品明细）与 `设计规范.md`（含终稿交互原型 `rinova-foundry-web.html`），向用户确认三大核心技术栈方向：

- 前端：Vue 3 + Vite + TypeScript（组合式 API + Pinia + 原生 CSS Variables）
- 后端：Node.js 22 + TypeScript + Fastify 5（pnpm Monorepo 共享类型与领域引擎）
- 存储与部署：SQLite（WAL + FTS5 + Drizzle ORM）+ 本地文件存储，单容器私有化交付

基于已确认技术栈完成本步架构设计文档产出：

1. 补齐开发维护的入口与里程碑索引：`docs/README.md`、`docs/milestones/README.md`、`docs/milestones/01-init/README.md`（遵守根层不直链具体里程碑规则）。
2. 编写总体架构主文档（`docs/milestones/01-init/develop/架构设计.md`）：定义 Monorepo 工程分层与单向依赖、Vue 3 前端状态与跨分页选择架构、Fastify 模块化单体与中间件管线、RBAC 与并发锁设计、单容器部署与环境变量规范以及 M1–M5 演进映射。
3. 编写数据模型与存储明细（`docs/milestones/01-init/develop/数据模型与存储.md`）：设计 12 张核心 SQLite 表与 FTS5 索引、`project_unicodes` 只增不减永久占用与并集合并机制、跨部署操作人名称快照双写、历史版本 `original_svg` + `transform` 冻结以及 `/data/auto-backups/` 独立于主库和 `storage/` 的物理隔离布局。
4. 编写核心引擎设计明细（`docs/milestones/01-init/develop/核心引擎设计.md`）：覆盖 SVG 净化/离线词典拼音/精确图形指纹/统一光学变换/多色单色化与描边转轮廓、字体编译与发布 ZIP 目录规范、草稿差异/失效引用二次确认/版本号递增与发布归档互斥时序、多来源图标库外网隐私边界与 Iconify 双版本原子同步调度、单项目与整站原子备份恢复与回退机制。
5. 编写关键决策记录（`docs/milestones/01-init/决策记录.md`）：沉淀 ADR-01 至 ADR-04 及 M2 描边转轮廓验证、M4 Iconify 分发许可核对两项前置技术验证项。

本步仅产出架构设计文档，未编写代码或执行测试。

### 改动文件

- `docs/README.md`
- `docs/milestones/README.md`
- `docs/milestones/01-init/README.md`
- `docs/milestones/01-init/develop/架构设计.md`
- `docs/milestones/01-init/develop/数据模型与存储.md`
- `docs/milestones/01-init/develop/核心引擎设计.md`
- `docs/milestones/01-init/决策记录.md`
- `docs/milestones/01-init/logs/develop/2026-12-16-jiuzhang-song-rina-architecture-design.md`
