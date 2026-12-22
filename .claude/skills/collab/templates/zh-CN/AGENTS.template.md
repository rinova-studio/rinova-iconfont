<!-- # 安装器说明：用 scripts/collab.py generate 生成；没有 Python 时按 references/generate.zh-CN.md 手工生成。本文件生成后应不超过 8 KB。 -->
<!-- collab:generated {{version}} sha={{sha}} BEGIN：本块由 collab 生成。要改规则，请改下方「协作配置」后让 AI 用 collab 重新生成，不要手改本块。collab：{{source}} -->
# AGENTS.md

{{project.name}}：{{project.summary}}。技术栈：{{project.stack}}。

与用户沟通使用{{lang.comm}}；文档和日志使用{{lang.doc}}，代码标识保留原文。

## 开工前

只读咨询、解释、分析和审阅直接答复，不改文件、不写日志、不提交。以下流程适用于实际变更和明确要求交付的报告。

仅修正笔误或格式、无行为变化且无需交接时，跳过完整流程和自动接力。只读目标段落、相关差异和日志与提交细则。仍须确认写入权限、身份和时间，检查工作区，核对改动和链接，简记并遵守提交规则。范围不明或扩大时恢复完整流程。

完整流程如下。

1. **确认角色**：本项目的角色是{{roles.list}}<!-- @if !role.product || !role.design || !role.develop || !role.test -->（没列出的角色不参与）<!-- @end -->，链路为 {{roles.chain}}。用户没指明角色时按任务推断：{{roles.infer}}；推断不了就问。
<!-- @if scope.project -->
2. **确认位置**：项目文档都在 `{{doc.root}}`。
<!-- @end -->
<!-- @if scope.module -->
2. **确认位置**：按「协作配置」的 `doc.module_map` 确定模块，文档在 `<模块>/{{doc.module_dir}}/`。
<!-- @end -->
<!-- @if scope.both -->
2. **确认位置**：全局或跨模块的内容写 `{{doc.root}}`；只关乎单个模块的写 `<模块>/{{doc.module_dir}}/`，模块按「协作配置」的 `doc.module_map` 确定。
<!-- @end -->
3. **读现状**：读对应层级的 `README.md`<!-- @if milestones -->、`milestones/README.md` 和当前里程碑的 `README.md`<!-- @end -->；不存在就跳过。
4. **取身份和时间**：执行 `git config user.name`、`git branch --show-current` 和 `TZ={{log.timezone}} date '+%Y-%m-%d %H:%M'`，用于日志和报告；时间不要估计。
5. <!-- @if role.test -->测试角色先按工作流程从需求推导用例，再核对差异。<!-- @end -->改动前查看 `git status --short` 和相关差异，核对同主题最新日志的状态、待办和负责人。无 Git 时注明不可用，跳过 Git 操作。

## 一步

完成一次变更请求或到达角色交接点即为**一步**。按日志细则记录，微小修正可简记。阻塞时记录现场，不提交、不自动交接。

<!-- @if roles.multi && !relay.auto -->
同一个 AI 承担多个角色时，做完一个角色的一步就停下，说明交给谁、交了什么；用户同意后再以下一个角色继续。
<!-- @end -->
<!-- @if roles.multi && relay.auto -->
同一个 AI 承担多个角色时，做完一个角色的一步后直接以下一个角色继续，遇到阻塞、需要决策或同一问题连续两轮修复失败即停；每个角色的工作仍各自写日志<!-- @if git.commit -->、满足提交条件后各自提交<!-- @end -->。
<!-- @end -->

## 硬约束

- 按角色分工写入。跨角色只可同步本次变更必需的链接、改名或笔误，记入日志。语义变化交负责人，需求取舍问用户。
<!-- @if test.self_check -->
- 开发编写单元测试，可以执行受影响的已有和新增单元测试做自检；正式执行、测试报告和回归由测试负责<!-- @if test.e2e -->，开发不执行 E2E<!-- @end -->。
<!-- @end -->
<!-- @if role.develop && role.test && test.unit && !test.self_check -->
- 开发编写单元测试，但**不执行任何测试**，单元测试交给测试执行；开发只跑已配置的开发检查。
<!-- @end -->
<!-- @if role.develop && role.test && !test.unit -->
- 开发**不执行任何测试**，测试交给测试角色；开发只跑已配置的开发检查。
<!-- @end -->
<!-- @if role.develop && !role.test && test.unit -->
- 开发编写单元测试，并只执行与改动相关的单元测试<!-- @if !has.unit_cmd -->（执行命令配置前只编写、不执行）<!-- @end -->。
<!-- @end -->
<!-- @if role.test && test.e2e -->
- 测试负责编写 E2E，配置命令后执行。
<!-- @end -->
<!-- @if role.develop && !role.test && test.e2e -->
- E2E 由开发编写和执行，只覆盖关键路径<!-- @if !has.e2e_cmd -->（执行命令配置前只编写、不执行）<!-- @end -->。
<!-- @end -->
<!-- @if test.any -->
- 仅执行已配置的测试，按影响范围做增量，用户明确要求才跑全量。<!-- @if has.exclude -->`{{test.exclude}}` 不写测试。<!-- @end -->
<!-- @end -->
<!-- @if milestones -->
- 根层文档只写现行最终形态，不链接里程碑；已归档的里程碑不回改，不作现行依据。
<!-- @else -->
- 正式文档只写现行最终形态，过程写进日志。
<!-- @end -->
- 在当前分支工作，不擅自切换或新建分支。
<!-- @if git.commit -->
- 步骤完成且本角色必要检查通过后，只提交本步改动和日志。已有暂存、混合改动无法分离或本步未验证时不提交，说明原因。push 先问用户。
- <!-- @if git.ai_attribution -->自动提交时添加当前 AI 工具的署名，避免重复。<!-- @else -->自动提交时不添加 AI 生成说明或 AI 共同作者署名。<!-- @end -->
- 结构改动（移动、改名、拆分、合并，不改行为）和行为改动（新功能、缺陷修复）分开提交，日志随最后一个提交。
<!-- @else -->
- 不自行 commit，改动和日志留给用户一起提交；不 push。
<!-- @end -->

## 完整流程按需阅读

| 当你要…… | 先读 |
| --- | --- |
| 判断写入范围<!-- @if roles.multi -->、交接给下一个角色<!-- @end --> | [角色与分工]({{link.角色与分工}}) |
| 新建或修改文档 | [文档结构]({{link.文档结构}}) |
| 开始一项任务<!-- @if role.product || role.design -->、决定跳过哪个环节<!-- @end --> | [工作流程]({{link.工作流程}}) |
<!-- @if milestones -->
| 开里程碑、收尾、归档 | [里程碑]({{link.里程碑}}) |
<!-- @end -->
<!-- @if test.any || role.test -->
| <!-- @if test.any -->写测试、执行测试<!-- @end --><!-- @if test.any && role.test -->、<!-- @end --><!-- @if role.test -->出测试报告<!-- @end --> | [测试]({{link.测试}}) |
<!-- @end -->
| 写日志<!-- @if git.commit -->、提交<!-- @end --> | [日志与提交]({{link.日志与提交}}) |
<!-- @if comments.jsdoc -->
| 写导出的函数、类型、组件契约 | [注释]({{link.注释}}) |
<!-- @end -->
<!-- @if comments.file -->
| 写代码注释 | `{{comments}}` |
<!-- @end -->
<!-- @if has.coding_rules -->
| 写代码（编码规范） | `{{project.coding_rules}}` |
<!-- @end -->

## 收尾自检

- [ ] 已核对角色范围、必要同步和任务状态。
<!-- @if role.develop && role.test && !test.self_check -->
- [ ] 开发没有执行测试<!-- @if has.checks -->；已记录开发检查结果<!-- @end -->。
<!-- @end -->
<!-- @if test.self_check -->
- [ ] 开发已核对自检范围及结果<!-- @if has.checks -->；已记录开发检查结果<!-- @end -->。
<!-- @end -->
<!-- @if role.develop -->
- [ ] 对外契约有变化时，`接口契约.md` 已随代码同步更新。
<!-- @end -->
- [ ] 日志已写<!-- @if log.merge -->（追加到本人同主题日志）<!-- @end -->，时间取自 `date`。
<!-- @if git.commit -->
- [ ] 已核对提交范围，或说明未提交原因。没有 push。
<!-- @else -->
- [ ] 没有 commit，也没有 push。
<!-- @end -->
<!-- collab:generated END -->

<!-- collab:config BEGIN config_sha={{config_sha}}：协作配置，collab 据此生成上方规则。 -->
## 协作配置

改下面的值后，让 AI 用 collab 重新生成。留空表示「无」。重新生成时本块按模板重写，自己的说明请写进「项目补充」。

```yaml
version: {{y:version}}

# coding_rules 填路径
project.name: {{y:project.name}}
project.summary: {{y:project.summary}}
project.stack: {{y:project.stack}}
project.coding_rules: {{y:project.coding_rules}}

# lang.filename 仅限 zh-CN：zh / en
lang.comm: {{y:lang.comm}}
lang.doc: {{y:lang.doc}}
lang.filename: {{y:lang.filename}}

# roles: product / design / develop / test；relay: ask 暂停 / auto 接力
roles: {{y:roles}}
relay: {{y:relay}}

# scope: project / module / both；module_map: 目录 | 类型 | UI yes/no
doc.scope: {{y:doc.scope}}
doc.root: {{y:doc.root}}
doc.module_dir: {{y:doc.module_dir}}
doc.module_map: {{y:doc.module_map}}
milestones: {{y:milestones}}

# kind: none / unit / e2e / unit+e2e；dev_self_check 允许开发自检单测
test.kind: {{y:test.kind}}
test.dev_self_check: {{y:test.dev_self_check}}
test.unit_location: {{y:test.unit_location}}
test.unit_cmd: {{y:test.unit_cmd}}
test.unit_full_cmd: {{y:test.unit_full_cmd}}
test.e2e_location: {{y:test.e2e_location}}
test.e2e_tool: {{y:test.e2e_tool}}
test.e2e_cmd: {{y:test.e2e_cmd}}
test.exclude: {{y:test.exclude}}

check.lint: {{y:check.lint}}
check.type: {{y:check.type}}
check.build: {{y:check.build}}

# granularity: step / merge；commit: auto / manual
log.granularity: {{y:log.granularity}}
log.timezone: {{y:log.timezone}}
git.commit: {{y:git.commit}}
git.ai_attribution: {{y:git.ai_attribution}}
git.convention: {{y:git.convention}}

# comments: none / jsdoc / 路径；shims: CLAUDE.md / GEMINI.md；vendor 填目录
comments: {{y:comments}}
agents_dir: {{y:agents_dir}}
shims: {{y:shims}}
vendor: {{y:vendor}}
```
<!-- collab:config END -->

## 项目补充

<!-- 本节由项目自己维护，collab 不会改动。 -->
