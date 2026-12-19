# 09 · 滑块（Slider）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/slider`（重点定制 · 彻底替代原生 `input[type='range']`）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c09)

---

## 1. 定位与核心业务场景
吸顶标尺「预览字号调节（20px–48px）」、单图编辑抽屉「光学等比缩放（60%–140%）」。

## 2. 矢量设计稿（SVG Spec Sheet）

![09 Slider 设计稿](../svg/09-slider.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **轨道（Track）** | height: 4px；背景 `var(--bg-well)` + `1px solid var(--line)` |
| **激活填充（Range）** | 高度覆盖轨道，填充 `var(--accent)` |
| **方形滑块（Thumb）** | 12×12px 0px 正方形；纯白底 + `2px solid var(--accent)`，悬停/聚焦实心主色并放大至 1.15 倍 |
| **等宽读数（Readout）** | 右侧固定最小宽 44px 右对齐等宽数字（`32px` / `100%`），严禁数值变化引起抖动 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 未填充轨道 | `--bg-well` | — | `--line` | 4px 高度 |
| 已填充进度 | `--accent` | — | `--accent` | 实时跟随数值 |
| 滑块手柄 | `--bg` → `--accent` | — | `--accent` | 12×12px 0px 方块 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `modelValue` | `number` | 必填 | 当前数值 |
| `min / max / step` | `number` | `0 / 100 / 1` | 范围与步进精度 |
| `unit` | `string` | `''` | 右侧读数单位（`px` / `%`） |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
`role='slider'` + `aria-valuemin` / `aria-valuemax` / `aria-valuenow` / `aria-label`；支持指针拖拽、`←`/`→`/`↑`/`↓` 步进微调与 `Home`/`End` 跳至极值。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：右侧必须配备等宽 `tabular-nums` 实时数值读数
- **推荐（Do）**：支持点击轨道任意位置直接跳转
- **禁止（Don't）**：严禁使用浏览器原生 `input[type='range']`
