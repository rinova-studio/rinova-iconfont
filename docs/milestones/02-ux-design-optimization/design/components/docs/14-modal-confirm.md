# 14 · 模态弹窗与二次确认（Modal / ConfirmDialog）

- **所属分类**：容器、导航与反馈组件
- **底座映射**：`shadcn-vue/dialog` & `shadcn-vue/alert-dialog`
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c14)

---

## 1. 定位与核心业务场景
新建项目弹窗、3 步发布新版本向导、未保存修改三选一拦截弹窗、删除分组二次确认、管理员永久删除已归档项目全名校验确认框。

## 2. 矢量设计稿（SVG Spec Sheet）

![14 Modal / ConfirmDialog 设计稿](../svg/14-modal-confirm.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **弹窗框体** | 宽 `480px`（确认框）/ `560px`（向导表单）；`1px solid var(--line-strong)`；0px 直角 |
| **头部 / 正文 / 底部** | 与 Drawer 保持一致的 16px/20px 间距与 `var(--bg-subtle)` 底栏 |
| **高危全名校验区** | 上方 `Banner(danger)` 不可逆警示 + 等宽输入框，输入与项目标识完全一致前禁用删除主按钮 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 遮罩与面板 | `--bg` | `--ink` | `--line-strong` | `z-index: 75` |
| 危险确认主按钮 | `--danger` | #FFFFFF | `--danger` | 校验未通过前 disabled |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `open` | `boolean` | `false` | 控制显隐 |
| `intent` | `'default' | 'warning' | 'danger'` | `'default'` | 区分常规表单、未保存拦截与高危删除 |
| `confirmKeyword` | `string` | `''` | 高危删除时要求用户输入的精确匹配文本 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
高危确认使用 `role='alertdialog'`；打开自动聚焦输入框或安全取消按钮；`Esc` 关闭确认框。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：未保存拦截弹窗明确提供「返回继续编辑」「放弃修改」「保存并继续」三选项
- **禁止（Don't）**：禁止用浏览器原生 `window.confirm()` / `window.alert()` 替代
