# 21 · 图标矩阵单元（GlyphCell）

- **所属分类**：站点业务通用组件
- **底座映射**：站点核心业务组件
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c21)

---

## 1. 定位与核心业务场景
项目使用页全宽图标矩阵、项目工作台「图标草稿」矩阵、版本详情快照矩阵。

## 2. 矢量设计稿（SVG Spec Sheet）

![21 GlyphCell 设计稿](../svg/21-glyph-cell.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **单元格容器** | minmax(156px, 1fr) × 124px；共享 1px `var(--line)` 网格；支持纯白/透明格/柔纸底三种背景 |
| **顶角元数据** | 左上 Unicode（或 `SVG`），右上分组名（或 `多色仅SVG`），10px 等宽 |
| **居中字形区** | 随吸顶标尺字号滑块（20–48px）与前景色动态渲染 |
| **底部交互切换** | 常态显示中文名+英文标识；Hover 整格反色为 `var(--accent)` + 白字，原地切出「复制」「检视」双按钮 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 常态 | `--bg` / `--paper-tint` | `--ink` | `--line` | 透明格使用 `--bg-well` 棋盘 |
| 悬停反色 | `--accent` | #FFFFFF | `--accent` | 快捷按钮半透明白框 |
| 多选选中 | `--accent-soft` | `--ink` | `inset 0 0 0 2px --accent` | 联动 24 号 BatchBar |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `glyph` | `GlyphItem` | 必填 | 含 name, slug, unicode, svg, mode, group |
| `surface` | `'white' | 'checker' | 'paper'` | `'white'` | 单元格底色模式 |
| `selectable / selected` | `boolean` | `false` | 多选态开关与选中状态 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
支持 `Tab` 聚焦；消费态与生产态快捷按钮均有明确语义文案；悬停或聚焦时同步广播事件驱动 22 号实时光学放大镜。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：生产态与消费态共用视觉骨架，仅按权限控制是否允许进入编辑抽屉
- **禁止（Don't）**：禁止在消费态单元格上露出删除或编辑按钮
