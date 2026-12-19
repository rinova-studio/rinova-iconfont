# 10 · 状态标签与徽标（Tag）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/badge`（覆盖为 0px 直角与 22px 高度）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c10)

---

## 1. 定位与核心业务场景
版本号徽标（v3.4 最新）、归档只读标签、草稿变更提示、输出格式标签（WOFF2/WOFF/TTF）、可移除关键词标签。

## 2. 矢量设计稿（SVG Spec Sheet）

![10 Tag 设计稿](../svg/10-tag.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **徽标容器** | height: 22px；padding: 0 7px；font-size: 11px；font-weight: 600；0px 直角 |
| **移除按钮（可选）** | 可编辑关键词标签右侧附 12px `×` 按钮 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| Neutral 中性 | `--bg-subtle` | `--ink-2` | `--line` | 格式/计数标签 |
| Accent 强调 | `--accent-soft` | `--accent` | `rgba(--accent-rgb, 0.35)` | 版本/色系标签 |
| Mint 成功 | `--mint-soft` | `--mint` | `transparent` | 最新/正常/与最新一致 |
| Amber 提醒 | `--amber-soft` | `--amber` | `transparent` | 已归档/未保存修改 |
| Danger 危险 | `--danger-soft` | `--danger` | `--danger-border` | 引用失效/已停用 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `tone` | `'neutral' | 'accent' | 'mint' | 'amber' | 'danger'` | `'neutral'` | 语义色阶 |
| `mono` | `boolean` | `false` | 版本号、格式、数量开启等宽字体 |
| `closable` | `boolean` | `false` | 是否可点击 `×` 移除 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
静态状态标签不抢占焦点；可移除标签的 `×` 按钮必须提供 `aria-label='移除标签'`。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：单行卡片中状态标签控制在 1–2 个以内保持呼吸感
- **禁止（Don't）**：严禁使用药丸大圆角（`rounded-full`）
- **禁止（Don't）**：严禁在 Tag 中显示 `R01` 等内部编号
