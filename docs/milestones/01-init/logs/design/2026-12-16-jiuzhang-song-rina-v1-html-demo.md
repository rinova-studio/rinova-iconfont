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

## 2026-12-16 22:22 推翻三栏后台结构，重构「静谧工坊」单列留白版 HTML Demo

- 分支：master
- 状态：已完成｜产出 `rinova-atelier-demo.html`（暗夜琥珀 / 静谧柔白双主题可切换，单列画廊留白 + 按需滑出检查器）｜待用户评审并确认方向｜等待用户反馈

### 过程

复盘此前 A–F 六套方案未被看上的根本原因：尽管替换了配色与材质，但骨架全部停留在“左侧栏 + 中间网格 + 右侧常驻大面板”的三栏后台模式，视觉拥挤、缺少留白与克制感，且常驻的“演示控制台”破坏了成品氛围。

本次彻底推翻三栏结构，回归极简克制与 Rinova 家族视觉语言：

- **单列大留白画廊架构**：去掉常驻左侧栏和常驻右侧检查器，主视图只保留 58px 极简顶栏、清晰的标题与操作区，以及呼吸感充足的「静谧网格卡片」，让图标图形本身成为绝对主角。
- **按需滑出的光学检查器**：点击任意图标才从右侧顺滑滑出抽屉（`Esc` 或点击遮罩即收起），内部提供「字体效果 / 原始 SVG」对照舞台、图形缩放/位移/旋转/翻转微调、多色转单色与来源追溯。
- **暗夜琥珀 & 静谧柔白双主题**：默认采用 `#09090B` 深曜石 + `#F4F4F6` 银白 + `#E8A855` 暖琥珀（与 Rinova 家族一脉相承），右上角 `☀ / ☾` 一键切换为 `#F7F6F3` 静谧柔白 + 暖铜金；角色切换与离线模拟收敛进头像菜单，界面保持纯粹。

### 改动文件

- `docs/milestones/01-init/design/rinova-atelier-demo.html`
- `docs/milestones/01-init/logs/design/2026-12-16-jiuzhang-song-rina-v1-html-demo.md`

## 2026-12-16 22:32 按「设计网站」定位重塑视觉：Showcase + 实时 Playground 版

- 分支：master
- 状态：已完成｜产出 `rinova-design-showcase.html`（设计官网式 Hero 陈列 + 实时交互测试台 + 鼠标聚光灯画廊卡片）｜待用户评审设计风格｜等待用户反馈

### 过程

针对用户强调的「这是设计网站，要有设计风格」，跳出工具后台范式，以当代创意设计网站（Framer / Iconoir / Linear Showcase）标准重塑：

- **开屏双栏设计陈列 Hero**：左侧为大字号渐变排印与版本/交付摘要，右侧内置「实时字体测试台（Interactive Specimen Tester）」，支持直接输入预览文案、实时切换色板和字号。
- **鼠标聚光灯画廊卡片**：卡片悬停时触发跟随鼠标的微光 Spotlight 与图标抬升，底部轻盈浮出「复制 Class / 微调」快捷胶囊。
- **暗黑光影展馆 & 美术馆暖白双主题**：支持一键切换两种极具设计网站辨识度的氛围质感。

### 改动文件

- `docs/milestones/01-init/design/rinova-design-showcase.html`
- `docs/milestones/01-init/logs/design/2026-12-16-jiuzhang-song-rina-v1-html-demo.md`

## 2026-12-16 22:39 转向当代平面/字体设计网站风：Specimen 标本陈列版

- 分支：master
- 状态：已完成｜产出 `rinova-foundry-web.html`（Dinamo / Pangram Pangram 当代平面字体官网风格，石膏白 + 墨黑 + 国际克莱因蓝、一键反色、实时悬停 96px 投影台与建筑感反色矩阵）｜待用户评审并确认方向｜等待用户反馈

### 过程

彻底舍弃圆角阴影卡片与“AI 渐变光晕”套路，以国际一线独立字体与平面设计网站（Dinamo Typefaces / Pangram Pangram / Swiss Graphic Specimen）的编排语言重塑：

- **色彩与平面语言**：采用石膏纸白（`#F4F4F1`）+ 极墨黑（`#0B0B0C`）+ 国际克莱因蓝（`#0038FF`）高对比组合，0px 利落直角、1px 建筑感网格分割线，顶部内置一键 **INVERT（墨黑反色）** 切换。
- **开屏标本舞台（Hero Specimen Stage）**：左侧超大字号紧字距排印与版本元信息，右侧为「实时投影放大镜」——鼠标滑过下方任意图标即实时 96px 居中投射并同步刷新 Unicode / 来源 / 状态读数。
- **排印标尺与反色矩阵**：工具栏以无圆角通栏排印控制条呈现（分组切换、搜索、字号标尺、背景底色与多选批量）；图标网格采用 1px 建筑矩阵，悬停瞬间整格反转为高对比克莱因蓝/墨黑，点击滑出精密制图抽屉完成光学微调、多色转单色、发布与在线图标库浏览。

### 改动文件

- `docs/milestones/01-init/design/rinova-foundry-web.html`
- `docs/milestones/01-init/logs/design/2026-12-16-jiuzhang-song-rina-v1-html-demo.md`

## 2026-12-16 22:49 定稿完整版原型并产出正式《设计规范》

- 分支：master
- 状态：已完成｜用户确认采用当代平面/字体标本设计网站方案，已补全 `rinova-foundry-web.html` 的 V1.0（R01–R26）全流程交互并产出 `docs/milestones/01-init/设计规范.md`｜设计阶段交付物齐备，等待用户确认是否交接至开发角色｜询问用户是否继续交接开发

### 过程

用户拍板采用 `rinova-foundry-web.html` 视觉方向后，完成首版设计阶段正式交付：

- **补全官方交互原型（`design/rinova-foundry-web.html`）**：保持石膏纸白 + 极墨黑 + 国际克莱因蓝、一键 INVERT 反色、实时 96px 投影台与建筑感反色矩阵不变，补齐 R01–R26 全流程交互（首次初始化/登录与停用账号拦截、个人资料与密码校验、项目归档/永久删除二次确认/单项目备份导入导出、SVG 上传/粘贴与多色/重图/中文词典/脚本拦截校验、单图光学微调与「仅 SVG」保留编码、跨分页多选批量操作与批量下载、字体生成配置与 CSS 实时预览、三步发布向导与失效引用二次确认、多来源图标库个人范围与离线降级、管理员成员/图标源同步/整站备份恢复）。
- **编写正式《设计规范》（`docs/milestones/01-init/设计规范.md`）**：沉淀完整的浅色/反色 Design Tokens、排版阶梯、0px 几何与网格秩序、核心页面组件规格、R01–R26 交互约束映射表与开发交接清单。

### 改动文件

- `docs/milestones/01-init/design/rinova-foundry-web.html`
- `docs/milestones/01-init/设计规范.md`
- `docs/milestones/01-init/logs/design/2026-12-16-jiuzhang-song-rina-v1-html-demo.md`
