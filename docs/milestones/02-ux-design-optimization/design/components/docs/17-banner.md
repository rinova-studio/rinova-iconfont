# 17 · 通栏状态提示条（Banner）

- **所属分类**：容器、导航与反馈组件
- **底座映射**：`shadcn-vue/alert`（通栏 4px 左实线变体）
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c17)

---

## 1. 定位与核心业务场景
顶栏下方「内网离线运行模式」全局横幅、已归档项目只读提示横幅（带解除归档入口）、外部图标库首次联网隐私告知条、发布失效引用警告条。

## 2. 矢量设计稿（SVG Spec Sheet）

![17 Banner 设计稿](../svg/17-banner.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **提示条容器** | padding: 11px 14px；1px solid var(--line) + 左侧 `4px` 语义实线；0px 直角 |
| **主体文案** | 12px / line-height: 1.5；首句加粗点明核心状态 |
| **右侧操作区（可选）** | 轻量按钮（如「已知晓」「解除归档」），与文案保持 12px 间距 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| Info 信息 | `--accent-soft` | `--ink` | 左 `4px --accent` | 隐私告知/引导提示 |
| Warn 离线/归档 | `--warn-soft` | `--ink` | 左 `4px --warn` | 离线运行/归档只读 |
| Danger 危险 | `--danger-soft` | `--danger` | 左 `4px --danger` | 失效引用/不可逆警示 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `tone` | `'info' | 'warn' | 'danger'` | `'info'` | 语义级别 |
| `dismissible` | `boolean` | `false` | 是否允许单次关闭（隐私告知条开启，离线横幅关闭） |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
警告与错误横幅使用 `role='alert'`，普通信息提示使用 `role='status'`。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：文案控制在 1–2 行内，清晰告知当前可用能力与受限范围
- **禁止（Don't）**：禁止在单页同时堆叠超过 2 条通栏横幅
