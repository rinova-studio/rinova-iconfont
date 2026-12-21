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

## 2026-12-22 05:10 启用前浏览与跨库比较

- 分支：4796404（独立工作区），同步至原项目 master
- 跳过 产品 / 设计：Jove 已明确批准在现有入口直接开发图库预览，沿用工作区控件，独立 AI 创作设计稿不在本次范围。
- 状态：待验证｜原项目 pnpm typecheck、pnpm build 通过，5173 返回最新组件、接口调用与分页常量，代理健康检查返回服务及数据库正常｜未执行任何测试，未操作真实启用，未验证联网预览效果｜测试角色验证在线预览、跨库搜索、启用衔接、离线、异常响应及窄屏布局

### 过程

目录每页六库，优先并排展示 Lucide、Element Plus、Ant Design，按同类名称和真实样例选择图形。整库分页按公开清单每页 24 枚，中文复用词典及拼音转换。跨库对比使用一次在线搜索的前 999 个命中，每库取至多四个名称。接口只读，服务端限制并发、合并重复请求并短期缓存，清洗 SVG 后以独立图片展示。选定图库后可带回查询词。构建时后端重载曾短暂返回 502，结束后恢复正常。前端主包体积超过 500 kB，构建有提醒。

### 改动文件

- packages/shared/src/sources.ts
- apps/server/src/modules/sources/admin-service.ts
- apps/server/src/modules/sources/admin-service.test.ts
- apps/server/src/modules/sources/iconify-preview.ts
- apps/server/src/modules/sources/routes.ts
- apps/web/src/api/sources.ts
- apps/web/src/components/workbench/InlineCreatorView.vue
- apps/web/src/components/workbench/IconifyCatalog.vue
- apps/web/src/components/workbench/iconify-catalog.ts
- apps/web/src/components/workbench/iconify-catalog.test.ts
- docs/接口契约.md
- docs/logs/develop/2026-12-22-jiuzhang-song-rina-iconify-catalog.md
