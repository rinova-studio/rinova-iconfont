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
