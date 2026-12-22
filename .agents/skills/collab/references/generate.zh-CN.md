# 生成规则

> English: [generate.md](generate.md)。两份内容等价，修改时同步。

本文件说明「协作配置」如何变成目标项目的 AGENTS.md 和协议细则。原则是**按配置裁剪**：只生成选中的角色和配置项需要的内容，产物里不留条件判断，AI 读到的每一行都适用于本项目。

`scripts/collab.py` 实现了这些规则；只要有 Python 3.8+ 就用它。本文件是它的规格说明，也是没有 Python 时手工生成的步骤。

协议版本：**3.4.0**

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
| `.collab/settings.json` | — | — | 首次安装、迁移或升级配置版本时 |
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

除第十二节升级备份外，安装器**只生成上表中的文件**，不创建 `README.md`、需求文档等项目文档，也不建空目录；这些由各角色在实际工作中按需创建。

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

`<!-- # ... -->` 是写给安装器的说明，生成时删除。状态块里不放条件块。

代码块（` ``` `）里的条件块和占位符同样要处理，目录树和日志模板依赖这一点。

## 四、占位符

选中任一研发预设角色时启用 `engineering`。非空列表 `role_specs`、`routes`、`modules` 分别启用 `has.specs`、`has.routes`、`has.modules`，逐行加表格边界生成 `{{specs.rows}}`、`{{routes.rows}}`、`{{modules.rows}}`。`{{module.list}}` 用分号拼接模块对应表。`{{next.test}}` 为测试后继或用户。

`{{键}}` 替换为配置值，键名同 `options.zh-CN.md`，例如 `{{doc.root}}`、`{{test.unit_cmd}}`。另有以下派生值，取值随模板语言变化：

| 占位符 | zh-CN | en |
| --- | --- | --- |
| `{{version}}` | 协议版本 | 同左 |
| `{{sha}}` | 生成块的内容哈希（见第七节） | 同左 |
| `{{config_sha}}` | 规范化配置的摘要（见第七节） | 同左 |
| `{{source}}` | collab 的获取地址：`https://github.com/rinova-studio/rinova-skills`；设置了 `vendor` 时为 `<vendor>collab/ · ` 加上这个地址 | 同左 |
| `{{lang.doc}}` | 简体中文 | `en` 时为 `English`；其他语言照配置写 |

| `{{roles.list}}` | 选中的角色按链路顺序用「、」连接，角色名：产品、设计、开发、测试 | 用 `, ` 连接，角色名：PM、Designer、Developer、Tester |
| `{{roles.chain}}` | 选中的角色用 ` → ` 连接；只有一个时就是它本身 | 同左 |
| `{{roles.infer}}` | 只列选中的角色，用「；」连接：写需求 → 产品；界面或交互设计 → 设计；改代码、写单测 → 开发；执行测试、写 E2E、出报告 → 测试 | 用 `; ` 连接：writing requirements → PM; UI or interaction design → Designer; changing code or writing unit tests → Developer; running tests, writing E2E or test reports → Tester |
| `{{next.product}}` / `{{next.design}}` / `{{next.develop}}` | 链路中该角色的下一位；没有下一位时为「用户」 | 下一位角色名前加 `the`，例如 `the Designer`；没有下一位时为 `the user` |
| `{{owner.readme}}` | 选了开发时为「开发」，否则为链路中的第一个角色 | 同左（用英文角色名） |
| `{{roles.dirs}}` | 选中角色的日志目录，用「、」连接，例如「`develop`（开发）、`test`（测试）」 | 用 `, ` 连接，例如 `` `develop` (Developer), `test` (Tester) `` |
| `{{doc.base}}` | 项目级：`` `{{doc.root}}` ``；模块级：`` `<模块>/{{doc.module_dir}}/` ``；两者：「`{{doc.root}}`（项目层）或 `<模块>/{{doc.module_dir}}/`（模块层）」 | 项目级、模块级同左（`<模块>` 写作 `<module>`）；两者：`` `{{doc.root}}` (project level) or `<module>/{{doc.module_dir}}/` (module level) `` |
| `{{link.X}}` | 从当前文件指向细则 X 的相对路径，X 用 zh-CN 细则名，例如 AGENTS.md 中的 `{{link.日志与提交}}` 是 `docs/agents/日志与提交.md` | X 用 en 细则名，例如 `{{link.logs-and-commits}}` 是 `docs/agents/logs-and-commits.md` |

日志目录名固定为 `product`、`design`、`develop`、`test`，不随语言变化。

命令和路径类配置值存原文，不带反引号，反引号由模板加；描述类配置值（`*_location`、`test.e2e_tool`、`doc.module_map`）可以自带 Markdown 格式。

空值在 zh-CN 模板里渲染为「无」，在 en 模板里渲染为 `none`。状态块之外，凡是因此出现 `` `无` `` 或 `` `none` `` 的行都整行删除，所以没设置的命令或路径会带走它所在的整行或整个表格行。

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
- 配置独立保存为 JSON。

## 七、标记、哈希与状态块

AGENTS.md 由三部分组成，顺序固定：

1. 生成块，从 `<!-- collab:generated <版本> sha=<哈希> BEGIN… -->` 到 `<!-- collab:generated END -->`：生成的规则正文。
2. `<!-- collab:state BEGIN… -->` … `<!-- collab:state END -->` 仅保存摘要及待清理目录。
3. 「项目补充」（en 为 Project notes）：项目自己维护，安装器不改动。

分别替换两个块，保留之前、之间、之后的用户内容。标记必须成对、同源、唯一且先生成块后状态块。残缺、交叠、混用或重复时停止，禁止强制覆盖。

`agents_dir` 下每个生成文件的第一行是文档语言的生成标记：

- zh-CN：`<!-- 由 collab {{version}} 生成（sha=<哈希>）。要改规则，请改项目配置后让 AI 用 collab 重新生成，不要手改本文件。collab：{{source}} -->`
- en：`<!-- Generated by collab {{version}} (sha=<hash>). To change the rules, edit project settings and ask the AI to regenerate with collab. Do not edit this file by hand. collab: {{source}} -->`

`<哈希>` 是所覆盖文本（UTF-8）的 SHA-256 的前 12 位十六进制：AGENTS.md 覆盖 BEGIN 行之后到 `<!-- collab:generated END -->` 之前的全部内容；协议细则覆盖第一行之后的全部内容。哈希对不上，说明文件被手改过。手工生成又没法算哈希时写 `sha=none`，这类文件按「未校验」处理。

配置起始标记在 `BEGIN` 后加 ` config_sha=<摘要>`。补齐默认值并规范化全部配置，按键排序，序列化为紧凑 JSON（UTF-8，保留非 ASCII 字符，分隔符为 `,` 和 `:`，无尾换行）。取 SHA-256 前 12 位十六进制。手工无法计算时写 `config_sha=none`。翻译及 `stamp` 保留该值。所有语言的 `check` 都重算并比对，缺失、无效或不一致时提示重新生成。

在 `config_sha` 后追加 ` source_sha=<摘要>`。先生成本配置选中的所有文件（仅 AGENTS.md 和协议细则，含原始标记、摘要与哈希，不含此字段、用户补充、待清理记录和译文）。以相对路径为键、完整渲染文本为值，按上述 JSON 和哈希规则计算。手工无法计算时写 `source_sha=none`。翻译和 `stamp` 保留原值。所有语言的 `check` 都对照当前渲染结果，缺失或不符时即使版本相同也提示重新生成。

配置唯一来源为 `.collab/settings.json`。首次安装用 JSON 草稿，后续直接修改此文件。只有迁移时才读取旧 `collab:config` 中唯一的 YAML，保留显式值。先预览，再校验全部产物。双源或手改冲突时停止，`--force` 也不能越过双源保护。

**迁移中断**。写完细则后，先原子写入临时记录 `.collab/.migration.json`，再依次发布配置和 AGENTS.md。记录只含版本和项目身份（解析后的路径、设备及 inode）、旧入口、目标入口、序列化 JSON 的 SHA-256 摘要，不含配置或执行指令。校验成功后移除记录。

重启后 `check` 会报告未完成记录，`stamp` 停止。先用 `generate --dry-run` 预览。生成器重算目标产物，核对项目、入口、细则和配置是否符合中断状态。若旧入口完整，仅在 JSON 不存在或逐字节匹配时续做已记录的迁移。若已发布新入口，核实入口和 JSON 后清除记录。发现不符则保留原状。不能只凭配置相同推断迁移来源。无法使用生成器时，遇到中断或双源须停下人工核对。

旧版写空的 `test.kind` 读作 `none`，重新生成时明确写回 `none`。

## 八、生成步骤

`collab.py generate` 按以下步骤执行；手工生成时照做：

1. 按第七节读取配置。配置或已有生成块来自更新版本的 collab 时拒绝执行。缺少的配置项用默认值补齐并报告。校验：每个键都认识、每个值都合法；必填项不为空；至少一个角色；模块级或两者时有模块对应表；启用测试时有开发或测试；启用单元测试时有单元测试位置；启用 E2E 时有 E2E 位置和工具。协议和副本目标使用项目内相对路径，不经过符号链接。
2. **渲染**第二节中条件成立的每个产物：
   1. 计算条件块，保留为真的分支，删除所有 `@if` / `@else` / `@end` 和 `<!-- # -->` 注释；
   2. 按第五节映射模板文件名，展开链接时只映射文件名；
   3. 展开其余占位符，按第四节删除空值行；
   4. 整理：有序列表重新编号，合并连续空行。按设计留空、供使用者填写的节和表格保留，例如日志模板的「过程」、测试报告的「缺陷」表；
   5. 加上生成标记和哈希（第七节）。
3. **组装 AGENTS.md**：替换生成块和状态块，其余内容保留。没有标记的 AGENTS.md，按用户的决定放进「项目补充」（并入）或整体替换（覆盖）。
4. **保护手改**：哈希对不上的文件，以及产物路径上不是 collab 生成的文件，只有经用户同意（`--force`）才覆盖；不同意就什么都不写。
5. **过期文件**。在 `agents_dir`、旧入口链接的目录和待清理目录中，只识别带 Collab 页首标记且相对路径符合第二节中英文清单的细则，包含本项目的 `templates/`。列出不再生成的文件和已停用的 Collab shim。用 `--dry-run --prune` 展示删除计划，经同意后才删除。未获准使用 `--force` 时保留手改文件。在状态块末尾用 `<!-- collab:pending ["旧目录/"] -->` 记录仍待清理的旧目录，省略空列表。
   - **项目边界**。自顶向下遍历，遇到自带 `.collab/`、`AGENTS.md`、`.git` 文件或目录的子项目就跳过整棵子树。直接记录的旧路径也要检查祖先目录。预览、生成、`check` 和 `stamp` 共用边界。显式指定跨项目写入或重算摘要时拒绝执行，强制覆盖也不能越界。
   - **发布与回滚**。预检待改文件、待删文件和父目录的权限，迁移和清理预览也执行预检。在目标同目录写临时文件，刷新缓冲、同步文件后原子替换，保留已有权限和项目补充。重试时只清除与目标匹配且内容为预期产物字节前缀的临时文件。捕获异常时一起回滚写入和删除，恢复缺失的父目录、文件和权限，报告未恢复的路径。
   - **清理中断**。删除前先将旧目录写入入口的 `collab:pending`，核实删除完成后才清除相应记录。进程被强制终止后，`check` 会报告剩余过期文件。重新预览，重试已获授权的清理，再执行 `check`。本机制支持进程中断恢复，不承诺断电恢复。
6. **shim**：列出的 shim 不存在就新建。已有的文件不改，请用户自己加上 `@AGENTS.md`。
7. **副本**：先校验 `<vendor>collab/.collab-files.json`，其中相对文件路径对应完整 SHA-256，清单本身、Python 缓存与 .DS_Store 除外。保留原始字节摘要。比较清单和安装包时，仅对不含 NUL 或孤立 CR 的 UTF-8 .md 和 .py 文件，允许将统一的 LF 与 CRLF 整体互转后精确匹配摘要。清单缺失、无效或文件增删改均报告冲突，经同意可用 `--replace-vendor` 仅替换已识别的 collab 副本并备份旧目录，其他冲突仍阻止写入。`--force` 覆盖全部冲突。禁止源和目标嵌套，运行副本自身时跳过复制。先在同一文件系统准备新副本和清单，移走旧目录后切换，失败时恢复。拒绝用旧版本替换新版副本。即使使用 `--force` 也不能替换其他 Skill、无法识别的目录或共享源码仓库。从外部运行 `check` 时还对比当前 Skill 的文件摘要（排除维护脚本 `verify.py`），同版本内容不同也报告。
8. 文档语言为「其他」时**翻译**，然后重新计算哈希。

## 九、自检

`collab.py` 渲染后会检查以下各项，`collab.py check` 会在已安装的项目上再查一遍。手工生成时逐条检查： 写入前还要检查包含用户内容和待清理目录记录的最终文件。超限时说明原因，不裁剪用户内容。

- [ ] 生成的文件里没有残留的 `{{`、`@if`、`@else`、`@end`、`<!-- #`。
- [ ] `AGENTS.md` 不超过 **8 KB**，每份协议细则不超过 **12 KB**。AGENTS.md 超了，就把解释性内容移到细则里，AGENTS.md 只保留硬约束和路由。
- [ ] AGENTS.md 和协议细则里的相对链接都能打开。
- [ ] 没选的角色在产物里没有职责、写入范围、流程步骤或交接行。
- [ ] 关闭的配置项（里程碑、单元测试、E2E、注释规范）没有留下规则。
- [ ] 所有生成文件是同一种语言（代码标识和配置值除外），没有另一套模板的措辞。
- [ ] 生成文本里的命令和路径与状态块一致。

无论默认角色数量，均按接力模式生成交接约束，以覆盖单次任务增减角色。工作流程列明只读默认权限、临时交接和复核边界，开发检查逐行展开。

模块目录须为不重复的项目相对路径。会审人不可重复或包含发起角色，所有端点必须已启用。迁移后回读入口及设置，通过后才切换共享副本。

## 十、探测与只读提示

1. `probe` 和 `draft --project` 按目录合并清单。检查 package.json 的 dependencies、devDependencies、peerDependencies 和 optionalDependencies，识别 Vue 等框架的简单主版本、TypeScript、Vite、Element Plus 和带作用域的包。保留原包名，不推断归属。栈摘要最多列八个直接作用域依赖，证据保留完整列表。结合 packageManager 与同目录锁文件，只有管理器明确且一致时才根据 scripts 名列出候选命令。只报告可识别的首个工具，绝不执行脚本。生成和迁移不读这些建议。
2. 仅当旧 YAML 指定非标准副本路径时，要求 `--migrate-vendor none` 或 `--migrate-vendor shared`，分别写入 null 或 `.agents/skills/`。不选择时退出 2，强制覆盖无效。旧目录保持原样。体检旧项目提示迁移并返回 1。
3. 生成预览、生成与体检均检查入口中托管块以外的文字、直接链接的本地 Markdown、细则目录下的项目补充（最多 256 KiB，跳过符号链接和生成文件）。按行提示旧配置块引用和可能的检查分层。例如项目检查为 `pnpm typecheck`，自检为 `pnpm typecheck:changed`。忽略围栏代码与已移除说明。提示带路径和行号，不改原文，不影响退出码。仍需人工核对复杂命令和跨行描述。
4. 共享副本的清单有效且内容与待安装包逐文件一致时，跳过复制，保留清单与文件修改时间。

## 十一、用户决策

在 AGENTS.md 的开工步骤之前无条件保留协议核心的用户决策规则，覆盖所有场景、角色与预设。不得按工具、角色数或接力模式裁剪，不保证特定界面。该规则只规定如何处理已有决策点。`ask` 仍需用户同意才切换角色，`auto` 在没有阻塞或待决事项时照常自动交接，单角色不增加交接或确认。翻译时保留相同约束。

## 十二、升级已有项目文档

3.3.0 支持从两个发布批次的 3.2.0 及更早版本直接升级。若此前只更新了协议，可选完整迁移补齐遗漏的文档。保留 3.2 的历史说明、已有复核字段及原备份。没有待适配文档时跳过备份选择。

选择完整迁移且从旧 YAML 或早于 3.3.0 的入口升级时，在发布迁移记录和入口前执行一次。普通生成不重写项目文档。检查根 README、文档根及启用的模块文档目录内的 UTF-8 Markdown（每份最多 256 KiB）。跳过协议目录、其他项目、符号链接、示例及模板目录。排除围栏、缩进代码、引用、注释和前置元数据。超限或无法解码时报告人工复核。

- 在标准现行说明与明确进行中的里程碑任务里，把明确要求编辑或查看 AGENTS.md 协作配置的指引改到 .collab/settings.json。测试用例的报告字段补充复核者及独立证据。项目专有视觉要求留给人工判断。
- 日志、决策、历史或状态不明的里程碑保留原文。对旧配置、强制视觉稿或独立验收说法，追加带原始行号的 Collab 3.3 说明。不要把同一 AI 切换角色当作独立复核。
- 对旧测试报告逐轮将同会话标为同会话自检，保留限定语、结论和覆盖范围。复核者及独立证据标为待核实。已有复核字段或模式不明时保留并提示复核。识别规则见 scripts/document_upgrade.py，手工处理仅限明确匹配的文字。
- 预览输出逐文件差异和 review 行号，不写入。应用前按原始字节 SHA-256 备份至 .collab/backups/docs-3.3/<摘要>/<相对路径>.bak。复用相同备份，发现内容冲突则停止。备份和文档写入纳入生成回滚。中断后按原升级流程重试，跳过已标注的记录。

`update.py` 和 `collab.py generate` 共用以下选项。只升级协议用 `--documents protocol`，不传备份参数。完整迁移用 `--documents full`，另选 `--document-backups keep` 或 `--document-backups discard`。命令行不弹窗，省略参数时默认完整迁移并保留备份。取消时不执行写入。预览和执行使用相同的选项，仅切换 `--apply` 或 `--dry-run`。先检查两份脚本的 `--help`，旧安装器不支持时从已核实且支持选项的候选目录运行。

仅在从早于 3.3.0 的版本升级时适配文档。选 protocol 后，同版本再次生成不会补做迁移。完整预览列出受影响数量、差异及各备份保留、复用或验证后移除的计划。无适配文件时跳过备份选择。discard 仍先写入备份，回读文档和备份并检查协议与内置副本。验证失败回滚，成功后只移除本次创建且身份和内容未变的文档备份。保留已有同路径备份、其他备份和中断后遗留的备份。清理失败时报告路径，禁止批量删除。需要翻译和 stamp 的项目须保留备份。

## 十三、设计角色判断

仅启用 `role.design` 时生成设计判断和交接要求。用户可直接发起，启用产品时也可由产品交接。结合方向、既有规范、授权、风险和返工成本选择直接推进或澄清。探索按需进行，方向选择和交付验收分开处理。明确要求人工审核时，即使自动接力也要等待批准。未要求时不引入额外审批。项目决定方案数量、预览形式、文档与审核人。演示流程仅为示例，不新增选项、不持久化偏好，不改变写入范围、会审和角色切换规则。
