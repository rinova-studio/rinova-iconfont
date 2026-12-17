# T4-03 管理员图标源管理与自定义源接入校验

- 角色：开发
- 人员：Rina
- 里程碑：01-init
- 关联：T4-03（R05、R16、R17、R18）
- 跳过环节：产品、设计（沿用现有需求与设计，后端管理接口与接入校验实现，无需求与界面变化）

## 2026-12-18 01:43 实现管理员图标源管理接口、Iconify 目录启停与自定义 URL/JSON/ZIP 接入校验

- 分支：master
- 状态：已完成｜新增 `admin-service.ts`、`admin-routes.ts`、`custom-source.ts` 与 `packages/shared/src/source-admin-api.ts`；实现管理员来源列表、Iconify 目录浏览/启用、来源更新（启停/默认范围/改名）、自定义在线 URL 与本地 JSON/ZIP 校验入库；编写 3 个单元测试文件（未执行）；服务端与共享包 typecheck 通过｜待办：lead 在 `app.ts` 注册 `adminSourcesRoutes` 并在 `packages/shared/src/index.ts` 导出 `source-admin-api.ts` 后重建 shared；测试角色执行新增单测；T4-05 前端接入｜下一负责人：开发（lead 接线）或测试

### 过程

- 管理员来源服务（`apps/server/src/modules/sources/admin-service.ts`）：
  - `createAdminSourcesService({ orm, sqlite, config, apiBaseUrl?, timeoutMs?, fetchImpl?, zipLimits? })`，返回 `listAdminSources`、`getIconifyCatalog`、`enableIconifySource`、`updateSource`、`addCustomUrlSource`、`importLocalJsonSource`、`importLocalZipSource`。
  - `assertAdminActor(actor)`：仅 `role === 'admin'` 放行，否则 403 `FORBIDDEN`；`isAdminActor` 在 custom-source 导出供复用。
  - `listAdminSources()` 返回 `{ sources, teamDefaultSourceIds }`，`sources` 为全部来源（含停用），`teamDefaultSourceIds` 仅包含 `enabled && isDefaultScope` 的来源 ID，按 `code` 排序。
  - Iconify 目录：请求 `GET {apiBaseUrl|https://api.iconify.design}/collections`（干净 fetch：`credentials: 'omit'`、仅 `GET`、仅 `Accept` 与 `User-Agent` 头、整段响应（含正文读取）5s 超时）；`OFFLINE_MODE`（`config.offlineMode`）直接 503 `SOURCE_OFFLINE_UNAVAILABLE` 且不发请求；解析为 `{ [prefix]: metadata }`；结合 `icon_sources` 中 `kind='iconify'` 且 `code='iconify:<prefix>'` 的来源回填 `sourceId/enabled/localSynced/activeSnapshotVer`；每项追加 `missingFields`（`collectIconifyMetadataIssues`）与 `canEnable`；按 prefix `localeCompare` 排序，支持 `q` 对 prefix 与 name 大小写不敏感包含过滤；返回 `{ query, total, items }`（`total` 为过滤后数量）。
  - `enableIconifySource(prefix)`：校验前缀（`^[a-z0-9][a-z0-9_-]*$`，非法 400 `SOURCE_INVALID_METADATA` + `details.missingFields=['prefix']`）；拉取目录；不存在 404 `SOURCE_NOT_FOUND`；缺 `name`/`author.name`/`license.title` 400 `SOURCE_INVALID_METADATA` + `details.missingFields`；通过 `upsertIconifySource(orm, { prefix, metadata, enabled: true })` 创建/启用，仅写元数据与启用态，不下载图标、不改动 `localSynced`/`activeSnapshotVer`/`iconCount`；重复调用幂等（同 ID、保留已有本地副本状态）。
  - `updateSource(id, input)`：不存在 404 `SOURCE_NOT_FOUND`；名称 trim 非空且 ≤ 80（否则 400 `SOURCE_INVALID_METADATA`）；`isDefaultScope=true` 要求最终 `enabled=true`，否则 400 `SOURCE_DISABLED`；`enabled=false` 时自动将 `isDefaultScope` 置为 false（即使原为 true）；停用仅改 `enabled`，不删除 `source_icons`、不清空 `localSynced`/`activeSnapshotVer`/`iconCount`，已导入项目的图标不受影响；允许 `{ enabled: true, isDefaultScope: true }` 同时生效；返回更新后 `IconSourceItem`。不做来源删除（产品仅启停）。
- 自定义来源校验与入库（`apps/server/src/modules/sources/custom-source.ts`）：
  - 新增错误码常量 `SOURCE_ADMIN_ERROR_CODES`（原有 `SOURCE_ERROR_CODES` 基础上新增 `SOURCE_OFFLINE_UNAVAILABLE`、`SOURCE_UPLOAD_TOO_LARGE`、`SOURCE_ARCHIVE_UNSAFE`、`SOURCE_ARCHIVE_INVALID`、`SOURCE_ICON_INVALID`）。
  - 出站 `fetchExternalResource`/`fetchExternalText`：`GET` + `credentials: 'omit'` + 仅 `Accept`/`User-Agent`；超时覆盖连接与响应正文读取；超时 504 `SOURCE_TIMEOUT`，网络/非 2xx 502 `SOURCE_UNAVAILABLE`（details 含 `url`/`status`），响应超限或非 JSON 502 `SOURCE_INVALID_RESPONSE`。
  - **自定义在线 URL**（`createCustomUrlSource`，`POST /api/admin/sources/custom-url`）：
    - `normalizeBaseUrl`：仅允许 http/https、禁止 URL 内账号密码、去除 query/hash 与尾部斜杠（保留子路径）。
    - `OFFLINE_MODE` 直接 503 `SOURCE_OFFLINE_UNAVAILABLE`，不发任何请求。
    - 请求 `GET <baseUrl>/manifest.json`；要求 JSON 对象；必填 `name`、`author`、`license`、`searchEndpoint`、`iconEndpoint`（`author`/`license` 兼容字符串或对象 `{name}` / `{title|spdx|name,url}`）；可选 `licenseUrl`、`homepageUrl`（必须 http/https）、`sampleQuery`、`sampleIcon`。缺项 400 `SOURCE_INVALID_METADATA` + `details.missingFields`；非法可选 URL/端点 400 `SOURCE_INVALID_METADATA` + `details.issues`。
    - endpoint 基于 `<baseUrl>/` 解析为绝对 http/https URL（允许同源相对路径与绝对地址），保留 `{key}` 占位（`%7Bkey%7D` 还原）。
    - 样例抽检：`GET <searchEndpoint>?query=<sampleQuery||'search'>&limit=1&start=0`，接受数组或 `{ icons: [...] }` / `{ items: [...] }`（元素为字符串或含 `key`/`id`/`name` 的对象）；取首个 key（回退 `manifest.sampleIcon`），无可用 key 400 `SOURCE_ICON_NOT_FOUND`；`GET <iconEndpoint>`（含 `{key}` 替换，否则追加 `?key=`），兼容 JSON `{svg|body,width?,height?,viewBox?}` 与 raw SVG；组装后经 `sanitizeSvg`，失败 400 `SOURCE_ICON_INVALID`（details `{iconKey,svgCode,reason,stage}`）。
    - 全部通过后写库：`kind='custom_url'`、`code='custom-url:<ulid>'`、`config={ baseUrl, searchEndpoint, iconEndpoint }`（绝对端点）、`name/author/license/licenseUrl/homepageUrl`、`enabled=true`、`isDefaultScope=false`、`localSynced=false`、`activeSnapshotVer=0`、`iconCount=0`。
  - **本地 JSON**（`parseLocalJsonSource` / `createLocalJsonSource`）：
    - 兼容标准 Iconify JSON（顶层 `prefix`、`icons` 对象、`info.name`/`info.author`/`info.license`，`author`/`license` 支持字符串或对象；`width`/`height`/`viewBox` 与 `aliases` 兼容——别名解析到父图标 body 并展开为独立图标，支持多级与环检测；`body`/`svg` 字段、`icon.width/height` 覆盖）与 Rinova 扩展清单 JSON（顶层 `{ name, author, license, licenseUrl?, homepageUrl?, icons: [{ key, name?/displayName?, body?/svg?, width?, height?, viewBox?, tags?, category? }] }`）。
    - 缺 `name`/`author`/`license`/`prefix`（Iconify 格式）/`icons`（非数组或空）400 `SOURCE_INVALID_METADATA` + `details.missingFields`；图标条目缺 `key`/`body|svg`、重复 key 等 400 `SOURCE_INVALID_METADATA` + `details.issues`（消息含图标 key/序号）；JSON 解析失败或顶层非对象 400 `SOURCE_INVALID_CONFIG`；图标数上限 20000。
    - 每个图标：body 片段包裹 `<svg xmlns viewBox width height>`，已有 `<svg>` 原样；经 `sanitizeSvg` 净化；任一失败 400 `SOURCE_ICON_INVALID`（消息含图标 key 与原因、details `{iconKey,reason,svgCode,stage}`）并拒绝整个导入。
    - 全量校验通过后在单个 `IMMEDIATE` 事务内创建 `kind='local_json'`、`code='local-json:<ulid>'`、`enabled=true`、`localSynced=true`、`activeSnapshotVer=1`、`iconCount=N`、`config.format='rinova-json' | 'iconify-json'`（后者含 `prefix`）的来源与全部 `source_icons`（`snapshot_ver=1`、`icon_key`、`display_name`、`tags_text`（数组以空格连接）、`category`、`svg_body`（完整净化后 SVG）、`width`/`height`（净化结果取整）、`view_box`，每 200 行分批插入）；FTS5 由触发器自动同步；任何失败整体回滚、不留来源或图标。
  - **本地 ZIP**（`parseLocalZipSource` / `createLocalZipSource`）：
    - 输入大小受 `config.maxUploadMb` 限制（超限 413 `SOURCE_UPLOAD_TOO_LARGE`）；默认阈值 `DEFAULT_CUSTOM_ZIP_LIMITS`：条目数 5000、单文件解压前/后 16 MiB、总解压体积 128 MiB、`manifest.json` 1 MiB，支持 `zipLimits` 覆盖（测试用）。`fflate.unzipSync` 先以 filter 检查元数据（不解压内容），再仅提取 `manifest.json` 与被引用的 SVG。
    - Zip Slip 防护：拒绝空路径/NUL、绝对路径（`/` 或盘符）、含 `..`/`.`/空段的路径、反斜杠规范化为 `/` 后越界或重复的条目路径（安全的反斜杠相对路径规范化后允许）；违例 400 `SOURCE_ARCHIVE_UNSAFE`（details 含 `entry`）；损坏或非 ZIP 400 `SOURCE_ARCHIVE_INVALID`。
    - 要求根目录 `manifest.json`（缺失 400 `SOURCE_ARCHIVE_INVALID` + `details.missingFiles`）；JSON 解析失败/非对象 400 `SOURCE_ARCHIVE_INVALID`；清单规范 `{ name, author, license, licenseUrl?, homepageUrl?, icons: [{ key, file, displayName?, width?, height?, viewBox?, tags?, category? }] }`，元信息缺失 400 `SOURCE_INVALID_METADATA`，图标条目缺 `key`/`file` 或非 `.svg` 400 `SOURCE_INVALID_METADATA` + `details.issues`，清单内不安全路径 400 `SOURCE_ARCHIVE_UNSAFE`。
    - 逐一核对引用文件存在（缺失 400 `SOURCE_ARCHIVE_INVALID`，消息与 `details.missingFiles` 精确列出文件名），读取 UTF-8 文本（允许 body 片段按清单尺寸包裹）并经 `sanitizeSvg`；危险 SVG 400 `SOURCE_ICON_INVALID`（details `{iconKey,file,svgCode,reason}`）。
    - 全部通过后同事务创建 `kind='local_zip'`、`code='local-zip:<ulid>'`、`enabled=true`、`localSynced=true`、`activeSnapshotVer=1`、`iconCount=N`、`config.format='rinova-zip'` 及 `source_icons`；任一失败不写库、不影响既有来源与图标。
  - 失败响应约定：自定义源校验失败不写库；`details` 中带 `stage`（`manifest`/`search`/`icon`/`parse`/`sanitize`/`archive`）、`missingFields`、`issues`、`iconKey`、`file`、`missingFiles` 等便于前端定位。
- 管理端路由（`apps/server/src/modules/sources/admin-routes.ts`）：
  - 独立插件 `adminSourcesRoutes(app, { adminService, config: Pick<AppConfig,'maxUploadMb'> })`；每个 handler 先 `requireAuthUser` 再 `assertAdminActor`（纵深防御；全局 `/api/admin/*` 守卫已拦截普通成员 403）。
  - `GET /api/admin/sources` → 200 `{ sources: AdminSourcesResponse['sources'], teamDefaultSourceIds }`。
  - `GET /api/admin/sources/iconify/catalog?q=` → 200 `AdminIconifyCatalogResponse`（`{ query, total, items: AdminIconifyCatalogItem[] }`，item 追加 `missingFields`、`canEnable`）。
  - `POST /api/admin/sources/iconify/:prefix/enable`（无 body）→ 200 `{ source }`。
  - `POST /api/admin/sources/custom-url`（JSON `{ baseUrl }`，服务端 zod 校验 http/https URL 且不含账号密码）→ 201 `{ source }`。
  - `POST /api/admin/sources/local-json`（multipart，字段 `file`，文件名需 `.json`）→ 201 `{ source }`。
  - `POST /api/admin/sources/local-zip`（multipart，字段 `file`，文件名需 `.zip`）→ 201 `{ source }`。
  - `PATCH /api/admin/sources/:id`（JSON，`updateIconSourceSchema`）→ 200 `{ source }`。
  - 静态路径（`iconify/catalog` 等）均注册在 `PATCH :id` 之前，且方法不同。
  - 上传：`request.file({ limits: { fileSize: maxUploadMb * 1024 * 1024, files: 1 } })` 按路由覆盖全局 multipart 默认 2 MB（app.ts 当前配置 `AVATAR_MAX_BYTES`），因此无需修改 app.ts 的全局 multipart 限制即可支持 `MAX_UPLOAD_MB`；捕获 `FST_REQ_FILE_TOO_LARGE` → 413 `SOURCE_UPLOAD_TOO_LARGE`（message 含 `maxUploadMb`），`FST_FILES_LIMIT`/`FST_PARTS_LIMIT` → 400 `VALIDATION_ERROR`；非 multipart/缺文件/非 `file` 字段/扩展名不符 → 400 `VALIDATION_ERROR`（明确中文提示）；空文件 → 400 `VALIDATION_ERROR`。
- 共享契约（`packages/shared/src/source-admin-api.ts`，新文件，未改 `index.ts`/`error-codes.ts`）：
  - 导出 `SOURCE_ADMIN_ERROR_CODES`/`SourceAdminErrorCode`、`CUSTOM_SOURCE_UPLOAD_FIELD='file'`、`customUrlSourceRequestSchema`/`CustomUrlSourceRequest`、`AdminSourcesResponse`、`AdminSourceResponse`、`AdminIconifyCatalogItem`（`IconifyCatalogItem & { missingFields: string[]; canEnable: boolean }`）、`AdminIconifyCatalogResponse`、`SourceValidationIssue`、`CustomSourceValidationStage`、`SourceValidationErrorDetails`、`CustomUrlSourceManifest`、`LocalJsonIconManifestItem`、`LocalJsonRinovaManifest`、`SourceAuthorField`、`SourceLicenseField`、`LocalZipIconManifestItem`、`LocalZipManifest`、`CustomSourceImportResponse`。
  - 服务端因 `shared/dist` 尚未包含该文件，暂在 `admin-service.ts` 定义了结构一致的 `AdminSourcesResponse`/`AdminSourceResponse`/`AdminIconifyCatalogItem`/`AdminIconifyCatalogResponse` 并由 `source-admin-api.ts` 镜像；lead 导出并重建 shared 后可统一从 `@rinova/shared` 引用。
- 单元测试（仅编写，未执行）：
  - `admin-service.test.ts`：管理员角色校验；`listAdminSources` 仅含启用且默认的来源 ID；Iconify 目录干净 GET 请求/状态回填/缺元数据标记/大小写过滤/非 JSON 拒绝/离线拒绝；启用创建不下载图标、幂等、重复启用保留 `localSynced/activeSnapshotVer/iconCount`、缺许可拒绝 400 `SOURCE_INVALID_METADATA`、未知/非法前缀、离线拒绝；更新改名 trim/空名校验、默认范围需启用、停用自动清除默认且保留本地副本与 `source_icons`、启停冲突、同时启用并设默认、404。
  - `custom-source.test.ts`：`normalizeBaseUrl`；自定义 URL 成功（manifest/搜索/图标三次仅白名单出站、无 Cookie/Authorization、config 绝对端点）、raw SVG + `sampleIcon` + `?key=`、缺字段 400、非法 URL/端点、非 JSON manifest、不可达 502、搜索非 JSON/无样例、危险样例 SVG、离线零请求；`fetchExternalText` 超时映射；本地 JSON Rinova 成功 + source_icons 字段 + LocalFtsAdapter 检索、Iconify JSON 成功（`info` 元数据/别名/尺寸）、字符串 author/license、缺元数据/缺字段/坏 JSON/空文件/缺 body/危险 SVG 整库拒绝/上传超限；本地 ZIP 成功、缺 manifest、坏 manifest JSON、缺引用 SVG 精确报错、Zip Slip（`../`、绝对路径、反斜杠穿越、多级穿越）、清单内不安全路径、Zip Bomb（单文件/总体积/条目数）、危险 SVG 且既有来源不受影响、上传超限。
  - `admin-routes.test.ts`：使用独立 Fastify 实例注册 cookie、multipart（故意设小全局上限 512 B）、真实 authGuard、authRoutes、usersRoutes、adminSourcesRoutes 与 `adminService`；验证管理员完整链路（列表、目录、启用、设默认/停用、改名、custom-url、local-json（>512 B 验证路由级上限覆盖）、local-zip、最终 4 来源与精确出站 URL 顺序）；普通成员访问全部 7 个端点均 403 `FORBIDDEN` 且零出站；未登录 401；上传异常（非 multipart、非 file 字段、扩展名不符、超过 `maxUploadMb` 返回 413 `SOURCE_UPLOAD_TOO_LARGE`）；非法 custom-url/空名称 400、未知来源 404、危险 JSON 400 `SOURCE_ICON_INVALID` 不落库；离线模式下目录与 custom-url 503、本地 JSON 仍可导入。
- 接线说明（供 lead）：
  - `apps/server/src/app.ts` 建议追加：
    ```ts
    import { adminSourcesRoutes } from './modules/sources/admin-routes.js';
    import { createAdminSourcesService } from './modules/sources/admin-service.js';
    const adminSourcesService = createAdminSourcesService({ sqlite, orm, config });
    app.register(adminSourcesRoutes, { adminService: adminSourcesService, config });
    ```
    可在 `sourcesRoutes` 之后注册；全局 authGuard 已对 `/api/admin/*` 校验管理员权限。无需改动 `app.ts` 的 multipart 插件配置（路由内 `request.file({ limits })` 已按 `config.maxUploadMb` 深度覆盖 `fileSize`；如希望头像上传也支持更大文件再另议）。`timeoutMs`/`apiBaseUrl`/`fetchImpl`/`zipLimits` 为可选依赖，生产默认 5s 与 Iconify 官方地址。
  - `packages/shared/src/index.ts` 需追加 `export * from './source-admin-api.js';` 并重建 `@rinova/shared`（dist）后，T4-05 前端即可从 `@rinova/shared` 导入 `customUrlSourceRequestSchema` 等。
  - 建议 `packages/shared/src/error-codes.ts` 补充新常量（当前 `SOURCE_ERROR_CODES` 已有部分建议尚未纳入 `ERROR_CODES`）：`SOURCE_OFFLINE_UNAVAILABLE`（503）、`SOURCE_UPLOAD_TOO_LARGE`（413）、`SOURCE_ARCHIVE_UNSAFE`（400）、`SOURCE_ARCHIVE_INVALID`（400）、`SOURCE_ICON_INVALID`（400）；并将 `SOURCE_NOT_FOUND`(404)、`SOURCE_CODE_TAKEN`(409)、`SOURCE_DISABLED`(400)、`SOURCE_INVALID_METADATA`(400)、`SOURCE_INVALID_CONFIG`(400)、`SOURCE_INVALID_RESPONSE`(502)、`SOURCE_UNAVAILABLE`(502)、`SOURCE_TIMEOUT`(504)、`SOURCE_ICON_NOT_FOUND`(400/404) 一并纳入。
  - `接口契约.md` 建议补充上述 7 个 admin 端点、`AdminIconifyCatalogItem` 扩展字段与自定义源错误 `details` 结构；自定义 URL manifest、Rinova JSON、本地 ZIP manifest 字段规范见上。
  - 前端提示建议：Iconify 目录项按 `canEnable`/`missingFields` 禁用启用按钮并列出缺项；自定义源失败按 `details.missingFields`/`details.issues`/`details.file` 展示具体缺项；上传字段固定 `file`，扩展名分别 `.json`/`.zip`。

### 改动文件

- `apps/server/src/modules/sources/custom-source.ts`
- `apps/server/src/modules/sources/admin-service.ts`
- `apps/server/src/modules/sources/admin-routes.ts`
- `apps/server/src/modules/sources/index.ts`（仅追加导出 `admin-routes`、`admin-service`、`custom-source`）
- `apps/server/src/modules/sources/admin-service.test.ts`
- `apps/server/src/modules/sources/custom-source.test.ts`
- `apps/server/src/modules/sources/admin-routes.test.ts`
- `packages/shared/src/source-admin-api.ts`
- `docs/milestones/01-init/logs/develop/2026-12-18-jiuzhang-song-rina-t4-03-source-admin.md`

### 开发检查

- `pnpm --filter @rinova/server exec tsc --noEmit -p tsconfig.typecheck.json`：通过（01:43 复检无输出）。
- `pnpm --filter @rinova/shared exec tsc --noEmit -p tsconfig.typecheck.json`：通过（验证新增 `source-admin-api.ts` 类型）。
- 未运行任何 vitest / pnpm test / E2E；未执行 git add/commit/push。

### 遗留与注意事项

- Iconify 目录未做进程内缓存（每次浏览/启用均请求 `/collections`，约 118 KB）；后续可在服务层加短 TTL 缓存，不影响当前契约。
- `enableIconifySource` 对已存在来源调用 `upsertIconifySource` 会以目录元数据刷新名称/作者/许可（与 T4-02 仓库行为一致）；如管理员已自定义改名，再次启用会恢复为目录名称，如需保留自定义名称可后续调整仓库策略。
- 自定义 URL 样例搜索优先使用搜索结果首个 key，结果为空时回退 `manifest.sampleIcon`；不允许 URL 内携带账号密码（SSRF/凭据保护），未实现额外域名白名单（自定义源本身需管理员录入任意 http/https 地址）。
- 本地 JSON 的标准 Iconify 图标未处理 `left`/`top`/`rotate`/`hFlip`/`vFlip` 变换字段（已兼容 `width`/`height`/`viewBox`/`aliases`）；如需完整变换可后续补充。
- 未实现来源删除（按产品仅启停）；停用来源不会清理本地快照，符合需求。
- 当前工作区有并行任务的未提交/新提交改动（如 `app.ts` 已接入 sources/sync 路由、`index.ts` 含 sync 导出），本任务未触碰他人文件；请 lead 合并时留意工作区中并行任务对 `apps/server/src/modules/sources/index.ts`、`apps/server/src/app.ts` 的同步改动。

## 2026-12-18 01:44 集成接线与共享导出

- 分支：master
- 状态：已完成｜在 `apps/server/src/app.ts` 注册 `createAdminSourcesService` 与 `adminSourcesRoutes`；`packages/shared/src/index.ts` 导出 `source-admin-api.ts` 并重建 shared；`error-codes.ts` 补入 `SOURCE_*`/`ALL_SELECTED_SOURCES_DISABLED`/`BACKUP_*`/`AUTO_BACKUP_*`/`SYNC_*` 错误码；接口契约补充管理员图标源管理章节；服务端类型检查通过，T4-03 新增 3 个单测文件 53 项通过｜下一负责人：测试（增量回归）
