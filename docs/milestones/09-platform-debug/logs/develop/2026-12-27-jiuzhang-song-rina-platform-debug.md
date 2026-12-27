# 平台 Debug 模式开关
2026-12-27 16:38

- 角色：开发。人员：Rina。分支：master。里程碑：09-platform-debug。
- 跳过 产品 / 设计：Jove 已给出需求和交互，沿用平台管理分区与 RSwitch，验收条件见本期开发任务。
- 过程：核对第八期已归档，后台无平台配置分区。新增分区，使用 system_settings 独立键、管理员路由及 AI 状态读取。服务端按请求检查，客户端下次同步时清除已关闭的记录。未改运行日志。
- 文件：docs 下 README、接口契约、milestones 索引及本期 README、开发任务、本日志。共享 ai.ts，服务端 ai 下 catalog、service、routes，前端 api/ai、AdminView、AdminPlatformPanel、AiIconEditor、AiRightInspector、use-ai-request。单测范围见下。
- 检查结果：pnpm 初次尝试自动重装依赖因无终端中止。仅为检查设置 pnpm_config_verify_deps_before_run=false 沿用已有依赖，pnpm typecheck、pnpm build、git diff --check 通过。
- 自检结果：pnpm test 指定服务端 ai、catalog、chat、conversations、round-eight、sdk 和前端 use-ai-request 七个单测文件，291 例通过。覆盖缺省关闭、权限与输入、开关读回、强传标志、正常生成、撤销清理及启用后诊断。未跑 E2E。
- 待验证｜开发检查与增量单测通过｜界面、重启、旧站及跨用户场景待验｜交测试独立验证。

## 2026-12-27 16:41 · 人工验收归档与 1.5.2 发布准备

- 开发 · Rina · master · 09-platform-debug。Jove 本地查看确认可用，授权人工归档、发布 master 与附注标签 v1.5.2。跳过 产品 / 设计：本步只归档并同步发布信息。
- 文件：README、CHANGELOG、8 份 package.json、docker/Dockerfile、packages/shared/src 下 index.ts 与 about.ts、docs 下 README、架构设计、接口契约、部署与离线运行、develop 下数据模型与存储和核心引擎设计、里程碑索引、本期 README 与开发日志。
- 检查与自检：沿用本机依赖，pnpm typecheck、pnpm build、git diff --check 通过。pnpm test 复跑上述 7 文件及服务端、前端和共享包 about 单测，10 文件 305 例通过。核对编译版本、更新记录顺序、镜像标签及各包版本一致。
- 已完成｜按 Jove 授权人工验收归档，无独立报告｜未跑 E2E、旧站迁移、重启及多端同步专项验证｜开发按发布提交核对归档并推送分支与标签，不部署。
