# 03 · 多行文本域（Textarea）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/textarea`
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c03)

---

## 1. 定位与核心业务场景
项目简介编辑、发布新版本更新说明、「+ 添加图标」抽屉中的粘贴 SVG 源码模式。

## 2. 矢量设计稿（SVG Spec Sheet）

![03 Textarea 设计稿](../svg/03-textarea.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **文本容器（Textarea）** | min-height: 82px；padding: 10px 12px；line-height: 1.55；仅允许 resize: vertical |
| **底部计数字段（Counter）** | 右下角 11px 等宽数字（如 `32 / 200`），超出上限前切至 `--amber` / `--danger` |
| **源码模式（Code Mode）** | 自动切换 `--code-bg` 底色、`--code-ink` 字色与 `--mono` 11.5px 等宽字体 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 默认文本模式 | `--bg` | `--ink` | `--line-strong` | Focus 切 `--accent` |
| SVG 源码模式 | `--code-bg` | `--code-ink` | `--line-strong` | 夜间自动提亮字色 |
| 错误态 | `--bg` | `--ink` | `--danger` | 边框与内阴影同步变红 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `modelValue` | `string` | `''` | 多行文本内容 |
| `codeMode` | `boolean` | `false` | 启用 SVG 源码等宽模式并关闭拼写检查 `spellcheck='false'` |
| `maxLength` | `number` | `undefined` | 开启底部等宽字数计数器 |
| `rows` | `number` | `4` | 默认可见行数 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
关联 `<label>` 与 `aria-describedby`；源码模式设置 `spellcheck='false'` 避免红色波浪线干扰 SVG 代码阅读。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：粘贴 SVG 源码场景务必开启 `codeMode`
- **推荐（Do）**：版本更新说明标注选填并给出清晰占位示例
- **禁止（Don't）**：禁止水平拉伸（`resize: both`）破坏表单列对齐
