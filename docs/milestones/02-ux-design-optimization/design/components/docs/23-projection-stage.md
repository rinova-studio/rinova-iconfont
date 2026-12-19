# 23 · 光学制图投影台（ProjectionStage）

- **所属分类**：站点业务通用组件
- **底座映射**：站点核心业务组件
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c23)

---

## 1. 定位与核心业务场景
首页 Hero 右侧 156px 制图台、单图只读/编辑抽屉上半区 176px 光学微调舞台。

## 2. 矢量设计稿（SVG Spec Sheet）

![23 ProjectionStage 设计稿](../svg/23-projection-stage.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **顶部控制条** | 「调整后 SVG / 原始 SVG」分段切换器 + 「安全基准线」自定义 Checkbox |
| **176×176px 投影舞台** | 纯白底 + `1px solid var(--line-strong)`；内嵌圆/方 24×24 安全基准虚线与十字中轴线 |
| **组件实景预览条** | 右侧或下方同步渲染主操作按钮、菜单项、图标按钮三种真实 UI 上下文比例 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 舞台与基准线 | `--bg` | `--ink` | `--line-strong` | 基准线 `rgba(--accent-rgb, 0.22–0.32)` |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `svg / originalSvg` | `string` | 必填 | 调整后与原始 SVG 源码 |
| `showKeylines` | `boolean` | `true` | 基准线开关 |
| `transform` | `OpticalTransform` | 默认居中 | 实时响应缩放、位移、旋转与翻转参数 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
基准线层设 `aria-hidden='true'`；切换调整后/原始态有清晰视觉状态反馈。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：微调滑块与方向键操作时 60fps 实时反馈至舞台与实景按钮预览
- **禁止（Don't）**：禁止仅展示孤立大图标而缺失 14–16px 真实组件比例验证
