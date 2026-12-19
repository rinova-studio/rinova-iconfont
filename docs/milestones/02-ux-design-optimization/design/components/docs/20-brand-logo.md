# 20 · 品牌标识 · 活字模阵（BrandLogo）

- **所属分类**：站点业务通用组件
- **底座映射**：站点专属品牌 SVG 组件
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c20)

---

## 1. 定位与核心业务场景
全站顶栏左上角（26×26px）、登录页大标（48×48px）、Favicon（16×16px）、深色/单色反白交付场景。

## 2. 矢量设计稿（SVG Spec Sheet）

![20 BrandLogo 设计稿](../svg/20-brand-logo.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **画布与安全区** | `viewBox='0 0 32 32'`，四边 5px 安全区，核心 22×22px 由 5 枚几何活字块拼出负空间 `R` |
| **主色点睛块（.lm-accent）** | 右上 `<rect x='21.8' y='5' width='5.2' height='11.5' />` 绑定 `var(--accent)` |
| **内部轨道微动效** | 悬停时 5 枚模块分别沿 X/Y 排版轨道微移 `1.2px–1.8px`（`360ms cubic-bezier(0.16,1,0.3,1)`） |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 骨架块 `.lm-b1/b2/b3` | `--ink` | — | — | 单色版用 `currentColor` |
| 点睛块 `.lm-accent` | `--accent` | — | — | 自动联动三套色系与夜间模式 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `size` | `16 | 26 | 48 | 72` | `26` | 标准尺寸阶梯 |
| `variant` | `'default' | 'mono'` | `'default'` | 彩色联动版 / 单色反白版 |
| `interactive` | `boolean` | `true` | 是否启用悬停内部轨道微动效 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
SVG 根节点携带 `aria-label='Rinova Iconfont'`；遵循 `prefers-reduced-motion` 自动停用位移。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：使用内联 SVG 自动继承 `--ink` 与 `--accent`
- **推荐（Do）**：四周保留至少 25% 宽度净空
- **禁止（Don't）**：**严禁**对 `<svg>` 整体施加 `rotate()` 或 `scale()` 廉价悬停倾斜
