# 06 · 自定义复选框（Checkbox）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/checkbox`（重点定制 · 彻底替代原生复选框）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c06)

---

## 1. 定位与核心业务场景
项目设置字体输出格式勾选（WOFF2 / WOFF / TTF）、发布向导失效引用二次确认、图标多选与半选全选联动、光学基准线开关。

## 2. 矢量设计稿（SVG Spec Sheet）

![06 Checkbox 设计稿](../svg/06-checkbox.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **勾选方框（Box）** | 16×16px 严格 0px 直角；1.5px solid var(--line-strong) 描边；内部居中 11×11px 矢量对勾或半选横杠 |
| **标签文案（Label）** | 与方框间距 8px；12.5px `var(--ink)`；整行可点击且禁止误选文本 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 未选 Unchecked | `--bg` | — | `--line-strong` | Hover 边框切 `--accent` |
| 已选 Checked | `--accent` | #FFFFFF | `--accent` | 白色矢量对勾 |
| 半选 Indeterminate | `--accent` | #FFFFFF | `--accent` | 白色居中横杠 |
| 校验错误 Error | `--danger-soft` | `--danger` | `--danger` | 如未勾选失效引用确认 |
| 禁用 Disabled | `--bg-well` | `--ink-3` | `--line` | `opacity: 0.42` |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `checked` | `boolean | 'indeterminate'` | `false` | 支持完整三态 |
| `invalid` | `boolean` | `false` | 未勾选必选项时标红提示 |
| `disabled` | `boolean` | `false` | 归档项目或锁定配置时禁用 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
`role='checkbox'` + `aria-checked='true' | 'false' | 'mixed'`；支持 `Tab` 聚焦与 `Space` 切换；点击关联标签同步切换状态。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：多选全选父级必须正确展示 `indeterminate` 半选态
- **推荐（Do）**：整行 Label 均具备点击热区
- **禁止（Don't）**：严禁暴露原生 `input[type='checkbox']` 系统默认圆角蓝框
