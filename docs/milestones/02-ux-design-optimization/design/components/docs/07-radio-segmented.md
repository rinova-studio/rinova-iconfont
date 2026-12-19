# 07 · 单选框与分段选择器（Radio / Segmented）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/radio-group` + 定制 `SegmentedControl`
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c07)

---

## 1. 定位与核心业务场景
单色字体/多色仅 SVG 模式切换、首页与项目管理状态筛选、三套护眼色系切换器、单元格底色切换（纯白/透明格/柔纸底）、添加图标三合一模式切换。

## 2. 矢量设计稿（SVG Spec Sheet）

![07 Radio / Segmented 设计稿](../svg/07-radio-segmented.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **Radio 方框** | 16×16px 0px 外方框 + 居中 8×8px `var(--accent)` 实心方块内核（摒弃圆形单选） |
| **Segmented 容器** | 1px solid var(--line-strong) 外框，背景 var(--bg-subtle)，各选项间 1px solid var(--line) 分隔 |
| **Segmented 激活项** | 纯白 var(--bg) 底 + `var(--accent)` 600 字重 + `inset 0 -2px 0 var(--accent)` 底部指示条 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| Radio 选中 | `--bg` | `--accent` 内核 | `--accent` | 8×8 实心方块 |
| Segmented 常态 | `--bg-subtle` | `--ink-2` | `--line` | Hover 切 `--bg` + `--ink` |
| Segmented 激活 | `--bg` | `--accent` | `--line` | 底部 2px 主色内阴影 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `modelValue` | `string` | 必填 | 当前选中值 |
| `options` | `Option[]` | 必填 | 2–4 项互斥选项（超过 5 项请改用 Select） |
| `size` | `'default' | 'sm'` | `'default'` | 36px / 30px |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
Radio 使用 `role='radiogroup'` + `role='radio'` + 方向键循环选择；Segmented 使用 `role='group'` + `aria-pressed`。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：互斥选项为 2–4 个且需同屏对比时优先使用 Segmented
- **推荐（Do）**：色系切换器每项前缀 8×8px 实色方块
- **禁止（Don't）**：Segmented 选项不得超过 5 项以免窄屏折行
- **禁止（Don't）**：禁止使用圆角胶囊分段器
