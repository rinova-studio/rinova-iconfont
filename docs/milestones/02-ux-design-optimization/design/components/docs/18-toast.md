# 18 · 全局轻提示（Toast）

- **所属分类**：容器、导航与反馈组件
- **底座映射**：`shadcn-vue/sonner`（定制为 0px 建筑卡片）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c18)

---

## 1. 定位与核心业务场景
一键复制 Class/SVG 成功反馈、保存更改成功、切换色系提示、发布完成通知、安全净化拦截 SVG 错误提示。

## 2. 矢量设计稿（SVG Spec Sheet）

![18 Toast 设计稿](../svg/18-toast.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **堆叠容器** | fixed right: 22px; bottom: 22px; `z-index: 200`；多条纵向间距 8px |
| **提示卡片** | min-width: 260px; max-width: 380px；`var(--bg)` 底 + `1px solid var(--line-strong)` + 左 `4px` 语义实线 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 默认 / 成功 / 警告 / 错误 | `--bg` | `--ink` | 左 `4px` 对应 `--accent` / `--mint` / `--amber` / `--danger` | `z-index: 200` |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `message` | `string` | 必填 | 一句自然简体中文反馈 |
| `tone` | `'accent' | 'mint' | 'amber' | 'danger'` | `'accent'` | 左侧 4px 语义色 |
| `duration` | `number` | `2500` | 自动消失毫秒数（错误态可设为 4000） |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
容器设 `aria-live='polite'`（错误态 `assertive`），不窃取当前键盘焦点，支持点击 `×` 手动关闭。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：保持 15 字以内短句，不阻断用户连续浏览与复制
- **禁止（Don't）**：禁止直接弹出后端原始英文错误码（如 `SLUG_CONFLICT`）
