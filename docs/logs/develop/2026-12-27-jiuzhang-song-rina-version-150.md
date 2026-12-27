# 1.5.0 版本与关于页

- 开发 · Rina · master · 2026-12-27 09:24 · 无进行中里程碑。
- Jove 指定版本和更新日志，沿用现有展示，跳过产品与设计。核对 v1.1.0 以来提交，更新 8 份 package.json、docker/Dockerfile、packages/shared/src/{index,about}.ts、CHANGELOG.md、docs 下 README、架构设计、接口契约、develop 的数据模型与存储及核心引擎设计，补充服务端 about 单测。
- 版本记录暂用本地改版日期，正式发布时核对日期。安装示例保留现有正式标签。未打标签、发布或推送。
- pnpm 首次触发自动安装中止，关闭运行前依赖自动检查后使用现有依赖。pnpm typecheck、pnpm build、共享包、服务端与前端 store 的 about 增量单测（3 文件 14 项）通过。核对构建产物、8 个版本号、默认选择、历史顺序和 11 条日志与 CHANGELOG 一致，git diff --check 通过。
- 未进行浏览器验收。测试需同步 test/e2e/m6.spec.ts 中固定的旧当前版本与日期并回归版本选择、已读和提醒。
