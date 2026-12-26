# 顶栏品牌标识三版

- 角色：设计
- 人员：Rina
- 里程碑：05-planning
- 跳过环节：产品（Jove 直接给出设计要求，只做设计评审稿）

## 2026-12-24 05:59 三版顶栏标识与预览

- 分支：master
- 状态：三版 SVG 与预览已交付，待 Jove 评审选型。未替换正式产品，未交开发。

### 过程

按 Jove 的要求，把蓝底点阵 R、外围点阵和 Renovator Icon Font 字标合成完整 SVG。先按顶栏实际尺寸核对：原 24 点 R 在 36px 高时点距只有 1.1px，于是三版统一使用两两合并的 12 × 12 光学版，一格对应 2px。三版分别是：A 外围点阵收进蓝底、方角几何字一行排开；B 外围点阵在蓝底外形成光晕、圆形几何字两行叠排；C 外围点阵延展为 5 × 7 点阵字标。字形均为手工构造，不依赖字体文件。预览页复刻第五期图标广场顶栏，展示桌面和 390 手机的浅色、深色效果，并提供尺寸阶梯、构造网格和三种产品配色切换。预览自带样式，不依赖未提交的 final-demo。

### 改动文件

- `design/brand-lockup/` 下的 `README.md`、`index.html`、`build.mjs`、`renovator-a-plate.svg`、`renovator-b-nameplate.svg`、`renovator-c-matrix.svg`
- `design/README.md`：增加入口链接。该文件随整个 design 目录尚未纳入版本库，含其他会话的未提交内容，本步不提交。
- 本日志

### 检查结果

`node build.mjs --report` 通过，三版宽度：A 36px 高约 230px，B 40px 高约 158px，C 32px 高 244px。Chromium 离线检查：1440 × 900 和 390 × 800 下预览页无横向溢出、无控制台错误；390 手机顶栏三版均可容纳（scrollWidth 与 clientWidth 均为 388）。陶土配色下顶栏强调色切换，标识保持品牌蓝。系统深色下单独打开 SVG，背景转为深色，字色正确。

### 自检结果

已查看 1x 与 2x 顶栏截图和 4 倍构造图。修正了尺寸阶梯重叠、构造图溢出、窄屏溢出，以及系统深色下单独打开 SVG 时浅色字落在白底上的问题；A 版副字笔画由 1.5px 加粗到 1.6px。已知限制：C 版点阵字在 1x 屏读作细等线大写；B 版次行字高 8px。未在 Safari、Windows 或真机上检查。仅设计自检，未做正式验收。

## 2026-12-24 06:33 Rinova icon font 三种新点阵风格整体标识与最终版顶栏实景预览

- 分支：master
- 状态：已完成｜三套新点阵风格单 SVG、三版明暗对比页与最终版全页实景对照已交付至 `docs/milestones/05-planning/design/rinova-lockup/`，现版（`final-demo/` 与 `brand-lockup/`）原样保留未改动｜待 Jove 评审选型，未替换现版、未交开发｜下一负责人：用户评审选型后决定是否替换及交接开发

### 过程

按准确定义重做顶栏左上角整体品牌标识：基准锁定为 `final-demo` 最终整合版，页面其他部分不动；品牌名统一为 `Rinova icon font`（`R-I-N-O-V-A`），首字母 `R` 仅出现一次并由点阵图形承担，后直连 `inova` 与 `icon font`。三版全部跳出旧版「实心蓝底方块 + 块状分段 R」，每版均输出一份独立、无字体依赖、支持明暗模式与页面主题变量级联的完整 SVG：

- **A · 光学变径点阵**（`rinova-a-halftone.svg`）：无底框开放式 6 × 7 变径半调圆点 `R` + 瑞士圆形几何无衬线 `inova`（`i` 上圆点同色呼应）+ 轻体 `icon font` 单行横排。
- **B · 冲孔微方格铭牌**（`rinova-b-punchgrid.svg`）：5 × 6 锐角微方格冲孔栅格 `R`（浅灰空槽底格 + 实心方格 + 脚尖单枚主题色方点）+ 方肩切角工业 `inova` + 下层五格点阵游标与右端齐平的 `icon font` 双层铭牌。
- **C · 胶囊连脉点阵**（`rinova-c-capsule.svg`）：7 行圆点与圆头胶囊融合连脉字模贯通整词 `Rinova`（主题色点阵 `R` 衔接主字色点阵 `inova`）+ 双点分隔 + 圆头细线 `icon font`。

新建 `index.html`（复刻 `final-demo` 桌面 66px 与 390 手机 56px 实际顶栏，并排展示三版明暗模式、三套配色、固定品牌蓝对比、尺寸阶梯、构造网格及现版对照）与 `live-demo.html`（直接加载 `../final-demo/` 原页面资源，不改原文件，通过右下角评审条实时切换「现版 / A / B / C」及明暗配色）。

### 改动文件

- 新增 `docs/milestones/05-planning/design/rinova-lockup/`：`build.mjs`、`rinova-a-halftone.svg`、`rinova-b-punchgrid.svg`、`rinova-c-capsule.svg`、`index.html`、`live-demo.html`、`README.md`
- 更新 `docs/milestones/05-planning/design/README.md`：增加 `rinova-lockup/` 评审入口并保留原 `brand-lockup/` 历史入口（含其他会话未提交内容，未提交）
- 追加本日志

### 检查结果

- `node docs/milestones/05-planning/design/rinova-lockup/build.mjs --report` 通过：A 桌面 `197.8 × 34px` / 手机 `145.5 × 25px`；B 桌面 `95.7 × 42px` / 手机 `77.4 × 34px`；C 桌面 `209.1 × 34px` / 手机 `153.8 × 25px`。
- 节点校验确认三份 SVG 均为纯矢量路径（不含 `<text>`）、无障碍名称为 `Rinova icon font`、无拼写错误；`final-demo/` 与原 `brand-lockup/` 零改动。
- 未提交原因：工作区含其他会话的未提交改动，`docs/milestones/05-planning/design/README.md` 与本日志均为未跟踪文件且混有先前会话内容，按规则保留现场不提交、不 push。

### 自检结果

使用无头 Chrome 在 1x 与 2x DPI 下截图检视了三份独立 SVG（含系统深色自动适配）、`index.html` 完整页（桌面 66px 与 390 手机 56px 浅色/深色顶栏、尺寸阶梯、放大细节与现版对照）及 `live-demo.html` 实景页面（现版、A/B/C 日间/夜间与多配色）。首轮检视后迭代优化了四处细节：增大 A 版 `R` 核心点径以平衡 `inova` 视觉字重并拉开 `icon font` 词距；将 B 版下行 `icon font` 精确右对齐 `inova` 并柔化空槽底格透明度；重绘 C 版 `v`（双斜胶囊汇聚单点）与 `a`（开放单层胶囊体）彻底消除小尺寸拥挤感；修正 `live-demo.html` 评审条过渡闪烁与窄屏单行滚动及 `patchNode` 观察范围。未在 Safari、Windows 1x 屏或真机验证；仅设计自检，待 Jove 评审选型。

## 2026-12-24 06:51 B 铭牌精修

- 设计 · Rina · master。Jove 直接指定，仅精修 B 一版，跳过产品。rinova-lockup 新增 rinova-b-refined.svg、b-refined.html、24 张顶栏截图，更新目录 README。保留原 B，未改 final-demo、生产代码或其他品牌应用。
- 复用 mast-r.svg 白色点阵路径，XML 校验与现版一致。上行 R 仅一次，接 inova，保留 B 字形并增重，下行 ICONFONT 连排、五格对齐。
- Chromium 在原离线首页内存替换品牌，1440、390、320 宽，明暗、1× 和 2×。精修尺寸桌面 128 × 48、手机 106.67 × 40，R 分别为 36、30。顶栏未溢出。对照页两档各 13 图均解码，截图按 CSS 尺寸展示。1× 细点有融合，未验真机和 Safari。
- 待 Jove 评审，未交开发。原目录与日志为混合未跟踪工作，未暂存、提交或推送。

## 2026-12-24 06:52 B 透明底修订

- 设计 · Rina · master。按 Jove 更正移除精修 SVG 蓝底，主点跟随前景、外围点跟随主题。两层路径与 mast-r.svg 逐项一致，字标和布局保留。同步原对照页、README 和 12 张精修截图。
- Chromium 1440、390、320 明暗各 1×、2×，原对照页各档 13 图均加载，顶栏无溢出。1× 点阵较淡，2× 颗粒更清楚，未验真机。未改原 B、final-demo 或产品。待 Jove 评审，混合未跟踪目录未提交、未推送。

## 2026-12-24 06:57 B 双字形同屏评审

- 设计 · Rina · master。Jove 最新指示覆盖单版，跳过产品。rinova-b-refined.svg 沿用原 inova 字形并重绘实心 R，rinova-b-matrix.svg 用双列圆角方点重绘整词。透明底、单 R、下行 ICONFONT。更新 b-refined.html、README、实景 b-live.html 和 72 张两版顶栏图。原 B 与 final-demo 未改。
- Chromium 离线实景验证两版 × 三色 × 明暗 × 1440、390、320 × 1×、2×，R 实时取色与顶栏主色相同，顶栏未溢出。修正点阵 v 和预览重复模板后复核。原对照页三宽各 12 组图片解码、尺寸、页面宽度通过。独立 SVG 明暗、XML 名称、两页内联一致性通过。独立打开仅响应系统明暗，站点配色需内联。
- 未验真机与 Safari。待 Jove 选型，未交开发。混合未跟踪工作未暂存、提交、推送。

## 2026-12-24 07:00 共用顶栏选用第二版

- Rina · 设计 · master。Jove 选定第二版全点阵字标，已原样内联至 final-demo 共用顶栏，透明底，单 R 随主色。同步 studio.js、studio.css、预览、清单、设计索引与规范、选型说明及实景对照的切换逻辑，保留原对照入口。登录、页签、磁印未改。
- Chromium 原入口 1440、1024、768、390、360、320，1× / 2×，三色日夜，共 72 组，R 取色和图形高度正确，无顶栏横向溢出，草稿返回首页通过。未验真机。仅字标确认，整期需求待确认，未交开发，未改产品。混合未跟踪目录未提交、未推送。
