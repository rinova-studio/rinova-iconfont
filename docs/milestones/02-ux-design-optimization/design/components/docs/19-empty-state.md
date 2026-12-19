# 19 · 空态面板（EmptyState）

- **所属分类**：容器、导航与反馈组件
- **底座映射**：业务组合组件
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c19)

---

## 1. 定位与核心业务场景
首页暂无已发布项目、图标搜索/筛选无匹配结果、纯草稿项目尚无任何图标、无历史版本记录。

## 2. 矢量设计稿（SVG Spec Sheet）

![19 EmptyState 设计稿](../svg/19-empty-state.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **容器框** | `1px dashed var(--line-strong)`；背景 `var(--bg-subtle)`；padding: 28px 20px；居中纵向排布 |
| **线框图标 + 标题 + 说明 + CTA** | 28×28px `var(--ink-3)` 图标 → 14px 粗体标题 → 12px 引导说明 → 单一 Primary 行动按钮 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 虚线框与底色 | `--bg-subtle` | `--ink` / `--ink-2` | `1px dashed --line-strong` | 0px 直角 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `title / description` | `string` | 必填 | 清晰说明为何为空及下一步建议 |
| `actionText` | `string` | `''` | 一键复位筛选或前往新建/发布的行动按钮 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
容器内标题使用语义化层级，CTA 按钮可直接键盘聚焦触发。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：搜索无结果时务必提供「恢复显示全部」一键复位按钮
- **禁止（Don't）**：禁止展示无引导、无操作入口的空白死胡同
