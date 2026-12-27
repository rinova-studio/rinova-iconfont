# 平台 Debug 模式开关
2026-12-27 16:38

- 角色：开发。人员：Rina。分支：master。里程碑：09-platform-debug。
- 跳过 产品 / 设计：Jove 已给出需求和交互，沿用平台管理分区与 RSwitch，验收条件见本期开发任务。
- 过程：核对第八期已归档，后台无平台配置分区。新增分区，使用 system_settings 独立键、管理员路由及 AI 状态读取。服务端按请求检查，客户端下次同步时清除已关闭的记录。未改运行日志。
- 文件：docs 下 README、接口契约、milestones 索引及本期 README、开发任务、本日志。共享 ai.ts，服务端 ai 下 catalog、service、routes，前端 api/ai、AdminView、AdminPlatformPanel、AiIconEditor、AiRightInspector、use-ai-request。单测范围见下。
- 检查结果：pnpm 初次尝试自动重装依赖因无终端中止。仅为检查设置 pnpm_config_verify_deps_before_run=false 沿用已有依赖，pnpm typecheck、pnpm build、git diff --check 通过。
- 自检结果：pnpm test 指定服务端 ai、catalog、chat、conversations、round-eight、sdk 和前端 use-ai-request 七个单测文件，291 例通过。覆盖缺省关闭、权限与输入、开关读回、强传标志、正常生成、撤销清理及启用后诊断。未跑 E2E。
- 待验证｜开发检查与增量单测通过｜界面、重启、旧站及跨用户场景待验｜交测试独立验证。
