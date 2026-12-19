# 13 · 右侧抽屉（Drawer）

- **所属分类**：容器、导航与反馈组件
- **底座映射**：`shadcn-vue/sheet`（side='right'，0px 建筑面板）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c13)

---

## 1. 定位与核心业务场景
单图只读详情抽屉（460px）、单图编辑抽屉（460px，统一保存模型）、统一「+ 添加图标」三合一抽屉（720px）、「使用与安装指南」抽屉（720px）。

## 2. 矢量设计稿（SVG Spec Sheet）

![13 Drawer 设计稿](../svg/13-drawer.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **遮罩层（Overlay）** | `z-index: 75`；`rgba(23,28,38,0.34)` + `backdrop-filter: blur(2px)` |
| **抽屉主体（Panel）** | 宽 `460px`（标准）或 `720px`（宽版），`max-width: 96vw`，左侧 `1px solid var(--line-strong)` |
| **固定顶栏（Header）** | padding: 16px 20px；左侧标题 + 脏状态徽标，右侧关闭按钮 |
| **滚动内容区（Body）** | flex: 1; overflow-y: auto; padding: 20px |
| **固定底栏（Footer）** | 背景 `var(--bg-subtle)`；右对齐单一主操作按钮（如「保存更改」）与次操作 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 面板与顶栏 | `--bg` | `--ink` | `--line-strong` | `z-index: 75` |
| 固定底栏 | `--bg-subtle` | `--ink` | `--line` 顶线 | 内部 Select 走 `z-index: 80` |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `open` | `boolean` | `false` | 控制显隐 |
| `width` | `'460px' | '720px'` | `'460px'` | 双档标准宽度 |
| `dirty` | `boolean` | `false` | 为 true 时关闭或点遮罩触发未保存确认拦截 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
`role='dialog'` + `aria-modal='true'` + `aria-labelledby`；打开时锁定背景滚动并捕获焦点；`Esc` 优先关闭内部 Select 再关闭抽屉，关闭后焦点归还触发源。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：单图编辑抽屉底部严格收敛为唯一「保存更改」主按钮
- **推荐（Do）**：脏状态关闭必须拦截防误丢
- **禁止（Don't）**：禁止在 460px 抽屉内塞入双列复杂表单
- **禁止（Don't）**：禁止内部 Select 被抽屉 `overflow-y` 裁切
