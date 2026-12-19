# 15 · 轻量下拉菜单（Popover / DropdownMenu）

- **所属分类**：容器、导航与反馈组件
- **底座映射**：`shadcn-vue/popover` & `shadcn-vue/dropdown-menu`
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c15)

---

## 1. 定位与核心业务场景
顶栏当前成员菜单（个人资料/退出登录）、项目管理行末 `⋯` 收纳菜单、项目工作台面包屑「项目快速切换器」。

## 2. 矢量设计稿（SVG Spec Sheet）

![15 Popover / DropdownMenu 设计稿](../svg/15-popover-menu.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **菜单面板** | min-width: 196px；`z-index: 65`；`1px solid var(--line-strong)`；0px 直角 |
| **菜单项（Item）** | padding: 9px 13px；12.5px；Hover 切 `--bg-subtle` + `--accent` 文字 |
| **分割线与危险项** | 1px `var(--line)` 分割线将常规动作与底部危险动作（永久删除、退出登录）隔离 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 面板 | `--bg` | `--ink` | `--line-strong` | `z-index: 65` |
| 危险菜单项 | `transparent` → `--danger-soft` | `--danger` | — | 置于分割线下方 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `align` | `'start' | 'end'` | `'start'` | 对齐触发按钮边缘 |
| `items` | `MenuItem[]` | 必填 | 支持图标、快捷键、分割线、禁用与危险标记 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
`role='menu'` + `role='menuitem'`；支持 `↑`/`↓` 遍历、`Enter` 执行、点击外部区域与 `Esc` 自动关闭。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：将列表行末低频管理动作收敛进 `⋯` 菜单，避免每行铺满 5–6 个按钮
- **禁止（Don't）**：禁止在轻量菜单内嵌套二级弹出子菜单
