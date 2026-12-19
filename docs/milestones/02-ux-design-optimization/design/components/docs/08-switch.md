# 08 · 开关（Switch）

- **所属分类**：基础原语与表单控件
- **底座映射**：`shadcn-vue/switch`（重点定制 · 0px 轨道与方形滑块）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c08)

---

## 1. 定位与核心业务场景
平台管理「离线同步总开关」、即时生效的预览辅助开关。

## 2. 矢量设计稿（SVG Spec Sheet）

![08 Switch 设计稿](../svg/08-switch.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **轨道（Track）** | 44×24px 严格 0px 直角；padding: 2px；1px solid 边框 |
| **滑块（Thumb）** | 18×18px 纯白 `#FFFFFF` 实心方块；开启态 `translateX(20px)`，缓动 `180ms cubic-bezier(0.16, 1, 0.3, 1)` |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 关闭态 Off | `--bg-well` | #FFFFFF 滑块 | `--line-strong` | 柔和凹槽底 |
| 开启态 On | `--accent` | #FFFFFF 滑块 | `--accent` | 随三色系与夜间模式联动 |
| 禁用态 Disabled | `--bg-well` | #FFFFFF 滑块 | `--line` | `opacity: 0.40` |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `checked` | `boolean` | `false` | 开关状态 |
| `disabled` | `boolean` | `false` | 禁用态 |
| `label / description` | `string` | `''` | 右侧主标题与即时运行状态副文 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
`role='switch'` + `aria-checked='true' | 'false'`；支持 `Space` / `Enter` 切换，状态变更时配合 Toast 或状态文案即时反馈。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：仅用于点击后即时生效的二元系统开关
- **推荐（Do）**：右侧清晰标明当前生效状态（如联网在线/内网离线）
- **禁止（Don't）**：需要点击「保存」才生效的表单勾选请使用 Checkbox 而非 Switch
- **禁止（Don't）**：禁止使用胶囊圆角轨道
