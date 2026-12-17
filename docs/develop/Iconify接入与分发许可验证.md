# Iconify 接入与分发许可验证

- 角色：开发
- 日期：2026-12-18
- 关联：T4-01（R05、R16–R20）
- 验证环境：本地 Node.js 22/24 环境直连 `https://api.iconify.design` 与 `https://cdn.jsdelivr.net/npm/@iconify-json/*`（验证用 User-Agent `rinova-iconfont-dev-verify/1.0`，未携带业务数据）。

## 1. 结论摘要

- Iconify 公共 API 可满足 Rinova Iconfont 的图标集目录浏览、按集启停、跨集搜索、按需获取 SVG 与来源许可追溯需求，无需依赖业务专属服务。
- 图标集目录与许可元数据完整：`GET /collections` 返回 289 个集合，每个集合包含 `name`、`total`、`author{name,url}`、`license{title,spdx,url}`、`samples`、`height`、`category`、`tags`、`palette` 等字段；Lucide、Tabler、Heroicons、MDI 的 `license.url` 均可访问（HTTP 200）。
- 已核对四个常用集合的许可证与分发条件：Lucide 为 ISC，Tabler 与 Heroicons 为 MIT，MDI 为 Apache-2.0；均允许私有部署内使用、修改与再分发，要求在发行物中保留版权声明与许可证文本；平台应在 `icon_sources`/`source_meta` 保存作者、许可名称、SPDX、许可链接与来源集，并在发布 ZIP 与按需下载中通过 `THIRD_PARTY_LICENSES.txt` 保留声明。缺少许可或作者信息的集合禁止启用/入库。
- 在线搜索接口支持多集关键字搜索和按集过滤（`prefixes=lucide,tabler`），返回图标标识数组、总数、分页与 `collections` 元数据，可直接用于跨源并行检索代理。
- 全量集获取注意：`GET /{prefix}.json` 不带 `icons` 参数在当前 API 返回 `404`；实际应按 `GET /collection?prefix=<prefix>` 取图标名清单与分类/隐藏/别名，再以 `GET /{prefix}.json?icons=a,b,...` 分批获取图标 `body` 与尺寸；同步引擎按批（建议每批 200 个）拉取，单集数据量在数百 KB 至数 MB 范围内，适合本地双版本原子同步。`@iconify-json/*` NPM 包也可作为离线备份来源，但其 `icons.json` 不含 `info`/许可字段，许可信息仍应取自 `/collections` 或官方包元数据，不能单独依赖该 JSON。

## 2. 目录与集合元数据核对

### 2.1 `GET https://api.iconify.design/collections`

- 响应：HTTP 200，约 118,021 字节，289 个集合键（集合前缀），耗时约 1.46s。
- 单集合字段样例：

```json
{
  "name": "Lucide",
  "total": 2198,
  "author": { "name": "Lucide Contributors", "url": "https://github.com/lucide-icons/lucide" },
  "license": {
    "title": "ISC",
    "spdx": "ISC",
    "url": "https://github.com/lucide-icons/lucide/blob/main/LICENSE"
  },
  "samples": ["circle-check", "award", "house", "check", "mountain", "chevron-up"],
  "height": 24,
  "category": "UI 24px",
  "tags": ["Precise Shapes", "Has Padding", "Uses Stroke"],
  "palette": false
}
```

- 常用集合核对结果：

| 集合前缀 | 名称 | API 总数 | 许可证（SPDX） | 作者/组织 | 许可链接核对 |
| --- | --- | ---: | --- | --- | --- |
| `lucide` | Lucide | 2198 | ISC | Lucide Contributors | HTTP 200 |
| `tabler` | Tabler Icons | 6991 | MIT | Paweł Kuna | HTTP 200 |
| `heroicons` | HeroIcons | 1288 | MIT | Refactoring UI Inc | HTTP 200 |
| `mdi` | Material Design Icons | 7447 | Apache-2.0 | Pictogrammers | HTTP 200 |

- 所有核对集合均提供 `name`、`author.name`、`license.title/spdx/url`；实现时对缺少许可或作者字段的集合应报错并拒绝启用/同步，不允许静默导入。

### 2.2 `GET https://api.iconify.design/collection?prefix=<prefix>`

- 响应字段：`prefix`、`total`、`title`、`uncategorized`、`hidden`、`aliases`；含分类的集合另有 `categories`（如 MDI 有 61 个分类），部分集合含 `suffixes`（如 Heroicons）。
- 样例体量：Lucide 约 43,584 字节（`total=2198`、`uncategorized` 2198、`hidden` 94、`aliases` 251）；Tabler 约 124,895 字节（`total=6991`、`hidden` 50、`uncategorized` 6991）；Heroicons 约 28,577 字节；MDI 约 398,399 字节（`categories` 61、`uncategorized` 2059、`hidden` 191）。
- `hidden` 列表可用于搜索/展示过滤策略；`aliases` 映射提供别名指向的规范图标名（拉取全量时按规范名去重，别名可保留映射或展开为独立项）；同步时需覆盖 `uncategorized + categories` 的全部图标名并结合 `hidden` 处理。

## 3. 图标数据与整集 JSON 体量核对

### 3.1 按需/按批获取接口

- `GET https://api.iconify.design/lucide.json?icons=search,house`：HTTP 200，约 601 字节；返回结构：

```json
{
  "prefix": "lucide",
  "lastModified": 1797406061,
  "aliases": {},
  "width": 24,
  "height": 24,
  "icons": {
    "search": {
      "body": "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\">...</g>"
    }
  }
}
```

- 图标主体为 `body`（SVG 子节点），单图标可有自己的 `width`/`height`/`left`/`top`/`rotate`/`hFlip`/`vFlip` 等覆盖字段；组装完整 SVG 时需以 `viewBox="0 0 width height"` 与对应变换/尺寸生成，并经平台 `sanitizeSvg` 校验。
- 当前 API `GET /lucide.json`（不带 `icons` 参数）返回 HTTP 404（响应体 `404`）；全量同步不可依赖无参数整集端点，而应采用「集合清单 + 分批 `icons=` 拉取」。

### 3.2 分段拉取实测

- Lucide 1000 个图标按每批 200 个（5 次请求）：总计约 297,772 字节，单次约 0.86–1.17s，共约 4.87s；按此估算完整 Lucide（2198 个）约 0.65 MB，适合单实例同步并写入 `source_icons`/FTS5。
- 官方 `@iconify-json/*` NPM 包（`https://cdn.jsdelivr.net/npm/@iconify-json/<pkg>/icons.json`）实测：

| 包 | 文件大小 | `icons` 数 | `aliases` 数 | 顶层字段 |
| --- | ---: | ---: | ---: | --- |
| `@iconify-json/lucide` | 725,613 B（约 0.69 MB） | 2292 | 251 | `prefix`, `icons`, `aliases`, `lastModified`, `width`, `height` |
| `@iconify-json/tabler` | 2,416,129 B（约 2.30 MB） | 7041 | 194 | 同上 |
| `@iconify-json/heroicons` | 626,689 B（约 0.60 MB） | 1288 | 9 | 同上 |
| `@iconify-json/mdi` | 3,096,165 B（约 2.95 MB） | 7638 | 6363 | 同上 |

- 这些 `icons.json` 不含 `info`/`license` 字段，不能作为许可元数据来源；平台以 `/collections`（或集合元数据）保存作者/许可，并以 `/collection?prefix=` + `/{prefix}.json?icons=` 作为在线获取与离线同步的主路径。同步失败时保留旧 `active_snapshot_ver`，首次失败不标记 `local_synced`。

## 4. 跨集搜索接口核对

- `GET https://api.iconify.design/search?query=search&limit=5`：HTTP 200，约 4,671 字节，耗时约 0.59s；返回：

```json
{
  "icons": ["material-symbols:search", "tabler:search", "lucide:search", ...],
  "total": 32,
  "limit": 32,
  "start": 0,
  "collections": {
    "material-symbols": { "name": "Material Symbols", "author": {...}, "license": {...}, ... }
  }
}
```

- 按集过滤：`GET /search?query=search&prefixes=lucide&limit=10` 返回 23 个 Lucide 结果；`prefixes=lucide,tabler` 同时返回多集合结果并给出各集 `collections` 元数据。后端代理只传 `query`、`prefixes`、`limit`、`start`，不携带项目名、SVG、账号或 Cookie。
- 结果中的图标 ID 为 `prefix:icon-name`；集合前缀可由冒号前部分解析，用于回填 `source_meta.collectionName`、`originalId` 与 `license`。

## 5. 分发许可与平台落地要求

- **许可类型**：Lucide（ISC）、Tabler（MIT）、Heroicons（MIT）、MDI（Apache-2.0）；均允许在私有部署中使用、修改、组合和再分发，需保留原作者版权声明与许可证文本/链接；Apache-2.0 还需保留 NOTICE/专利与商标声明及变更说明（平台应在许可清单中给出原始来源链接与许可文本说明）。
- **来源可追溯**：`icon_sources` 与导入项目的 `sourceMeta` 至少保存 `sourceName/collectionName/originalId/author/license/licenseUrl/sourceUrl`；发布 ZIP 与批量/历史 SVG 下载的 `THIRD_PARTY_LICENSES.txt` 按实际使用集合汇总作者、许可与链接；离线同步失败/停用/更新不得改变已导入图标与历史版本中的来源记录。
- **启用与同步校验**：管理员启用/同步 Iconify 集合前必须确认元数据包含名称、作者与许可；缺少字段时拒绝并给出逐项原因。同步按集合双版本原子替换，更新失败保留旧副本；在线搜索外发须经前端首次告知并在服务端严格按 `requested ∩ enabled` 过滤。
- **实现建议（供 T4-02–T5-02）**：
  - `GET /collections` 结果缓存到内存/数据库供管理员目录检索；启用时只保存元数据，不自动下载图标；
  - 全量同步：`/collection?prefix=` 获取名称清单与分类/隐藏/别名，去重后按 200 个一批调用 `/{prefix}.json?icons=`；每批设置独立超时与重试，全部入库并核对数量后再切换 `active_snapshot_ver`；
  - 搜索代理：统一适配器返回 `sourceId/iconKey/svg/width/height/viewBox/sourceMeta`，本地 FTS5 与在线代理结果按来源隔离错误与加载态；
  - 所有外部获取的 SVG 必须进入 `sanitizeSvg` 统一安全管线，不接受外部 HTML/脚本内容。

## 6. 验收对应

- R05：可列出 Iconify 目录、按集启用/停用、跨集搜索并从两个集合分别导入同名图标与许可追溯；
- R16–R18：自定义来源、团队默认/个人搜索范围、隐私出站与单源失败降级可按本验证约束实现；
- R19–R20：同步接口可按集合清单 + 分批图标拉取实现全量离线副本、失败保留旧副本与独立定时更新。
