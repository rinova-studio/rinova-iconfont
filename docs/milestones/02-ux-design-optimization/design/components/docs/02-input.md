# 02 · 单行输入框（Input）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/input`（外包复合容器支持 Affix 与 ClearButton）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c02)

---

## 1. 定位与核心业务场景
首页与项目图标实时搜索、项目名称/英文标识（slug）录入、字体前缀配置、成员账号与密码输入、永久删除项目名称校验。

## 2. 矢量设计稿（SVG Spec Sheet）

![02 Input 设计稿](../svg/02-input.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **外框容器（InputWrap）** | height: 36px / 30px；1px solid var(--line-strong)；聚焦外扩 `box-shadow: 0 0 0 1px var(--accent), 0 0 0 4px rgba(var(--accent-rgb), 0.10)`，确保前缀/输入/后缀四周粗细完全一致 |
| **前缀/后缀区（Affix）** | 背景 var(--bg-subtle)，1px solid var(--line) 竖线分隔，字号 11.5px 等宽（如 `.ri-` / `.svg`） |
| **输入文本域（Control）** | flex: 1; min-width: 0; padding: 0 10px; 占位符色 var(--ink-3) |
| **清空按钮（Clear）** | 28px 宽，有内容且非只读/禁用时显示，点击清空并自动回焦输入框 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 默认态 | `--bg` | `--ink` | `--line-strong` | 占位符 `--ink-3` |
| 聚焦态 Focus-Within | `--bg` | `--ink` | `--accent` | 外扩 `0 0 0 1px var(--accent)` + 轻光晕，前后缀分隔线联动亮起 |
| 错误态 Error | `--bg` | `--ink` | `--danger` | 关联 `aria-invalid='true'` |
| 只读态 ReadOnly | `--bg-subtle` | `--ink-2` | `--line` | 保留文本可选中复制 |
| 禁用态 Disabled | `--bg-well` | `--ink-3` | `--line` | `opacity: 0.55` |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `modelValue` | `string` | `''` | 双向绑定输入值 |
| `size` | `'default' | 'sm'` | `'default'` | 36px 常规 / 30px 吸顶标尺紧凑态 |
| `clearable` | `boolean` | `false` | 是否展示一键清空按钮 |
| `mono` | `boolean` | `false` | 英文标识、前缀、Unicode 场景开启等宽字体 |
| `invalid / readonly / disabled` | `boolean` | `false` | 控制校验错误、只读与禁用态 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
通过 `id` 与 `<label for>` 严格绑定；错误态绑定 `aria-invalid='true'` 与 `aria-describedby` 指向错误文案；清空按钮具备 `aria-label='清空'`。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：英文标识、CSS 前缀与 Unicode 输入框强制开启 `mono`
- **推荐（Do）**：实时搜索框统一开启 `clearable`
- **禁止（Don't）**：**严禁**在 `.input-wrap` 上使用 `inset box-shadow` 实现 2px 聚焦框（会被不透明背景的 `.input-affix` 遮挡导致前后缀边框变细不一致）；禁止浏览器默认蓝色 outline
- **禁止（Don't）**：禁止将原始后端错误码直接渲染为报错文案
