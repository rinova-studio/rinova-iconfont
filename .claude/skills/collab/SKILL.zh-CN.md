# collab

> English: [SKILL.md](SKILL.md)。两份内容等价，按对话语言读其中一份即可；修改时同步。本文件不是 skill 入口，入口是 `SKILL.md`。

本 skill 是一个**安装器**：通过访谈得到项目的协作配置，再由 `scripts/collab.py` 按配置裁剪生成通用协作协议。

- **产物**：项目根目录的 `AGENTS.md`（规则正文 + 协作配置 + 项目补充），以及协议细则目录（默认 `docs/agents/`）；可选生成引入 AGENTS.md 的 shim（`CLAUDE.md` / `GEMINI.md`），以及放进项目的本 skill 副本。
- **适合谁**：一个人让 AI 按角色推进工作（预设 `solo`、`dev-test`），或者小团队把分工、文档位置、测试和日志规范写给成员用的每一种 AI 工具（预设 `team`）。
- **语言**：内置简体中文（`zh-CN`）和英文（`en`）两套模板；其他文档语言用 `en` 模板生成后翻译。
- **不依赖任何工具特性**：产物只有普通 Markdown，任何能读取 AGENTS.md 的 AI 都能照着执行。生成之后，项目的日常工作不再需要本 skill。

## 文件导航

| 文件 | 用途 |
| --- | --- |
| `references/options.zh-CN.md` | 预设、全部配置项、访谈方式、不可配置的协议核心 |
| `references/generate.zh-CN.md` | collab.py 实现的生成规则：模板、产物、条件、占位符、标记与哈希、步骤、自检；也是手工生成的步骤 |
| `templates/zh-CN/`、`templates/en/` | 两套模板：`AGENTS.template.md` 和协议细则模板 `agents-docs/` |
| `scripts/collab.py` | 安装时使用的生成脚本（Python 3.8+，只用标准库） |
| `references/evaluation.zh-CN.md` | 维护者在隔离项目中评测 AI 实际行为的任务与判据 |
| `scripts/update.py`、[升级指南](references/upgrade.zh-CN.md) | 只查询 `collab/vX.Y.Z` 正式标签、更新安装副本和项目协议，默认预览 |
| `scripts/verify.py` | 只给维护者用：检查模板、参考文档和生成脚本 |

每份参考文档都有内容相同的英文版（去掉 `.zh-CN` 后缀）。

## 生成脚本

旧项目即使版本相同也可能缺少配置摘要。体检时如实报告，获准重新生成后再修复。每次重新生成其他语言的协议都要翻译正文，保留 YAML 和标记，执行 `stamp` 后用 `check` 复核。

执行 `python3 <本 skill>/scripts/collab.py <命令> ...`。仅 `generate`、`check` 和 `stamp` 接受 `--project`：

| 命令 | 作用 |
| --- | --- |
| `draft --preset solo\|dev-test\|team --lang <语言> [--set key=value ...]` | 输出配置草稿（YAML），补全后向用户确认关键选择 |
| `generate --project <项目根目录> [--config <文件>] [--existing merge\|overwrite] [--dry-run] [--replace-vendor] [--force] [--prune]` | 生成 AGENTS.md、协议细则、shim 和 skill 副本。不带 `--config` 时读取 AGENTS.md 里的配置块 |
| `check --project <项目根目录>` | 体检已安装的协议，不做任何修改 |
| `stamp --project <项目根目录> [文件]` | 翻译后重算正文哈希，保留生成时的配置摘要 |

退出码：`0` 完成；`1` 配置或用法有误（会列出全部问题），或体检发现问题；`2` 有冲突，什么都没写；`3` 项目由更新版本的 collab 生成；`4` 模板有缺陷。

仅替换已识别的内置副本用 `--replace-vendor`，须先征得同意。覆盖全部冲突用 `--force`，清理过期文件用 `--prune`，两者都须用户同意。副本清单缺失或内容变化时先展示差异，说明强制刷新会替换整个副本。标记损坏或合并后超限时保留用户内容并报告。没有 Python 时按 `references/generate.zh-CN.md` 手工生成。

## 先判断要做什么

用户要求查询最新版或「升级 collab」时，先按[升级指南](references/upgrade.zh-CN.md)确认安装来源和范围。查询版本只运行 `scripts/update.py --latest`。升级先预览，按授权更新安装副本和目标项目。只在此流程中允许更新指定的 Skill 安装位置。其他操作保持离线。同版本也通过 `check` 核对内容，缺少或不匹配的摘要经同意后重新生成。

读目标项目根目录的 `AGENTS.md`：

| 现状 | 要做的事 |
| --- | --- |
| 没有 AGENTS.md | **安装** |
| 有 AGENTS.md，但没有 collab 标记 | **安装**，先问用户怎么处理原有内容 |
| `collab:generated` 的版本比本 skill 新 | 停下，请用户更新 skill；不给项目降级 |
| `collab:generated` 的版本比本 skill 旧 | **升级**；用户同时要改配置的，可以在同一次生成里完成 |
| 用户要改角色、范围、测试、语言等 | **改配置** |
| 用户要求检查 | **体检** |

## 安装

1. **确认目标**：项目根目录默认取当前工作目录；不是仓库根时向用户确认。
2. **探测**：按 `references/options.zh-CN.md`「访谈方式」扫描仓库，得到各项默认值。同时记录：
   - 原有 AGENTS.md 的内容；
   - 其他 AI 工具的规则文件（例如 `.cursor/rules/`、`CLAUDE.md`），只读不改；
   - 有没有 `.claude/` 或 `.gemini/`（有就建议对应的 shim）；
   - 已有文档是否符合本协议的结构。
3. **处理原有 AGENTS.md**（有的话）：问用户「并入『项目补充』（默认）」还是「覆盖」。
4. **访谈**：确认预设和文档语言，用 `draft` 在项目外生成草稿并填入探测值。按访谈指南一次确认关键决策和缺失项，按需展示完整 YAML。
5. **生成**：`generate --config <文件>`（第 3 步适用时加 `--existing merge|overwrite`）。退出码为 2 时，把冲突和差异给用户看；用户同意后才加 `--force` 重跑。
6. **合并冲突**：选了并入的，列出原有内容（现在位于「项目补充」）与协议冲突的地方，请用户逐条取舍，只按用户的决定修改「项目补充」。
7. **其他语言**：翻译生成的文件（结构、代码标识、文件名、标记注释保持不变），然后执行 `stamp`。
8. **交付**：向用户说明生成了哪些文件和关键配置；说明改规则的方式是改「协作配置」后让 AI 用 collab 重新生成；说明队友从哪里获取 collab（`vendor` 副本，或生成标记里的地址）。删除临时配置文件。是否 commit 先问用户；不 push。

## 改配置

1. 按用户要求修改 `collab:config` 块里的 YAML。用户已经手动改过配置块的，以配置块为准。
2. 先执行 `generate --dry-run`，告诉用户会改哪些文件；脚本会校验配置并列出全部问题。
3. 执行 `generate`。有冲突时给用户看，同意后才用 `--force`。
4. 新配置不再产出的文件会标为 `obsolete`（例如关闭里程碑后的里程碑细则、切换语言后的旧语言文件），经用户同意后用 `--prune` 删除。旧的 skill 副本不会自动删除；清空 `vendor` 时提醒用户。
5. 说明配置变化对**已有项目文档**的影响（例如关闭里程碑后，已有的 `milestones/` 不会被移动），只说明，不擅自迁移。
6. 交付。

## 升级

- **从旧版 collab 升级**：先执行 `generate --dry-run`，按 `references/options.zh-CN.md`「升级到 3.0」说明规则变化和补齐的默认值，保留已有选择。核对冲突后执行 `generate`。

## 体检

执行 `check` 并报告结果。另外读「项目补充」和其他 AI 工具的规则文件，找出与协议冲突的约定，这一点脚本判断不了。只报告，不修改；用户同意后再按「改配置」或「升级」修复。

## 安装器自身的约束

- 除上述 Skill 更新流程外，只写 `AGENTS.md`、协议细则目录、配置中的 shim（只在不存在时新建，不改已有文件）和 `vendor` 目录。不替项目创建需求文档、`README.md` 等项目文档，不建空目录。
- 除了安装第 6 步按用户决定修改，不改「项目补充」；不改其他 AI 工具的规则文件。
- 临时配置文件放在项目外，用完删除。
- 与用户沟通使用配置中的沟通语言；还没有配置时，用用户正在使用的语言。
- commit 先经用户同意；不 push。
