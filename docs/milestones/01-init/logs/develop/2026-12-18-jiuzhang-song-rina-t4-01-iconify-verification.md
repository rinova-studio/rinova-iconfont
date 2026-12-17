# T4-01 Iconify 接入与分发许可前置验证

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T4-01
- 跳过环节：产品、设计（前置技术验证与文档记录，无需求与界面变化）

## 2026-12-18 01:24 完成 Iconify API、同步体量与分发许可核对

- 分支：master
- 状态：已完成｜核对 `api.iconify.design` 目录、集合详情、跨集搜索、按需/批量图标接口及 `@iconify-json` 包体量；核对 Lucide/Tabler/Heroicons/MDI 的许可元数据与链接可达；验证全量同步采用集合清单 + 每批 200 个 `icons=` 拉取；写出验证报告并更新决策记录待验证事项结论｜待办：T4-02 按报告建立来源表/FTS5；T4-03 实现目录与自定义源校验；T5-01 按分批拉取实现双版本原子同步｜下一负责人：开发（T4-02）或按并行计划推进

### 过程

- 目录与元数据：`GET /collections` 返回 289 个集合（约 118 KB），含 `name/total/author/license/license_url/samples/height/category/tags/palette`；核对 Lucide（2198，ISC）、Tabler（6991，MIT）、Heroicons（1288，MIT）、MDI（7447，Apache-2.0），许可链接均 HTTP 200。
- 集合详情：`GET /collection?prefix=<prefix>` 返回 `prefix/total/title/uncategorized/hidden/aliases`（部分含 `categories`、`suffixes`）；记录 Lucide/Tabler/Heroicons/MDI 的字段与体量。
- 搜索接口：`GET /search?query=search&limit=5` 返回图标 ID、总数与 `collections` 元数据；`prefixes=lucide` 与 `prefixes=lucide,tabler` 过滤有效，可作为跨源代理与隐私出站实现依据。
- 图标获取：`GET /{prefix}.json` 不带 `icons` 返回 404；`GET /{prefix}.json?icons=...` 返回 `prefix/lastModified/width/height/icons[].body`；按 200 个/批拉取 Lucide 前 1000 个共 5 次请求约 297,772 字节（4.87s）；核对 `@iconify-json/*` 包体量（Lucide 0.69 MB、Tabler 2.30 MB、Heroicons 0.60 MB、MDI 2.95 MB）并确认其 `icons.json` 不含许可 `info` 字段，许可元数据应以 `/collections` 为准。
- 文档：新增 `docs/milestones/01-init/develop/Iconify接入与分发许可验证.md`，在 `决策记录.md` 待验证事项追加完成结论。
- 开发检查：本任务仅做在线接口核对与文档记录，无代码/构建改动；验证脚本仅在内存中解析响应，未引入依赖或修改运行代码。

### 改动文件

- `docs/milestones/01-init/develop/Iconify接入与分发许可验证.md`
- `docs/milestones/01-init/决策记录.md`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t4-01-iconify-verification.md`
