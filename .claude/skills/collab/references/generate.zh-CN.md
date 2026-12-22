# 生成规则

> English: [generate.md](generate.md)。两份内容等价，修改时同步。

本文件说明「协作配置」如何变成目标项目的 AGENTS.md 和协议细则。原则是**按配置裁剪**：只生成选中的角色和配置项需要的内容，产物里不留条件判断，AI 读到的每一行都适用于本项目。

`scripts/collab.py` 实现了这些规则；只要有 Python 3.8+ 就用它。本文件是它的规格说明，也是没有 Python 时手工生成的步骤。

协议版本：**3.0.1**

## 一、选用哪套模板

内置两套模板 `templates/zh-CN/` 和 `templates/en/`，文件一一对应，条件块结构完全相同，只有文字不同。

| 文档语言 `lang.doc` | 模板 | 文件名 |
| --- | --- | --- |
| `zh-CN` | `zh-CN` | 按 `lang.filename`：中文（`zh`，默认）或英文（`en`，按第五节映射） |
| `en` | `en` | 英文 |
| 其他语言 | `en`，生成后把正文翻译成该语言 | 英文 |

下文的模板路径都相对于选中的那套模板，写作 `<locale>/`。

## 二、产物清单

| 产物 | zh-CN 模板 | en 模板 | 生成条件 |
| --- | --- | --- | --- |
| `<项目根>/AGENTS.md` | `AGENTS.template.md` | `AGENTS.template.md` | 总是 |
| 角色与分工 | `agents-docs/角色与分工.md` | `agents-docs/roles.md` | 总是 |
| 文档结构 | `agents-docs/文档结构.md` | `agents-docs/doc-structure.md` | 总是 |
| 工作流程 | `agents-docs/工作流程.md` | `agents-docs/workflow.md` | 总是 |
| 日志与提交 | `agents-docs/日志与提交.md` | `agents-docs/logs-and-commits.md` | 总是 |
| 里程碑 | `agents-docs/里程碑.md` | `agents-docs/milestones.md` | `milestones` |
| 测试 | `agents-docs/测试.md` | `agents-docs/testing.md` | `test.any \|\| role.test` |
| 注释 | `agents-docs/注释.md` | `agents-docs/comments.md` | `comments.jsdoc` |
| 日志模板 | `agents-docs/templates/日志模板.md` | `agents-docs/templates/log.md` | 总是 |
| README 模板 | `agents-docs/templates/README模板.md` | `agents-docs/templates/readme.md` | 总是 |
| 里程碑 README 模板 | `agents-docs/templates/里程碑README模板.md` | `agents-docs/templates/milestone-readme.md` | `milestones` |
| 测试报告模板 | `agents-docs/templates/测试报告模板.md` | `agents-docs/templates/test-report.md` | `role.test` |
| shim | — | — | `shims` 中列出、且还不存在的文件 |
| collab 副本 | — | — | 设置了 `vendor`：`<vendor>collab/` |

`agents-docs/` 下的文件生成到 `<agents_dir>/`，保持相对路径。shim 的内容是一行标记注释加一行 `@AGENTS.md`。collab 副本是本 skill 目录去掉 `scripts/verify.py`。

安装器**只生成上表中的文件**，不创建 `README.md`、需求文档等项目文档，也不建空目录；这些由各角色在实际工作中按需创建。

## 三、条件块

模板用 HTML 注释表达条件，可以嵌套，也可以写在一行之内：

```markdown
<!-- @if role.test && test.unit -->
有测试角色且启用单元测试时才保留
<!-- @else -->
否则保留这里
<!-- @end -->
```

运算符：`!`（非）、`&&`（与）、`||`（或），可以用括号。

| 条件 | 何时为真 |
| --- | --- |
| `role.product` / `role.design` / `role.develop` / `role.test` | 选了产品 / 设计 / 开发 / 测试 |
| `roles.multi` | 选了不止一个角色 |
| `relay.auto` | `relay` 为 `auto` |
| `scope.project` / `scope.module` / `scope.both` | `doc.scope` 恰好是 project / module / both |
| `has.module` | `doc.scope` 是 module 或 both |
| `milestones` | 启用里程碑 |
| `test.unit` / `test.e2e` | 启用单元测试 / E2E |
| `test.any` | `test.kind` 不是 `none` |
| `test.self_check` | 选了开发和测试、启用单元测试，配置了单测命令且 `test.dev_self_check` 为 true |
| `log.step` / `log.merge` | 日志粒度为 `step` / `merge` |
| `git.commit` | `git.commit` 为 `auto` |
| `git.ai_attribution` | 已开启 AI 提交署名，仅在 `git.commit` 条件内使用 |
| `comments.jsdoc` / `comments.file` | 注释规范是 JSDoc / 项目内的规范文件 |
| `filename.en` | 生成的文件名用英文（en 模板总为真；zh-CN 模板在 `lang.filename` 为 `en` 时为真） |
| `has.coding_rules` | 设置了 `project.coding_rules` |
| `has.exclude` | 设置了 `test.exclude` |
| `has.checks` | `check.lint`、`check.type`、`check.build` 至少设置了一个 |
| `has.unit_cmd` / `has.e2e_cmd` | 设置了 `test.unit_cmd` / `test.e2e_cmd` |

`<!-- # ... -->` 是写给安装器的说明，生成时删除。配置块里不放条件块。

代码块（` ``` `）里的条件块和占位符同样要处理，目录树和日志模板依赖这一点。

## 四、占位符

`{{键}}` 替换为配置值，键名同 `options.zh-CN.md`，例如 `{{doc.root}}`、`{{test.unit_cmd}}`。另有以下派生值，取值随模板语言变化：

| 占位符 | zh-CN | en |
| --- | --- | --- |
| `{{version}}` | 协议版本 | 同左 |
| `{{sha}}` | 生成块的内容哈希（见第七节） | 同左 |
| `{{config_sha}}` | 规范化配置的摘要（见第七节） | 同左 |
| `{{source}}` | collab 的获取地址：`https://github.com/jove-rina/rinova-skills`；设置了 `vendor` 时为 `<vendor>collab/ · ` 加上这个地址 | 同左 |
| `{{lang.doc}}` | 简体中文 | `en` 时为 `English`；其他语言照配置写 |
| `{{y:KEY}}` | KEY 的值按 YAML 写法输出（见第七节）；只用于配置块 | 同左 |
| `{{roles.list}}` | 选中的角色按链路顺序用「、」连接，角色名：产品、设计、开发、测试 | 用 `, ` 连接，角色名：PM、Designer、Developer、Tester |
| `{{roles.chain}}` | 选中的角色用 ` → ` 连接；只有一个时就是它本身 | 同左 |
| `{{roles.infer}}` | 只列选中的角色，用「；」连接：写需求 → 产品；出视觉稿 → 设计；改代码、写单测 → 开发；执行测试、写 E2E、出报告 → 测试 | 用 `; ` 连接：writing requirements → PM; producing mockups → Designer; changing code or writing unit tests → Developer; running tests, writing E2E or test reports → Tester |
| `{{next.product}}` / `{{next.design}}` / `{{next.develop}}` | 链路中该角色的下一位；没有下一位时为「用户」 | 下一位角色名前加 `the`，例如 `the Designer`；没有下一位时为 `the user` |
| `{{owner.readme}}` | 选了开发时为「开发」，否则为链路中的第一个角色 | 同左（用英文角色名） |
| `{{roles.dirs}}` | 选中角色的日志目录，用「、」连接，例如「`develop`（开发）、`test`（测试）」 | 用 `, ` 连接，例如 `` `develop` (Developer), `test` (Tester) `` |
| `{{doc.base}}` | 项目级：`` `{{doc.root}}` ``；模块级：`` `<模块>/{{doc.module_dir}}/` ``；两者：「`{{doc.root}}`（项目层）或 `<模块>/{{doc.module_dir}}/`（模块层）」 | 项目级、模块级同左（`<模块>` 写作 `<module>`）；两者：`` `{{doc.root}}` (project level) or `<module>/{{doc.module_dir}}/` (module level) `` |
| `{{link.X}}` | 从当前文件指向细则 X 的相对路径，X 用 zh-CN 细则名，例如 AGENTS.md 中的 `{{link.日志与提交}}` 是 `docs/agents/日志与提交.md` | X 用 en 细则名，例如 `{{link.logs-and-commits}}` 是 `docs/agents/logs-and-commits.md` |

日志目录名固定为 `product`、`design`、`develop`、`test`，不随语言变化。

命令和路径类配置值存原文，不带反引号，反引号由模板加；描述类配置值（`*_location`、`test.e2e_tool`、`doc.module_map`）可以自带 Markdown 格式。

空值在 zh-CN 模板里渲染为「无」，在 en 模板里渲染为 `none`。配置块之外，凡是因此出现 `` `无` `` 或 `` `none` `` 的行都整行删除，所以没设置的命令或路径会带走它所在的整行或整个表格行。

## 五、文件名映射

仅在中文模板使用英文文件名时，按下表映射模板中的文件名和链接目标。输出路径取英文模板的相对文件名。用户配置、目录前缀和项目补充保持原文。

| 中文 | 英文 |
| --- | --- |
| 需求文档.md | requirements.md |
| 设计规范.md | design-spec.md |
| 接口契约.md | api-contract.md |
| 架构设计.md | architecture.md |
| 测试用例.md | test-cases.md |
| 开发任务.md | tasks.md |
| 决策记录.md | decisions.md |
| 测试报告.md | test-report.md |
| 角色与分工.md | roles.md |
| 文档结构.md | doc-structure.md |
| 工作流程.md | workflow.md |
| 日志与提交.md | logs-and-commits.md |
| 里程碑.md | milestones.md |
| 测试.md | testing.md |
| 注释.md | comments.md |
| 日志模板.md | log.md |
| README模板.md | readme.md |
| 里程碑README模板.md | milestone-readme.md |
| 测试报告模板.md | test-report.md |

先替换长的：`README模板.md` 是 `里程碑README模板.md` 的一部分，必须先替换后者。

入口文档固定叫 `README.md`，文件夹名固定用英文。en 模板里的项目文档名就是右列。

## 六、语言

- `lang.doc` 决定用哪套模板（第一节）。其他语言用 en 模板生成后翻译成该语言；结构、规则、代码标识、文件名和标记注释保持不变。翻译后执行 `collab.py stamp`，让哈希与译文一致。
- `lang.comm` 写成 AGENTS.md 的第一条指令。
- 配置块在所有语言下都用同样的英文键和取值，只有注释跟随模板语言。

## 七、标记、哈希与配置块

AGENTS.md 由三部分组成，顺序固定：

1. 生成块，从 `<!-- collab:generated <版本> sha=<哈希> BEGIN… -->` 到 `<!-- collab:generated END -->`：生成的规则正文。
2. 配置块，从 `<!-- collab:config BEGIN… -->` 到 `<!-- collab:config END -->`：一个标题、一句说明，以及 ` ```yaml ` 代码块里的配置。
3. 「项目补充」（en 为 Project notes）：项目自己维护，安装器不改动。

分别替换两个块，保留之前、之间、之后的用户内容。标记必须成对、同源、唯一且先生成块后配置块。残缺、交叠、混用或重复时停止，禁止强制覆盖。

`agents_dir` 下每个生成文件的第一行是文档语言的生成标记：

- zh-CN：`<!-- 由 collab {{version}} 生成（sha=<哈希>）。要改规则，请改 AGENTS.md 的「协作配置」后让 AI 用 collab 重新生成，不要手改本文件。collab：{{source}} -->`
- en：`<!-- Generated by collab {{version}} (sha=<hash>). To change the rules, edit "Collaboration config" in AGENTS.md and ask the AI to regenerate with collab. Do not edit this file by hand. collab: {{source}} -->`

`<哈希>` 是所覆盖文本（UTF-8）的 SHA-256 的前 12 位十六进制：AGENTS.md 覆盖 BEGIN 行之后到 `<!-- collab:generated END -->` 之前的全部内容；协议细则覆盖第一行之后的全部内容。哈希对不上，说明文件被手改过。手工生成又没法算哈希时写 `sha=none`，这类文件按「未校验」处理。

配置起始标记在 `BEGIN` 后加 ` config_sha=<摘要>`。补齐默认值并规范化全部配置，按键排序，序列化为紧凑 JSON（UTF-8，保留非 ASCII 字符，分隔符为 `,` 和 `:`，无尾换行）。取 SHA-256 前 12 位十六进制。手工无法计算时写 `config_sha=none`。翻译及 `stamp` 保留该值。所有语言的 `check` 都重算并比对，缺失、无效或不一致时提示重新生成。

在 `config_sha` 后追加 ` source_sha=<摘要>`。先生成本配置选中的所有文件（仅 AGENTS.md 和协议细则，含原始标记、配置与哈希，不含此字段、用户补充、待清理记录和译文）。以相对路径为键、完整渲染文本为值，按上述 JSON 和哈希规则计算。手工无法计算时写 `source_sha=none`。翻译和 `stamp` 保留原值。所有语言的 `check` 都对照当前渲染结果，缺失或不符时即使版本相同也提示重新生成。

配置值按 YAML 写法输出：空值在冒号后什么都不写；布尔值写 `true` / `false`；`doc.module_map` 每项写成一行 `- item`；其他列表写成 `[a, b]`；字符串以 YAML 指示符开头、包含 `: ` 或 ` #`、或者可能被读成布尔值、空值、数字时，用双引号括起来。

旧版写空的 `test.kind` 读作 `none`，重新生成时明确写回 `none`。

## 八、生成步骤

`collab.py generate` 按以下步骤执行；手工生成时照做：

1. **读取配置**：有 `--config` 就读那个文件，否则读 AGENTS.md 的配置块。配置或已有生成块来自更新版本的 collab 时拒绝执行。缺少的配置项用默认值补齐并报告。校验：每个键都认识、每个值都合法；必填项不为空；至少一个角色；模块级或两者时有模块对应表；启用测试时有开发或测试；启用单元测试时有单元测试位置；启用 E2E 时有 E2E 位置和工具。协议和副本目标使用项目内相对路径，不经过符号链接。
2. **渲染**第二节中条件成立的每个产物：
   1. 计算条件块，保留为真的分支，删除所有 `@if` / `@else` / `@end` 和 `<!-- # -->` 注释；
   2. 按第五节映射模板文件名，展开链接时只映射文件名；
   3. 展开其余占位符，按第四节删除空值行；
   4. 整理：有序列表重新编号，合并连续空行。按设计留空、供使用者填写的节和表格保留，例如日志模板的「过程」、测试报告的「缺陷」表；
   5. 加上生成标记和哈希（第七节）。
3. **组装 AGENTS.md**：替换生成块和配置块，其余内容保留。没有标记的 AGENTS.md，按用户的决定放进「项目补充」（并入）或整体替换（覆盖）。
4. **保护手改**：哈希对不上的文件，以及产物路径上不是 collab 生成的文件，只有经用户同意（`--force`）才覆盖；不同意就什么都不写。
5. **过期文件**：`agents_dir` 和旧生成块链接到的目录里、新配置不再产出的生成文件，以及 `shims` 里已经去掉的 collab shim。列给用户，经同意（`--prune`）后才删除。在配置块末尾、YAML 之外用 `<!-- collab:pending ["旧目录/"] -->` 保存仍有过期细则的旧目录。生成与体检都扫描这些目录。清理后移除空记录，保留仍有手改文件的记录。
6. **shim**：列出的 shim 不存在就新建。已有的文件不改，请用户自己加上 `@AGENTS.md`。
7. **副本**：先校验 `<vendor>collab/.collab-files.json`，其中相对文件路径对应完整 SHA-256，清单本身、Python 缓存与 .DS_Store 除外。清单缺失、无效或文件增删改均报告冲突，经同意可用 `--replace-vendor` 仅替换已识别的 collab 副本并备份旧目录，其他冲突仍阻止写入。`--force` 覆盖全部冲突。禁止源和目标嵌套，运行副本自身时跳过复制。先在同一文件系统准备新副本和清单，移走旧目录后切换，失败时恢复。拒绝用旧版本替换新版副本。即使使用 `--force` 也不能替换其他 Skill、无法识别的目录或共享源码仓库。从外部运行 `check` 时还对比当前 Skill 的文件摘要（排除维护脚本 `verify.py`），同版本内容不同也报告。
8. 文档语言为「其他」时**翻译**，然后重新计算哈希。

## 九、自检

`collab.py` 渲染后会检查以下各项，`collab.py check` 会在已安装的项目上再查一遍。手工生成时逐条检查： 写入前还要检查包含用户内容和待清理目录记录的最终文件。超限时说明原因，不裁剪用户内容。

- [ ] 生成的文件里没有残留的 `{{`、`@if`、`@else`、`@end`、`<!-- #`。
- [ ] `AGENTS.md` 不超过 **8 KB**，每份协议细则不超过 **12 KB**。AGENTS.md 超了，就把解释性内容移到细则里，AGENTS.md 只保留硬约束和路由。
- [ ] AGENTS.md 和协议细则里的相对链接都能打开。
- [ ] 没选的角色在产物里没有职责、写入范围、流程步骤或交接行。
- [ ] 关闭的配置项（里程碑、单元测试、E2E、注释规范）没有留下规则。
- [ ] 所有生成文件是同一种语言（代码标识和配置值除外），没有另一套模板的措辞。
- [ ] 生成文本里的命令和路径与配置块一致。
