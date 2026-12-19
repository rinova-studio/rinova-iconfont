# 16 · 页签导航（Tabs）

- **所属分类**：容器、导航与反馈组件
- **底座映射**：`shadcn-vue/tabs`（下划线建筑样式）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c16)

---

## 1. 定位与核心业务场景
项目工作台三视图（图标草稿 / 版本管理 / 项目设置）、平台管理三 Tab（成员账号管理 / 备份与恢复 / 离线同步设置）、单图编辑抽屉内轻量页签。

## 2. 矢量设计稿（SVG Spec Sheet）

![16 Tabs 设计稿](../svg/16-tabs.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **页签栏（TabsList）** | 底部 `1px solid var(--line)` 通栏基准线 |
| **页签项（TabsTrigger）** | padding: 9px 14px；12.5px；激活态底部 `2.5px solid var(--accent)` 重叠于基准线之上 |
| **数量角标（可选）** | 紧随文案右侧，使用紧凑 `Tag(mono)` 展示图标数或版本数 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 未激活页签 | `transparent` | `--ink-2` | `transparent` | Hover 切 `--ink` |
| 激活页签 | `transparent` | `--accent` | `2.5px --accent` 底线 | font-weight: 600 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `modelValue` | `string` | 必填 | 当前激活 Tab Key（平台管理默认激活第 1 项） |
| `items` | `TabItem[]` | 必填 | 含 `key`, `label`, `count` |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
`role='tablist'` + `role='tab'` + `aria-selected` + `role='tabpanel'`；支持 `←`/`→` 切换页签。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：平台管理默认激活第一个 Tab（成员账号管理），杜绝默认高亮中间 Tab 的错位感
- **禁止（Don't）**：一级工作台 Tab 严禁超过 4 项
