# 05 · 自定义下拉选择器（Select）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/select`（重点定制 · 彻底替代全站原生 `<select>`）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c05)

---

## 1. 定位与核心业务场景
项目使用页版本快照切换、外部图标来源筛选、单图编辑抽屉内切换所属分组、创建成员选择角色。

## 2. 矢量设计稿（SVG Spec Sheet）

![05 Select 设计稿](../svg/05-select.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **触发按钮（Trigger）** | height: 36px/30px；1px solid var(--line-strong)；左侧单行省略文本 + 右侧 14×14px 展开箭头 |
| **浮层面板（Content）** | 通过 Portal 挂载至 body，`z-index: 80`；max-height: 220px 滚动；1px solid var(--line-strong) + 建筑阴影 |
| **选项行（Item）** | padding: 8px 12px；1px solid var(--line) 底线；长文本单行截断；选中项 `--accent-soft` 底 + 右侧 `✓` |
| **空态占位（Empty）** | 无选项时居中显示 12px `var(--ink-3)` 提示（如「暂无可选分组」） |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 触发器默认/展开 | `--bg` | `--ink` | `--line-strong` → `--accent` | 展开态箭头旋转 180° |
| 选项悬停/键盘聚焦 | `--bg-subtle` | `--ink` | `--line` | 零延迟高亮 |
| 选项已选中 | `--accent-soft` | `--accent` | `--line` | font-weight: 600 + `✓` |
| 浮层层级 | `--bg` | — | `--line-strong` | `z-index: 80`（抽屉内穿透） |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `modelValue` | `string | number` | `undefined` | 当前选中值 |
| `options` | `SelectOption[]` | `[]` | 含 `label`, `value`, `disabled`, `mono` |
| `placeholder` | `string` | `'请选择'` | 未选态占位文字 |
| `emptyText` | `string` | `'暂无可选项'` | 空列表占位文案 |
| `collisionPadding` | `number` | `8` | 视口底部不足 220px 时自动向上翻转 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
严格实现 `role='combobox'` + `aria-expanded` + `role='listbox'` + `role='option'`；支持 `Enter`/`Space`/`↓` 展开，`↑`/`↓` 移动高亮，`Enter` 选中，`Esc` 收起并将焦点归还触发器。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：抽屉与弹窗内 Select 必须通过 Portal 渲染至 `z-index: 80`
- **推荐（Do）**：长版本名/来源名必须启用 `text-overflow: ellipsis`
- **禁止（Don't）**：全站严禁残留任何原生 `<select>` 标签
- **禁止（Don't）**：禁止弹出圆角菜单或系统默认蓝底选项
