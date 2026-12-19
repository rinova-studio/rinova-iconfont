# 12 · 轻量提示与快捷键气泡（Tooltip / Hint）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/tooltip`（Portal `z-index: 80`）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c12)

---

## 1. 定位与核心业务场景
图标操作按钮说明、快捷键提示（`1/2/3`、`⌘C`、`Esc`）、表单规则问号按需展开说明。

## 2. 矢量设计稿（SVG Spec Sheet）

![12 Tooltip / Hint 设计稿](../svg/12-tooltip-hint.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **气泡容器** | 背景 `var(--ink)`，文字 `var(--bg)`（高对比反显）；padding: 6px 10px；font-size: 11.5px；0px 直角 |
| **快捷键徽标（Kbd）** | 10px 等宽字体 + `1px solid rgba(255,255,255,0.3)` 细框 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 日/夜间自动反显 | `--ink` | `--bg` | — | `z-index: 80` |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `content` | `string` | 必填 | 简短说明文本 |
| `shortcut` | `string` | `''` | 可选快捷键标签 |
| `side` | `'top' | 'bottom' | 'left' | 'right'` | `'top'` | 首选弹出方向，自动避让视口边缘 |
| `delayDuration` | `number` | `200` | 悬停延迟毫秒数 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
支持鼠标 Hover 与键盘 Focus 双触发；使用 `role='tooltip'` 并通过 `aria-describedby` 与触发元素关联；按 `Esc` 立即隐藏。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：用于收纳低频规则细则，替主界面降噪
- **禁止（Don't）**：禁止在 Tooltip 内放置可点击按钮或长篇表单（请改用 Popover）
