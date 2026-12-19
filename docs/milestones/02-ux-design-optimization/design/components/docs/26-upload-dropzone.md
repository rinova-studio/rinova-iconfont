# 26 · SVG 拖拽上传区（UploadDropzone）

- **所属分类**：站点业务通用组件
- **底座映射**：站点核心业务组件
- **返回索引**：[`组件设计规范.md`](../组件设计规范.md) · [`设计系统.md`](../../../设计系统.md) · [`可交互演练台`](../component-showcase.html#c26)

---

## 1. 定位与核心业务场景
统一「+ 添加图标」抽屉本地 SVG 拖拽入库、项目管理导入单项目备份、平台管理上传整站恢复包。

## 2. 矢量设计稿（SVG Spec Sheet）

![26 UploadDropzone 设计稿](../svg/26-upload-dropzone.svg)

## 3. 解剖结构与尺寸规范（Anatomy & Measurements）

| 结构部件 | 精确尺寸与排版规范 |
| :--- | :--- |
| **拖拽区域（Dropzone）** | `1.5px dashed var(--line-strong)`；背景 `var(--bg-subtle)`；padding: 24px 18px；0px 直角 |
| **拖入高亮态（DragOver）** | 边框切至 `var(--accent)`，底色切至 `var(--accent-soft)` |
| **安全拦截态（Blocked）** | 检测到 `<script>` 或内联事件处理器时边框切红 `var(--danger)`，底色 `var(--danger-soft)`，自动禁用确认入库按钮 |

## 4. 设计令牌绑定表（Token Bindings · 适配 6 态主题）

| 变体 / 状态 | 背景 Token | 文字 / 图标 Token | 边框 / 指示线 Token | 补充说明 |
| :--- | :--- | :--- | :--- | :--- |
| 默认态 | `--bg-subtle` | `--ink` / `--ink-3` | `1.5px dashed --line-strong` | 支持点击与拖拽 |
| 拖入/校验通过 | `--accent-soft` | `--accent` | `1.5px dashed --accent` | 自动展示离线中文转英文标识结果 |
| 安全净化拦截 | `--danger-soft` | `--danger` | `1.5px dashed --danger` | 阻断入库并给出中文说明 |

## 5. `shadcn-vue` 属性与 API 约定（Props）

| 属性名 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `accept` | `string` | `'.svg'` | 允许的文件类型 |
| `multiple` | `boolean` | `true` | 支持单文件/多文件批量拖拽 |
| `status` | `'idle' | 'drag' | 'valid' | 'blocked'` | `'idle'` | 对应四种视觉反馈态 |

## 6. 键盘交互与无障碍契约（Keyboard & ARIA）
区域可 `Tab` 聚焦并按 `Enter`/`Space` 唤起系统文件选择器；拦截提示使用 `role='alert'`。

## 7. 研发落地红线（Do / Don't）
- **推荐（Do）**：拖入中文文件名后即时展示离线词典转换出的英文标识预览
- **推荐（Do）**：多色 SVG 自动标记「仅 SVG」并提示
- **禁止（Don't）**：禁止在检测到危险脚本时仍允许点击「确认入库」
