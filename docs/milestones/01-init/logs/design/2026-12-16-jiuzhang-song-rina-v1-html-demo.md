# 首版整体项目 HTML Demo 设计

- 角色：设计
- 人员：Rina
- 里程碑：01-init

## 2026-12-16 21:38 产出 V1.0 整体交互式 HTML Demo

- 分支：master
- 状态：已完成｜产出可直接离线打开的 V1.0 全流程交互式 HTML Demo，覆盖 M1–M5 全部 26 项需求｜待用户评审视觉与交互方向后补充 `设计规范.md`｜用户确认后继续完善或交接开发

### 过程

基于已确认的 `docs/milestones/01-init/需求文档.md` 及 `product/` 下的五份明细（`首版交付计划.md`、`图标导入与更新.md`、`草稿与版本发布.md`、`在线图标库.md`、`备份与恢复.md`），设计并产出了单文件离线自包含的交互式 HTML Demo：

- 视觉方向采用极简工作台风格（浅灰画布 `#FAFAFA` + 纯白卡片 + 1px 细边框 + 黑白主操作与克制的语义色），避免干扰图标图形本身。
- 左侧边栏内置「演示控制台」，支持一键切换管理员（Rina）、项目创建者（林溪）、普通成员（陈默）、首次部署初始化页、登录页（含停用账号校验）以及「模拟断开外网」开关，便于直接验收全部权限与断网边界。
- 完整覆盖共享项目列表、项目工作台（分组侧栏、预览调节、右侧检查器、单图实时缩放/位移/旋转/翻转与恢复默认、多色转单色与按需分配 Unicode、批量操作、本地 SVG 上传/粘贴校验与样本一键测试、三步发布向导与失效引用二次确认、版本历史与 ZIP 目录预览、字体生成配置、归档与二次确认永久删除、单项目备份导入/覆盖）、多来源图标库（跨库搜索、个人搜索范围、离线回退）以及管理员后台（成员账号、Iconify 启用与离线/定时同步、自定义源、整站备份与自动备份回退）与个人资料页。

待用户审阅 Demo 并确认视觉与交互后，再沉淀正式 `设计规范.md` 交接开发。

### 改动文件

- `docs/milestones/01-init/design/rinova-iconfont-demo.html`
- `docs/milestones/01-init/logs/design/2026-12-16-jiuzhang-song-rina-v1-html-demo.md`

## 2026-12-16 21:46 产出 3 套不同视觉方向的交互式 HTML Demo 供对比选型

- 分支：master
- 状态：已完成｜产出方案 A（瑞士字铸工坊）、方案 B（暗黑精密仪器）、方案 C（极简白昼画布）三套差异化视觉方向 Demo｜待用户挑选其一后，再基于选定风格补全 V1.0 全流程交互与 `设计规范.md`｜等待用户选择方向

### 过程

首版 Demo 偏通用后台样式，用户反馈缺乏设计感。据此重新探索并产出 3 套视觉气质、信息架构与表面质感截然不同的高完成度交互 Demo，均保留核心字形预览、单图光学微调、多色转单色、角色切换与离线模拟：

- **方案 A（瑞士字铸工坊）**：暖纸底色（`#F5F2EB`）+ 衬线标题与等宽索引 + 1px 建筑感字形标本矩阵 + 朱红（`#D94125`）克制点缀 + 右侧含 Cap-Height / Baseline 辅助线的制图检查器。
- **方案 B（暗黑精密仪器）**：深碳黑画布（`#0A0B0D`）+ 极窄 60px 左侧图标轨 + 顶部 `⌘K` 命令栏 + 点阵微光字形瓦片 + 冰蓝（`#38BDF8`）精密仪表盘读数与微调器。
- **方案 C（极简白昼画布）**：浅雾底色（`#EEF1F6`）+ 圆角悬浮三岛布局（侧栏/主画布/检查器独立成岛）+ 毛玻璃顶栏 + 钴蓝（`#3B5BDB`）与轻盈弹簧悬停反馈。

### 改动文件

- `docs/milestones/01-init/design/demo-a-swiss-foundry.html`
- `docs/milestones/01-init/design/demo-b-obsidian-studio.html`
- `docs/milestones/01-init/design/demo-c-daylight-canvas.html`
- `docs/milestones/01-init/logs/design/2026-12-16-jiuzhang-song-rina-v1-html-demo.md`

## 2026-12-16 21:58 补充方案 D（新粗野主义）与方案 E（玻璃拟态空间桌面）HTML Demo

- 分支：master
- 状态：已完成｜补齐方案 D 与方案 E 两套可离线交互 Demo，当前共 5 套差异化风格供用户对比选型｜待用户确定最终视觉方向后进入完整版细化与 `设计规范.md` 编写｜等待用户选择方向

### 过程

应用户要求补充「新粗野主义 / 平面海报感」与「玻璃拟态 / 空间桌面感」两套直观可体验的 HTML Demo：

- **方案 D（新粗野主义 / 平面海报感）**：奶油波点底色（`#FFF9EE`）+ 2px 纯黑实线边框与硬边偏移投影 + 明黄/钴蓝/薄荷绿/珊瑚橙海报色块分区；图标预览槽严格保持纯白，确保多色与单色图形均不受背景干扰。
- **方案 E（玻璃拟态 / 空间桌面感）**：柔和氛围渐变底色 + 多层高透磨砂玻璃面板（`backdrop-filter: blur(26px) saturate(180%)` + 1px 顶部白色高光描边）+ 桌面窗口式顶部全局 `⌘K` Spotlight 搜索条。

### 改动文件

- `docs/milestones/01-init/design/demo-d-neobrutalism.html`
- `docs/milestones/01-init/design/demo-e-spatial-glass.html`
- `docs/milestones/01-init/logs/design/2026-12-16-jiuzhang-song-rina-v1-html-demo.md`

## 2026-12-16 22:12 补充方案 F（Figma UI3 专业画布工具风）HTML Demo

- 分支：master
- 状态：已完成｜产出 Figma UI3 风格交互式 Demo（含浅/深画布切换与 Design / Dev Mode 双模式切换）｜待用户对比选定最终方向后进入完整版打磨与 `设计规范.md` 编写｜等待用户选择方向

### 过程

应用户要求产出 Figma UI3 风格方案（`demo-f-figma-studio.html`）：

- 中央采用全幅微点阵无限画布，图标分组以 Figma Section + 白色画板卡片呈现；选中图标时显示经典的 `#0D99FF` 选框与四角白底控制点。
- 左右为圆角悬浮面板：左侧承接版本 Pages 与分组 Sections，右上角支持一键切换 Figma 浅色 / 深色画布；右侧检查器采用高密度 28px 紧凑属性框（`X / Y / S / R`）。
- 底部居中悬浮 UI3 操作坞，内置 **`</> Dev Mode`** 绿色开关：开启后选框与主色调切为 `#14AE5C`，右侧面板自动切为开发者引用视图（HTML Class、CSS Unicode、来源追溯与 ZIP 下载），贴合设计师与开发者双角色协作场景。

### 改动文件

- `docs/milestones/01-init/design/demo-f-figma-studio.html`
- `docs/milestones/01-init/logs/design/2026-12-16-jiuzhang-song-rina-v1-html-demo.md`
