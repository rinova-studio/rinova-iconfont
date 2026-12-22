# Collab 升级

- 角色：开发
- 人员：Rina
- 里程碑：无（项目协议维护）

## 2026-12-22 22:53 升至官方稳定版 3.4.0

- 分支：master
- 状态：已完成｜旧版 9 项体检问题清零，技能与标签一致，复扫无变化｜历史证据未经重新验收｜如需追溯由测试负责人复核

### 过程

跳过 产品 / 设计：用户指定全量升级，无业务或界面改动。
项目技能及协议从 3.0.1 升至 3.4.0。核对原配置 35 项、项目补充、第四期三条需求均保留。按授权适配 11 份历史文档，验证后未保留本次备份。未运行应用测试。

### 改动文件
- .claude/skills/collab/.collab-files.json
- .claude/skills/collab/scripts/advisories.py
- .claude/skills/collab/scripts/discovery.py
- .claude/skills/collab/scripts/document_upgrade.py
- .claude/skills/collab/scripts/legacy.py
- .collab/settings.json
- .claude/skills/collab/SKILL.md
- .claude/skills/collab/SKILL.zh-CN.md
- .claude/skills/collab/references/evaluation.md
- .claude/skills/collab/references/evaluation.zh-CN.md
- .claude/skills/collab/references/generate.md
- .claude/skills/collab/references/generate.zh-CN.md
- .claude/skills/collab/references/options.md
- .claude/skills/collab/references/options.zh-CN.md
- .claude/skills/collab/references/upgrade.md
- .claude/skills/collab/references/upgrade.zh-CN.md
- .claude/skills/collab/scripts/collab.py
- .claude/skills/collab/scripts/skill_update.py
- .claude/skills/collab/scripts/update.py
- .claude/skills/collab/scripts/verify.py
- .claude/skills/collab/templates/en/AGENTS.template.md
- .claude/skills/collab/templates/en/agents-docs/doc-structure.md
- .claude/skills/collab/templates/en/agents-docs/logs-and-commits.md
- .claude/skills/collab/templates/en/agents-docs/milestones.md
- .claude/skills/collab/templates/en/agents-docs/roles.md
- .claude/skills/collab/templates/en/agents-docs/templates/test-report.md
- .claude/skills/collab/templates/en/agents-docs/testing.md
- .claude/skills/collab/templates/en/agents-docs/workflow.md
- .claude/skills/collab/templates/zh-CN/AGENTS.template.md
- .claude/skills/collab/templates/zh-CN/agents-docs/templates/测试报告模板.md
- .claude/skills/collab/templates/zh-CN/agents-docs/工作流程.md
- .claude/skills/collab/templates/zh-CN/agents-docs/文档结构.md
- .claude/skills/collab/templates/zh-CN/agents-docs/日志与提交.md
- .claude/skills/collab/templates/zh-CN/agents-docs/测试.md
- .claude/skills/collab/templates/zh-CN/agents-docs/角色与分工.md
- .claude/skills/collab/templates/zh-CN/agents-docs/里程碑.md
- AGENTS.md
- docs/agents/templates/README模板.md
- docs/agents/templates/日志模板.md
- docs/agents/templates/测试报告模板.md
- docs/agents/templates/里程碑README模板.md
- docs/agents/工作流程.md
- docs/agents/文档结构.md
- docs/agents/日志与提交.md
- docs/agents/测试.md
- docs/agents/角色与分工.md
- docs/agents/里程碑.md
- docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-01-monorepo-scaffold.md
- docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-t1-09-docker-and-m1-tests.md
- docs/milestones/01-init/logs/develop/2026-12-17-jiuzhang-song-rina-task-breakdown.md
- docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t5-05-handoff.md
- docs/milestones/01-init/logs/test/2026-12-17-jiuzhang-song-rina-m1-acceptance.md
- docs/milestones/01-init/测试报告.md
- docs/milestones/03-workspace-usability/design/ai/开发与验收清单.md
- docs/milestones/03-workspace-usability/design/ai/设计交接.md
- docs/milestones/03-workspace-usability/logs/develop/2026-12-22-jiuzhang-song-rina-ai-workspace.md
- docs/milestones/03-workspace-usability/测试报告.md
- docs/milestones/03-workspace-usability/需求文档.md

### 迁移器提示（迁移前行号，含仅提示未改写的第二期）

- docs/milestones/01-init/测试报告.md 原第 10、45、72、109、144、175、208 行，历史验收证据未核实
- docs/milestones/01-init/测试报告.md 原第 22、51、52、68、86、87、105、121、154、186、209 行，旧配置引用需核实
- docs/milestones/02-ux-design-optimization/测试报告.md 原第 10、63、120、184、262 行，验收方式及复核人待核实
- docs/milestones/03-workspace-usability/design/ai/开发与验收清单.md 原第 3 行，独立复核人及证据待核实
- docs/milestones/03-workspace-usability/design/ai/设计交接.md 原第 7 行，独立复核人及证据待核实
- docs/milestones/03-workspace-usability/logs/develop/2026-12-22-jiuzhang-song-rina-ai-workspace.md 原第 67、79 行，独立复核人及证据待核实
- docs/milestones/03-workspace-usability/测试报告.md 原第 10、63、112、154、193、243、293 行，验收方式及复核人待核实
- docs/milestones/03-workspace-usability/测试报告.md 原第 3 行，独立复核人及证据待核实
- docs/milestones/03-workspace-usability/需求文档.md 原第 36、40 行，独立复核人及证据待核实
