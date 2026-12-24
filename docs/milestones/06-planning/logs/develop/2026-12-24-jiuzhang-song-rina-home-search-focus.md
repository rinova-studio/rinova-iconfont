# 06 图标广场搜索框聚焦

- 角色：开发
- 人员：Rina
- 里程碑：06-planning
- 关联：第六期候选需求 06 图标广场搜索框聚焦
- 跳过环节：产品（需求已记录于本期需求文档第 06 项及用户指令）；设计（恢复第五期定稿的统一外框描边方案，无新视觉设计）

## 2026-12-24 22:59 恢复图标广场搜索框统一外框聚焦描边

- 分支：master
- 状态：待验证｜已修复内层输入框重复高亮并补充单测，类型检查、构建及增量单测自检通过｜尚未在真实浏览器验证鼠标/键盘视觉一致性与多主题表现｜测试：核验鼠标点击、Tab 切入与 `/` 快捷键聚焦在日/夜间及三套色盘下仅外框显示单层描边

### 过程

定位根因：`apps/web/src/assets/base.css` 全局 `:focus-visible` 规则（权重 `0,1,0`）覆盖了 `input` 基础规则（`0,0,1`），浏览器在鼠标点击和键盘切入 `<input type="search">` 时均触发 `:focus-visible`；`HomeGalleryView.vue` 的 `.hero-search input` 未显式清除 `:focus` / `:focus-visible` 描边，导致外层 `.hero-search:focus-within` 与内层 `<input>` 同时出现两圈高亮。

恢复方案：保留 `.hero-search:focus-within` 的 `outline: 2px solid var(--accent); outline-offset: -2px;` 统一外框描边，显式清除 `.hero-search input` 在默认、`:focus` 与 `:focus-visible` 下的 `outline` 与 `box-shadow`；补充点击搜索框外区（图标/留白，排除清空按钮）聚焦输入框与 `data-testid="home-search-box"` 钩子。不涉及接口契约变更。

### 改动文件

- `apps/web/src/views/HomeGalleryView.vue`
- `apps/web/src/views/HomeGalleryView.test.ts`
- `docs/milestones/06-planning/开发任务.md`
- `docs/milestones/06-planning/logs/develop/2026-12-24-jiuzhang-song-rina-home-search-focus.md`

### 检查结果

- `pnpm typecheck`：全部工作区包（`shared` / `svg-engine` / `font-compiler` / `server` / `web` / `tests/e2e`）通过（沙箱离线环境下设置 `pnpm_config_manage_package_manager_versions=false` 跳过 pnpm 版本联网检查）。
- `pnpm build`：全部工作区构建通过（Vite 提示前端主包大于 500 kB，属既有构建提示）。

### 自检结果

- `pnpm test apps/web/src/views/HomeGalleryView.test.ts`：通过 1 文件 3 项，核对外层 `:focus-within` 统一描边、内层 `:focus`/`:focus-visible` 清除描边与测试钩子。
- 未执行 E2E 与真实浏览器视觉验收，交测试角色执行正式测试与浏览器验证。
