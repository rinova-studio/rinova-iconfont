# 添加服务商弹窗 · 正式设计稿目录

- 状态：方案 A 已定稿，可交接开发实施
- 详细规范：[添加服务商弹窗设计说明](../添加服务商弹窗设计说明.md)
- 平台基线：[设计规范](../../设计规范.md)
- 离线交互预览：零构建依赖，直接在浏览器以 `file://` 打开定稿演示 [demo-a-ledger-tabs.html](demo-a-ledger-tabs.html)。

## 交互演示文件

| 文件 | 状态 | 说明 |
| --- | --- | --- |
| [demo-a-ledger-tabs.html](demo-a-ledger-tabs.html) | **已定稿（唯一采用）** | 方案 A · 底线分栏式：`580px` 弹窗 + 全宽 `3px` 底线页签 + 2×3 `1px` 共边厂商矩阵 + 自动匹配协议 + 可编辑 Base URL 与一键恢复默认 + 自定义本机快捷模板 |
| [demo-b-segmented-split.html](demo-b-segmented-split.html) | 备选留档 | 方案 B · 卡槽双栏式（评审对比留档，不作为实施依据） |
| [demo-c-foundry-deck.html](demo-c-foundry-deck.html) | 备选留档 | 方案 C · 色块铭牌式（评审对比留档，不作为实施依据） |

## 纯矢量可编辑视觉稿 SVG（`svg/`）

全部 3 张 SVG 均为纯矢量可编辑稿（零 `<image>` 截图嵌入、严格 `0px` 直角、`1px` 连续发丝线、语义化 `<g id="...">` 分组、可编辑 `<text>`）：

| 视觉稿 | 画布尺寸 | 覆盖内容 |
| --- | --- | --- |
| [01-modal-anatomy-and-preset-tab.svg](svg/01-modal-anatomy-and-preset-tab.svg) | `1600 × 1080` | 方案 A 1:1 弹窗结构解剖、「映射服务商」默认态、尺寸标红、焦点层次与核心规格速查表 |
| [02-states-and-custom-tab.svg](svg/02-states-and-custom-tab.svg) | `1600 × 1060` | Base URL 已自定义修改态（含重名自动编号与激活恢复默认）、未选厂商空态、表单校验错误态及「自定义」页签与 `RSelect` 6 项选项规范 |
| [03-themes-logos-and-responsive.svg](svg/03-themes-logos-and-responsive.svg) | `1600 × 1060` | 6 家已审核厂商矢量徽标日/夜色值矩阵、三套色盘 × 日夜六态联动与 `390px` 移动端贴底弹窗适配 |

## 生产实现提醒

- 交互演示顶部的「设计评审 · 非生产」控台（方案切换、状态预设、三色点、夜间与 `390px` 切换）**仅用于设计评审，严禁带入生产代码**。
- 开发实施须基于现有 `RModal` / `RInput` / `RSelect` 及 `apps/web/src/assets/tokens.css` 落地，详细口径见 [添加服务商弹窗设计说明](../添加服务商弹窗设计说明.md)。
