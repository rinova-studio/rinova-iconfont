# 添加服务商弹窗重设计（三套 Demo 探索）

- 角色：设计
- 人员：Rina
- 里程碑：无
- 跳过环节：产品（用户已明确本次仅做设计，先产出 3 份 Demo HTML 供选择，需求边界为默认映射服务商、厂商 Logo 与名称识别、选中后自动匹配接口类型与地址且只填 API 密钥、自定义保留手动配置、添加模型仍在下一步）

## 2026-12-27 08:07 产出 3 套添加服务商弹窗交互 Demo

- 分支：master
- 状态：已完成｜3 套离线交互 Demo 均通过桌面日间、夜间、自定义页签及 390px 移动端 Playwright 渲染核验且零控制台报错｜待用户三选一定方向后再落定设计规范与交接开发

### 过程

对照现行设计规范（`docs/设计规范.md`）、主题令牌（`apps/web/src/assets/tokens.css`）、弹窗与下拉原语（`RModal.vue`、`RSelect.vue`、`RInput.vue`）及现有实现（`AdminAiConfigPanel.vue`、`packages/shared/src/ai.ts` 中的 6 家已审核映射服务商 `AI_CLOUD_PRESETS` 与 6 种 `interfaceKinds`），针对原弹窗中两个页签与下方服务商按钮样式雷同、缺少 0px 架构层级区分、缺少厂商 Logo、选中后匹配信息排版松散等问题，设计并产出 3 套风格一致但结构差异明显的独立 HTML 交互 Demo：

1. **方案 A · 底线分栏式（`demo-a-ledger-tabs.html`）**：`580px` 紧凑弹窗，复用平台标志性全宽 `3px` 底线页签与正文完全分层；映射服务商采用 2×3 `1px` 共边发丝线矩阵 + 2px 内框角标选中态 + 下方双栏自动匹配规格条与 API 密钥栏；自定义保持四行纵向表单并带本机快捷示例。
2. **方案 B · 卡槽双栏式（`demo-b-segmented-split.html`）**：`680px` 横向平衡弹窗，顶部采用内嵌凹槽分段双页签（含单行职责说明 + 顶部 2px 强调线）；映射服务商采用「左厂商目录 + 右自动匹配详情与密钥输入」主从双栏布局，避免扩展后纵向滚动；自定义采用首行成对横排并带 Ollama / LM Studio / vLLM 本机模板快捷填充。
3. **方案 C · 色块铭牌式（`demo-c-foundry-deck.html`）**：`600px` 弹窗，顶部采用高对比实心强调色块切换条（图标 + 文字，与下方选择区彻底拉开层级）；映射服务商采用 3×2 厂商铭牌网格突出 Logo 识别度，下方将自动匹配连接信息与 API 密钥合并为一体化凭据卡；自定义按「基础信息 / 连接地址与凭据」分块并支持场景切换。

三套 Demo 均为零构建离线单文件，内置三套平台色盘（雾蓝石青 / 陶土柔砂 / 鼠尾草玉）、日夜间切换、390px 移动端底抽屉预览、未选空态、重名自动编号（如已存在 OpenAI 时自动显示 OpenAI 2）、密码显隐与提交后联动右侧背景列表。顶部标明「设计评审 · 非生产」控台，生产实现不带入。

### 改动文件

- `docs/design/add-provider-modal/demo-a-ledger-tabs.html`
- `docs/design/add-provider-modal/demo-b-segmented-split.html`
- `docs/design/add-provider-modal/demo-c-foundry-deck.html`
- `docs/logs/design/2026-12-27-jiuzhang-song-rina-add-provider-modal.md`

### 检查结果

- 使用本机 Chrome + Playwright 对三套 Demo 的桌面日间（映射服务商 / 自定义）、桌面夜间与 390px 移动端共 12 个视图截图核验，页面脚本报错为 0。
- 首轮核验发现 3 处细节问题并已全部修复复验：方案 B 移动端厂商列表溢出遮挡详情区（改为移动端 2 列紧凑网格无嵌套滚动）、方案 A 自定义提示条单字折行与按钮折行（收敛文案并锁定快捷按钮同行）、移动端 390px 预览壳 `min-height: 100vh` 顶出底栏（补 `min-height: 0` 后底栏固定贴底可见）。

### 自检结果

- 严格遵守平台瑞士精密铸造厂 `0px` 直角、`1px` 发丝线、36px 控件高度与三色日夜令牌，不改动任何生产代码、测试或已有未提交工作区文件。
- 未执行生产单测与 E2E（本次仅产出设计阶段 Demo，未改动业务代码）。

## 2026-12-27 08:11 映射服务商支持直接编辑 Base URL 与恢复默认

- 分支：master
- 状态：已完成｜3 套 Demo 均已支持自动填入默认 Base URL、原地编辑、变更标识与一键恢复默认，并完成 Playwright 交互断言与截图复验｜待用户三选一定方向

### 过程

按用户反馈调整 3 套 Demo 的「映射服务商」页签交互与布局：

- 选中厂商后仍自动匹配接口类型（只读标签展示），同时将默认 Base URL 自动填入可直接编辑的等宽输入框（36px 统一高度），用户走反代、镜像或企业网关时无需切换至「自定义」页签。
- 在 Base URL 标签行右侧提供「恢复默认」按钮：当前为默认地址时保持置灰禁用态；用户修改后立即激活为强调色按钮，同时在标签旁出现「已自定义」徽标并在输入框下方提示原默认官方地址，点击「恢复默认」一键还原并聚焦输入框。
- 切换其他映射服务商时自动重置为新厂商的默认 Base URL；提交校验同步检查 Base URL 非空且以 `http://` 或 `https://` 开头，并以编辑后的实际地址写入连接。
- 评审控台新增「已改地址」快捷状态按钮便于对比查看。

### 改动文件

- `docs/design/add-provider-modal/demo-a-ledger-tabs.html`
- `docs/design/add-provider-modal/demo-b-segmented-split.html`
- `docs/design/add-provider-modal/demo-c-foundry-deck.html`
- `docs/logs/design/2026-12-27-jiuzhang-song-rina-add-provider-modal.md`

### 检查结果

- 本机 Chrome + Playwright 逐套验证默认地址填入、修改后「恢复默认」启用、点击「恢复默认」还原并禁用、切换至 Anthropic 自动更新为 `https://api.anthropic.com`，以及日间/夜间/移动端渲染，脚本报错为 0。

### 自检结果

- 3 套 Demo 视觉层级与平台令牌保持一致，未改动生产代码与无关文件。
