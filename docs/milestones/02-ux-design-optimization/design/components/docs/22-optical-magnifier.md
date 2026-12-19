# 22 · 实时光学放大镜（OpticalMagnifier）

- **所属分类**：站点业务通用组件
- **底座映射**：站点核心业务组件
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c22)

---

## 1. 定位与核心业务场景
项目使用页与项目工作台顶部右侧 `420px` 实时检视区（随鼠标悬停下方矩阵任意图标原地刷新）。

## 2. 矢量设计稿（SVG Spec Sheet）

![22 OpticalMagnifier 设计稿](../svg/22-optical-magnifier.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **外框容器** | 宽 `420px`（`<1080px` 堆叠全宽）；`--bg-vellum` 渐变底 + `1px solid var(--line-strong)` |
| **左侧 84×84px 网格舞台** | 11px 淡主色制图网格，居中放大 44px 预览字形 |
| **右侧元数据与四档尺寸条** | 中文名 + Unicode 标签 + `.ri-*` Class；底部分割线下并排 `16px / 20px / 24px / 32px` 真实像素尺寸对比 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 容器与网格舞台 | `--bg-vellum` / `--bg` | `--ink` / `--accent` | `--line-strong` | 网格线 `rgba(--accent-rgb, 0.11)` |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `activeGlyph` | `GlyphItem | null` | 首枚图标 | 当前悬停或选中的字形 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
作为辅助检视区标记 `aria-live='polite'`，不打断矩阵浏览焦点。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：进入页面默认预填首枚图标，杜绝空白占位框
- **禁止（Don't）**：禁止因元数据过长撑高项目头导致首屏看不到图标矩阵
