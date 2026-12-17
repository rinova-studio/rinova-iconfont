<!-- collab:generated 3.0.1 sha=cbe653836023 BEGIN：本块由 collab 生成。要改规则，请改下方「协作配置」后让 AI 用 collab 重新生成，不要手改本块。collab：https://github.com/jove-rina/rinova-skills -->
# AGENTS.md

rinova-iconfont：图标字体项目。技术栈：待定（仓库尚未初始化）。

与用户沟通使用简体中文；文档和日志使用简体中文，代码标识保留原文。

## 开工前

只读咨询、解释、分析和审阅直接答复，不改文件、不写日志、不提交。以下流程适用于实际变更和明确要求交付的报告。

仅修正笔误或格式、无行为变化且无需交接时，跳过完整流程和自动接力。只读目标段落、相关差异和日志与提交细则。仍须确认写入权限、身份和时间，检查工作区，核对改动和链接，简记并遵守提交规则。范围不明或扩大时恢复完整流程。

完整流程如下。

1. **确认角色**：本项目的角色是产品、设计、开发、测试，链路为 产品 → 设计 → 开发 → 测试。用户没指明角色时按任务推断：写需求 → 产品；出视觉稿 → 设计；改代码、写单测 → 开发；执行测试、写 E2E、出报告 → 测试；推断不了就问。
2. **确认位置**：项目文档都在 `docs/`。
3. **读现状**：读对应层级的 `README.md`、`milestones/README.md` 和当前里程碑的 `README.md`；不存在就跳过。
4. **取身份和时间**：执行 `git config user.name`、`git branch --show-current` 和 `TZ=Asia/Shanghai date '+%Y-%m-%d %H:%M'`，用于日志和报告；时间不要估计。
5. 测试角色先按工作流程从需求推导用例，再核对差异。改动前查看 `git status --short` 和相关差异，核对同主题最新日志的状态、待办和负责人。无 Git 时注明不可用，跳过 Git 操作。

## 一步

完成一次变更请求或到达角色交接点即为**一步**。按日志细则记录，微小修正可简记。阻塞时记录现场，不提交、不自动交接。

同一个 AI 承担多个角色时，做完一个角色的一步就停下，说明交给谁、交了什么；用户同意后再以下一个角色继续。

## 硬约束

- 按角色分工写入。跨角色只可同步本次变更必需的链接、改名或笔误，记入日志。语义变化交负责人，需求取舍问用户。
- 开发编写单元测试，但**不执行任何测试**，单元测试交给测试执行；开发只跑已配置的开发检查。
- 测试负责编写 E2E，配置命令后执行。
- 仅执行已配置的测试，按影响范围做增量，用户明确要求才跑全量。
- 根层文档只写现行最终形态，不链接里程碑；已归档的里程碑不回改，不作现行依据。
- 在当前分支工作，不擅自切换或新建分支。
- 步骤完成且本角色必要检查通过后，只提交本步改动和日志。已有暂存、混合改动无法分离或本步未验证时不提交，说明原因。push 先问用户。
- 自动提交时添加当前 AI 工具的署名，避免重复。
- 结构改动（移动、改名、拆分、合并，不改行为）和行为改动（新功能、缺陷修复）分开提交，日志随最后一个提交。

## 完整流程按需阅读

| 当你要…… | 先读 |
| --- | --- |
| 判断写入范围、交接给下一个角色 | [角色与分工](docs/agents/角色与分工.md) |
| 新建或修改文档 | [文档结构](docs/agents/文档结构.md) |
| 开始一项任务、决定跳过哪个环节 | [工作流程](docs/agents/工作流程.md) |
| 开里程碑、收尾、归档 | [里程碑](docs/agents/里程碑.md) |
| 写测试、执行测试、出测试报告 | [测试](docs/agents/测试.md) |
| 写日志、提交 | [日志与提交](docs/agents/日志与提交.md) |

## 收尾自检

- [ ] 已核对角色范围、必要同步和任务状态。
- [ ] 开发没有执行测试。
- [ ] 对外契约有变化时，`接口契约.md` 已随代码同步更新。
- [ ] 日志已写（追加到本人同主题日志），时间取自 `date`。
- [ ] 已核对提交范围，或说明未提交原因。没有 push。
<!-- collab:generated END -->

<!-- collab:config BEGIN config_sha=80be8112474c source_sha=077d5dd1c588：协作配置，collab 据此生成上方规则。 -->
## 协作配置

改下面的值后，让 AI 用 collab 重新生成。留空表示「无」。重新生成时本块按模板重写，自己的说明请写进「项目补充」。

```yaml
version: 3.0.1

# coding_rules 填路径
project.name: rinova-iconfont
project.summary: 私有化图标字体管理平台：团队共享图标草稿、编译字体并发布版本 ZIP、多来源图标库与离线同步、备份恢复
project.stack: Vue 3 + Vite + TypeScript 前端；Node.js 22 + Fastify + TypeScript 后端；SQLite WAL + 本地文件存储；pnpm Monorepo（shared / svg-engine / font-compiler）
project.coding_rules:

# lang.filename 仅限 zh-CN：zh / en
lang.comm: 简体中文
lang.doc: zh-CN
lang.filename: zh

# roles: product / design / develop / test；relay: ask 暂停 / auto 接力
roles: [product, design, develop, test]
relay: ask

# scope: project / module / both；module_map: 目录 | 类型 | UI yes/no
doc.scope: project
doc.root: docs/
doc.module_dir: __docs__
doc.module_map:
milestones: true

# kind: none / unit / e2e / unit+e2e；dev_self_check 允许开发自检单测
test.kind: unit+e2e
test.dev_self_check: true
test.unit_location: 与源码同目录的 `*.test.ts`
test.unit_cmd: pnpm test
test.unit_full_cmd: pnpm test
test.e2e_location: "`tests/e2e/` 下的 `*.spec.ts`"
test.e2e_tool: Playwright（自动构建并启动生产服务）
test.e2e_cmd: pnpm test:e2e
test.exclude:

check.lint:
check.type: pnpm typecheck
check.build: pnpm build

# granularity: step / merge；commit: auto / manual
log.granularity: merge
log.timezone: Asia/Shanghai
git.commit: auto
git.ai_attribution: true
git.convention: Conventional Commits

# comments: none / jsdoc / 路径；shims: CLAUDE.md / GEMINI.md；vendor 填目录
comments: none
agents_dir: docs/agents/
shims: [CLAUDE.md]
vendor:
```
<!-- collab:config END -->

## 项目补充

<!-- 本节由项目自己维护，collab 不会改动。 -->
