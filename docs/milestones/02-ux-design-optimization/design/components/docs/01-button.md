# 01 · 按钮（Button）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/button`（`cva` 变体覆盖 `rounded-none`）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c01)

---

## 1. 定位与核心业务场景
全站主操作（发布新版本、新建项目、下载版本 ZIP、保存更改）、次强调动作（+ 添加图标）、次级动作（使用与安装指南、取消）、危险动作（永久删除项目、清空）。

## 2. 矢量设计稿（SVG Spec Sheet）

![01 Button 设计稿](../svg/01-button.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **容器框（Root）** | height: 36px（Regular）/ 30px（Compact）/ 24px（XS）；border-radius: 0px；1px solid 边框 |
| **前置图标（Leading Icon）** | 14×14px（Compact/XS 为 12×12px），与文字间距 7px，颜色继承 currentColor |
| **按钮文案（Label）** | 12.5px / font-weight: 500（Ink/Primary 为 600），white-space: nowrap |
| **加载指示器（定稿：极细象限发丝框 Hairline Trace）** | `14×14px`（区域态 `28×28px`）`0px` SVG 正方形，`1.2px` 静态底框（`opacity: 0.22`）+ `1.3px` 光线段（`stroke-dasharray: 16 40`）沿四边 `1.1s linear` 顺滑巡航；加载态自动设置 `disabled` |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| Primary 主按钮 | `--accent` | #FFFFFF | `--accent` | Hover 切 `--accent-hover` |
| Ink 次强调按钮 | `--bg-well` | `--ink` | `--line-strong` | Hover 反色为 `--accent` + 白字 |
| Secondary 默认按钮 | `--bg` | `--ink` | `--line` | Hover 切 `--accent-soft` + `--accent` 边字 |
| Ghost 幽灵按钮 | `transparent` | `--ink-2` | `transparent` | Hover 切 `--bg-subtle` + `--ink` |
| Danger 危险按钮 | `--danger-soft` | `--danger` | `--danger-border` | Hover 实红 `--danger` + 白字 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `variant` | `'primary' | 'ink' | 'secondary' | 'ghost' | 'danger'` | `'secondary'` | 控制视觉语义层级 |
| `size` | `'default' | 'sm' | 'xs' | 'icon'` | `'default'` | 对应 36px / 30px / 24px 及正方形纯图标态 |
| `loading` | `boolean` | `false` | 展示旋转加载指示器并禁用交互 |
| `disabled` | `boolean` | `false` | 统一 `opacity: 0.38; cursor: not-allowed` |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
原生 `<button type='button'>`；纯图标按钮必须提供 `aria-label`；加载态设置 `aria-busy='true'`；支持 `Enter` / `Space` 触发与 `2px solid var(--accent)` 焦点外轮廓。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：同一操作区最多保留 1 个 Primary 主按钮
- **推荐（Do）**：下载与发布按钮文案使用清晰简体中文动词
- **禁止（Don't）**：禁止添加任何 `border-radius` 或胶囊圆角
- **禁止（Don't）**：禁止在按钮中混用中英文（如 `Save 保存`）
