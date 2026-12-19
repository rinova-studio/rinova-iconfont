# 04 · 表单域容器（Field）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/form`（`FormItem` + `FormLabel` + `FormDescription` + `FormMessage`）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c04)

---

## 1. 定位与核心业务场景
新建项目弹窗、项目设置页、单图基础属性编辑、创建成员账号表单。

## 2. 矢量设计稿（SVG Spec Sheet）

![04 Field 设计稿](../svg/04-field.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **标签行（Label）** | 12px / font-weight: 600 / color: var(--ink)；必填项后附 `var(--danger)` 星号 `*` |
| **控件插槽（Control Slot）** | 承接 Input / Textarea / Select / CheckboxGroup，纵向间距 6px |
| **帮助/错误行（Message）** | 11.5px；常态为 `var(--ink-3)` 帮助说明，校验失败时原地替换为 `var(--danger)` 简体中文纠错文 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 标签文字 | `transparent` | `--ink` | — | 必填星号 `--danger` |
| 帮助说明 | `transparent` | `--ink-3` | — | 11.5px |
| 校验错误 | `transparent` | `--danger` | — | font-weight: 500 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `label` | `string` | 必填 | 字段中文名称 |
| `required` | `boolean` | `false` | 显示必填星号并同步 `aria-required` |
| `hint` | `string` | `''` | 一行精简帮助说明 |
| `error` | `string` | `''` | 存在时优先级高于 `hint`，自动切换错误态 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
自动生成关联 ID 串联 `label[for]`、控件 `id` 与错误信息 `aria-describedby`，错误出现时添加 `role='alert'`。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：帮助文案精简为一句，复杂规则收进问号 Hint 气泡
- **推荐（Do）**：错误文案直接给出可操作修复建议
- **禁止（Don't）**：禁止在表单下方堆叠大段多行规则说明
