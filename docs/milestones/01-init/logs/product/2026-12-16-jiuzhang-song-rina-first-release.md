# 首版需求细化

- 角色：产品
- 人员：Rina
- 里程碑：01-init

## 2026-12-16 19:59 整理首版产品草案

- 分支：master
- 状态：已完成｜首版需求草案含 R01 至 R09 的验收口径和三份流程明细｜共享草稿、版本命名、接入库和交付内容待评审｜产品与用户确认后交设计

### 过程

根据用户选择确定前后端分离、私有部署、管理员建号、成员共享全部项目、在线多库搜索和手动发布。所有成员均可发布并记录发布人，开发者仅下载版本 ZIP 自行部署。按两次交付梳理编码稳定性、并发变更、断网和失败处理，区分确认范围与建议方案。本步只编写产品文档，里程碑索引与入口由开发后续维护。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/product/在线图标库.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:04 确认项目内图标分组

- 分支：master
- 状态：已完成｜R10 已记录可选分组与项目统一发布的验收口径｜单个图标可归属的分组数量待确认｜产品继续逐项确认

### 过程

用户选择 B，将图标分组纳入首版，移除原先暂缓分组的表述。未分组图标也随项目发布。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:08 确认单个图标的分组归属

- 分支：master
- 状态：已完成｜R10 已明确每个图标最多属于一个分组｜删除分组时如何处理组内图标待确认｜产品继续逐项确认

### 过程

用户选择 A。补充跨组移动和取消归组的验收口径，保留未分组和项目统一发布规则。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:09 确认删除分组时保留图标

- 分支：master
- 状态：已完成｜R10 已记录删除分组时自动移至「未分组」的规则｜草稿归属待确认｜产品继续逐项确认

### 过程

用户选择 A。删除分组后保留全部图标，项目图标总数、Class 和 Unicode 均不变。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:12 确认团队共享草稿

- 分支：master
- 状态：已完成｜R08 已明确多人保存、统一发布的验收条件｜版本编号方式待确认｜产品继续逐项确认

### 过程

用户选择 A。每个项目共用一份草稿。移除草稿归属待评审项，补充两名成员分别保存改动、由一人统一发布的场景。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:18 确认自动生成的版本号可手动修改

- 分支：master
- 状态：已完成｜R11 已记录版本号自动递增、手动修改与交付一致性的验收口径｜自定义版本号后如何递增待确认｜产品继续逐项确认

### 过程

用户选择 D。同步更新发布确认流程和手动修改版本号的示例，将自定义编号对下次默认值的影响单列为待评审项。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:21 确认自定义版本号后的递增方式

- 分支：master
- 状态：已完成｜R11 已记录沿用上次版本号递增和无法识别时按发布次数编号的验收条件｜发布说明待确认｜产品继续逐项确认

### 过程

用户选择 B。移除原先按发布次数优先编号的建议，补充两种格式的示例及取消、失败时的处理。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:34 确认自动生成变更明细和选填更新说明

- 分支：master
- 状态：已完成｜R12 已明确变更明细与更新说明分开展示，说明留空也可发布｜版本 ZIP 是否包含独立 SVG 待确认｜产品继续逐项确认

### 过程

用户选择 D。补充首次发布、后续更新和历史版本查看的验收场景。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:39 确认版本 ZIP 默认包含独立 SVG

- 分支：master
- 状态：已完成｜R09 已明确每个版本默认提供独立 SVG，历史包保留当时的图标｜首版多色图标范围待确认｜产品继续逐项确认

### 过程

用户选择 B。移除独立 SVG 导出的待评审项，补充本地与在线图标在替换、删除前后的版本下载验收场景。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:41 确认保留多色 SVG 并支持单色转换

- 分支：master
- 状态：已完成｜R13 已覆盖保留原图、单色转换与版本交付｜未转换的多色图标如何发布待确认｜产品继续逐项确认

### 过程

用户选择 C。删除原先拒绝多色图标的导入限制，补充单色效果预览、取消或失败时保留原图，以及字体与独立 SVG 分别验收的要求。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:43 确认未转换的多色图标仅导出 SVG

- 分支：master
- 状态：已完成｜R04 与 R14 已明确仅导出 SVG 时的引用变化和发布条件｜仅 SVG 图标的编码分配时机待确认｜产品继续逐项确认

### 过程

用户选择 A。补充混合发布和全部图标仅提供 SVG 时的验收场景，明确版本预览、字体文件、示例与清单的内容。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:44 确认按需分配 Unicode

- 分支：master
- 状态：已完成｜R15 已明确首次用于字体才分配编码及恢复时沿用原编码｜第三方图标库范围待确认｜产品继续逐项确认

### 过程

用户选择 B。同步更新编码分配、保留和同名重新导入规则，补充图标切换用途后恢复原编码的示例。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:45 确认可扩展的图标源管理

- 分支：master
- 状态：已完成｜R16 已明确预置和自定义图标源的管理权限、启停行为及验收条件｜自定义来源接入方式待确认｜产品继续逐项确认

### 过程

用户选择 C。补充管理员添加、校验和启停来源的流程，以及来源停用后已导入图标与历史版本的保留规则。预置库名单仍待评估。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/在线图标库.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:46 确认在线与本地图标库接入方式

- 分支：master
- 状态：已完成｜R17 已覆盖 URL 接入、JSON 和 ZIP 文件导入及内网使用｜默认搜索范围待确认｜产品继续逐项确认

### 过程

用户选择 C。区分管理员添加共享图库和成员向项目添加图标两种操作，补充外网不可用和文件校验失败的验收条件。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/在线图标库.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:47 确认管理员设置默认搜索范围

- 分支：master
- 状态：已完成｜R18 已覆盖团队默认范围、成员自行切换和来源停用后的处理｜首版预置图标库名单待确认｜产品继续逐项确认

### 过程

用户选择 C。区分已启用来源和默认搜索范围，补充两名成员独立选择来源，以及停用唯一选中来源后不自动扩大搜索范围的验收条件。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/在线图标库.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:48 确认通过 Iconify 接入图标集

- 分支：master
- 状态：已完成｜R05 已明确按图标集启停、跨集搜索和来源追溯｜Iconify 图标集的获取方式待确认｜产品继续逐项确认

### 过程

用户选择 C。将首版预置库方案更新为通过 Iconify 接入，由管理员选择图标集。保留自定义 URL 与本地文件导入，列明接入前待验证事项。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/在线图标库.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:50 确认 Iconify 默认在线获取并支持按需同步

- 分支：master
- 状态：已完成｜R19 已明确管理员按图标集同步到部署服务器及断网验收条件｜本地副本更新方式待确认｜产品继续逐项确认

### 过程

用户选择 C。区分启用图标集与同步到本地，补充离线搜索、首次同步中断及更新失败时的验收场景。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/在线图标库.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:51 确认本地图标集的更新方式

- 分支：master
- 状态：已完成｜R20 已明确手动更新、按图标集定时同步和失败时保留旧副本｜停用项目的处理方式待确认｜产品继续逐项确认

### 过程

用户选择 C。更新范围限定为已同步的 Iconify 图标集。补充独立设置更新频率、关闭定时同步后仍可手动更新，以及同步中断时继续使用旧副本的验收条件。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/在线图标库.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:52 确认项目归档、恢复和永久删除

- 分支：master
- 状态：已完成｜R21、R22 已明确归档后的只读范围、恢复结果及仅管理员可永久删除项目｜归档和恢复权限待确认｜产品继续逐项确认

### 过程

用户选择 C。移除首版暂缓永久删除项目的建议，区分永久删除项目和单独删除版本，补充归档期间的草稿与下载规则。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:54 确认归档与恢复权限

- 分支：master
- 状态：已完成｜R21 已明确项目创建者和管理员的归档、恢复权限｜永久删除是否必须先归档待确认｜产品继续逐项确认

### 过程

用户选择 B。明确创建者只能归档和恢复自己创建的项目，管理员可管理全部项目。其他成员保留查看和下载权限。将暂缓范围限定为按项目自定义成员权限。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:55 确认永久删除前必须归档

- 分支：master
- 状态：已完成｜R22 已明确先归档及管理员输入项目名称二次确认的要求｜首版范围待用户确认｜产品确认后向设计交接

### 过程

用户选择 A。补充项目名称为空、名称不匹配、确认期间项目已恢复及取消删除时不清除数据的验收条件。版本交付说明同步引用 R22。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 20:59 确认 V1.0 分里程碑交付

- 分支：master
- 状态：已完成｜产品交付计划建议分五个里程碑，已核对 R01 至 R22 归属及文档链接｜评审新增建议尚待确认｜产品先确认备份与恢复范围

### 过程

用户选择 C。保留首版全部需求，各里程碑分别开发、测试、验收，全部完成后正式发布。明确跨里程碑验收依赖和待确认事项。此次仅编写产品计划，未开设后续里程碑或切换角色。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:02 确认单项目和整站备份与恢复

- 分支：master
- 状态：已完成｜R23、R24 纳入首版，已核对 24 项需求归属及文档链接｜单项目备份权限待确认｜产品继续逐项确认

### 过程

用户选择 C。区分发布 ZIP、单项目备份和整站备份，明确解除归档与备份恢复的区别。建议 M3 交付单项目备份，M4 补验图标来源，M5 交付整站备份。移除暂缓项目备份的旧建议。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/备份与恢复.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:03 确认单项目备份导出权限

- 分支：master
- 状态：已完成｜R23 已限定项目创建者和管理员可导出备份｜单项目备份导入权限待确认｜产品继续逐项确认

### 过程

用户选择 B。补充创建者和发布人为不同成员时的验收场景，保留全体成员下载已发布 ZIP 的权限。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/备份与恢复.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:04 确认单项目备份导入权限

- 分支：master
- 状态：已完成｜R23 已明确新建、覆盖及指定创建者的权限｜覆盖已有项目时如何保留历史版本和编码待确认｜产品继续逐项确认

### 过程

用户选择 C。区分普通成员导入新项目与管理员覆盖已有项目，补充同名项目、指定创建者和取消覆盖的验收场景。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/备份与恢复.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:05 确认自动备份后完整覆盖项目

- 分支：master
- 状态：已完成｜R23 已明确覆盖前自动备份、失败停止和恢复原项目的验收条件｜旧备份未记录的已用编码如何处理待确认｜产品继续逐项确认

### 过程

用户选择 C。同步更新覆盖流程与历史版本规则，补充从旧备份覆盖后找回原草稿及历史包的场景，区分恢复备份和单独回滚版本。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/备份与恢复.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:06 确认覆盖项目后保留历史编码

- 分支：master
- 状态：已完成｜R23 与 R15 的编码保留规则已对齐｜整站恢复到已有部署的处理方式待确认｜产品继续逐项确认

### 过程

用户选择 B。发布历史按备份还原，编码占用记录合并保留。补充旧备份覆盖后分配 E021、再次用自动备份恢复后分配 E022 的验收示例。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/备份与恢复.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:10 确认整站恢复前自动备份

- 分支：master
- 状态：已完成｜R24 与 M5 已覆盖已有部署先备份再完整覆盖的流程｜图标显示名称待确认｜产品继续逐项确认

### 过程

用户选择 B。补充整站覆盖前提示、备份失败停止、恢复中断及使用自动备份找回原站的验收条件。沿用同一项目已用编码不复用的规则。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/备份与恢复.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:12 确认图标英文标识、显示名称和关键词

- 分支：master
- 状态：已完成｜R04 和 R06 已明确英文标识唯一性、显示名称与多关键词检索规则｜中文文件名的标识生成方式待确认｜产品继续逐项确认

### 过程

用户选择 C。区分英文标识和可重复的显示名称，补充本地及在线导入、版本检索和备份恢复场景。仅改显示名称或关键词不影响代码引用。同步 M1 搜索验收条件。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/product/在线图标库.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/product/备份与恢复.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:13 确认中文文件名的英文标识生成方式

- 分支：master
- 状态：已完成｜R04 已明确本地词典优先、未命中时使用拼音｜图形重复检测待确认｜产品继续逐项确认

### 过程

用户选择 D。补充中文显示名称预填、离线生成、手动修改和批量导入时英文标识冲突的验收示例。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:16 确认相同图形检测

- 分支：master
- 状态：已完成｜R04 已区分相同图形提示与英文标识冲突｜批量操作范围待确认｜产品继续逐项确认

### 过程

用户选择 B。相同图形可跳过或继续导入，不提示相似图形。补充项目内及同批次重复场景，安排 M2 验证本地上传，M4 补验跨库导入。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:19 确认首版图标批量操作范围

- 分支：master
- 状态：已完成｜R25 已明确六项常用批量操作｜批量下载 SVG 的来源范围待确认｜产品继续逐项确认

### 过程

用户选择 B。区分按需下载 SVG 和正式版本 ZIP。M2 验证批量操作，M3 和 M4 分别补验版本交付与第三方来源声明。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:20 确认批量下载 SVG 的来源

- 分支：master
- 状态：已完成｜R25 支持从共享草稿或指定已发布版本选图下载｜单个图标的尺寸与对齐调整待确认｜产品继续逐项确认

### 过程

用户选择 C。明确首次发布前即可下载草稿 SVG，下载时标明草稿或版本号。补充草稿替换和删除图标后从历史版本取回原图的验收场景。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:22 确认单个图标调整能力

- 分支：master
- 状态：已完成｜R26 已纳入单个图标调整、实时字体预览与恢复默认｜SVG 导出时是否应用调整待确认｜产品继续逐项确认

### 过程

用户选择 C。区分浏览缩放与图形调整，补充保存、取消、恢复默认、发布和备份恢复的验收条件。M2 验证调整及预览，M3 核对发布字体和恢复后的草稿。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/product/备份与恢复.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:23 确认 SVG 下载效果

- 分支：master
- 状态：已完成｜R09、R25、R26 已明确默认应用调整并可下载原始 SVG｜字体输出格式是否可配置待确认｜产品继续逐项确认

### 过程

用户选择 C。版本 ZIP 保留发布时的调整效果，成员可从草稿或指定版本选图下载原图。补充草稿替换图形和项目备份恢复后按历史版本取图的验收条件。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/product/备份与恢复.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:25 确认字体输出格式并汇总剩余评审事项

- 分支：master
- 状态：已完成｜R07 已明确项目级格式选择与 CSS 引用规则｜第 37 至 49 题待集中确认｜产品收到答复后统一更新首版范围

### 过程

用户选择 B。新项目默认全选 WOFF2、WOFF、TTF。补充仅勾选 WOFF2、保留历史格式及全为「仅 SVG」的发布场景。按用户要求将余下功能取舍和已有建议集中列入交付计划，待确认的方案与已确认范围分开记录。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`

## 2026-12-16 21:30 确认首版范围并交接设计

- 分支：master
- 状态：已完成｜第 37 至 49 题全部选择 B，26 项产品需求及五个里程碑的验收条件已核对｜M4 接入前仍需验证 Iconify 能力和各图标集分发条件｜用户同意切换角色后由设计从 M1 开始

### 过程

用户确认全部 B。将第 37、38 题写入 R07，第 39 至 42 题分别落实到 R04、R12、R08 和 R21，第 43、44 题写入 R02，第 45、46 题写入 R04，第 47、48 题分别写入 R15 和 R25。按第 49 题确认 M1 至 M5 的交付顺序，补充备份恢复后的历史标识、修改记录和个人资料保留要求。

已核对 6 份产品文档的表格、36 个相对链接和 13 项选择。26 项需求各有一个主要交付里程碑，跨阶段验证单独列出。交接物为需求文档、产品明细和首版交付计划中的 M1 场景清单。本次仅完成产品文档检查，未进行视觉设计、开发或功能验收。

### 改动文件

- `docs/milestones/01-init/需求文档.md`
- `docs/milestones/01-init/product/图标导入与更新.md`
- `docs/milestones/01-init/product/草稿与版本发布.md`
- `docs/milestones/01-init/product/备份与恢复.md`
- `docs/milestones/01-init/product/首版交付计划.md`
- `docs/milestones/01-init/logs/product/2026-12-16-jiuzhang-song-rina-first-release.md`
