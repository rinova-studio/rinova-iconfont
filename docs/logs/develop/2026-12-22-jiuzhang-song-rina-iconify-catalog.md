# 外部图标库在线目录

- 角色：开发
- 人员：Rina
- 里程碑：无
- 跳过 产品 / 设计：Jove 已明确入口和交互，沿用现有控件，独立 HTML 由另一线程负责。

## 2026-12-22 04:57 接入 Iconify 目录

- 分支：5ac5fa2（独立工作区），同步至原项目 master
- 状态：待验证｜原项目 pnpm typecheck、pnpm build 通过，5173 返回新版组件和筛选模块｜未执行测试、未实际启用图库｜测试角色验证目录搜索、启用后选择、离线和失败重试

### 过程

按需加载完整在线目录，按名称或前缀筛选，复用现有启用接口，刷新并选中目标库。切库时丢弃旧检索响应，保留自定义导入。构建提示前端主包超过 500 kB。

### 改动文件

- apps/web/src/components/workbench/InlineCreatorView.vue
- apps/web/src/components/workbench/iconify-catalog.ts
- apps/web/src/components/workbench/iconify-catalog.test.ts
- docs/logs/develop/2026-12-22-jiuzhang-song-rina-iconify-catalog.md
