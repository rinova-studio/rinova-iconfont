# 25 · 引用代码块（CodeBlock）

- **所属分类**：站点业务通用组件
- **底座映射**：站点核心业务组件
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c25)

---

## 1. 定位与核心业务场景
单图抽屉前端引用代码、安装指南抽屉 CSS/HTML/SVG 接入示例、项目设置 `@font-face` 实时预览、版本不可变 ZIP 目录树。

## 2. 矢量设计稿（SVG Spec Sheet）

![25 CodeBlock 设计稿](../svg/25-code-block.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **头部栏（Header）** | 左侧格式切换 Segmented（CSS / HTML / SVG），右侧紧凑「复制代码」按钮 |
| **代码正文（Pre）** | 背景 `var(--code-bg)`，文字 `var(--code-ink)`，11.5px `var(--mono)`，line-height: 1.6，横向溢出滚动 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 代码容器 | `--code-bg` | `--code-ink` | `--line-strong` | 三色系 × 日/夜均校准高对比度 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `tabs` | `{ lang: string; code: string }[]` | 必填 | 支持多语言片段切换 |
| `copyable` | `boolean` | `true` | 一键复制并触发 Toast 反馈 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
使用语义化 `<pre><code>`；复制按钮提供清晰视觉与 Toast 反馈。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：字体配置变更时实时联动刷新 `@font-face` 代码预览
- **禁止（Don't）**：禁止在夜间模式下使用低对比度暗灰字色
