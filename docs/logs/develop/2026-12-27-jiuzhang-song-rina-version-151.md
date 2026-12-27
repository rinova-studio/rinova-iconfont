# 1.5.1 修复版

- 开发 · Rina · master · 2026-12-27 10:38 · 无进行中里程碑。Jove 指定修复验证后升版并按主干与附注标签发布。沿用现有界面，跳过产品与设计。
- 修复通过归档、隔离构建和 ARM64 Docker 构建后，同步 8 份 package.json、docker/Dockerfile、packages/shared/src/{index,about}.ts、CHANGELOG.md、docs 下 README、架构设计、接口契约、部署与离线运行、develop 下数据模型与存储及核心引擎设计。更新服务端 about 单测，保留历史版本分类断言。
- 升版后归档与关于相关单测 4 文件 15 项通过。隔离副本 pnpm typecheck 和 pnpm build 通过。核对编译后的版本、默认选择、修复条目、历史顺序、镜像标签和 8 个包版本。git diff --check 通过。Fastify 弃用及前端分块提示仍在。
- 发布前需从升版提交重新取实际归档并验证 Docker 构建。仅发布到已授权的公开 master 与 v1.5.1 附注标签。未执行 E2E、amd64 构建、实际部署或离线制包。
