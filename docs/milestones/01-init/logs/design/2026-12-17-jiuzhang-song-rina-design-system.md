# 设计系统与基础组件拆分设计

- 角色：设计
- 人员：Rina
- 里程碑：01-init

## 2026-12-17 20:04 产出设计系统与 12 个基础组件（独立文件夹 + 文档 + SVG）

- 分支：master
- 状态：已完成｜产出 `design/design-system/`（总览文档 + 2 张核心令牌 SVG）及 `design/components/` 下 12 个基础组件独立目录（各含 `设计说明.md` 与 `<component>.svg`），并同步更新 `设计规范.md` 索引｜设计阶段交付物已完备，待用户审阅或交接开发｜等待用户确认下一步

### 过程

应用户要求，在已定稿的当代平面 / 字体标本设计网站原型（`rinova-foundry-web.html`）基础上，沉淀系统化的设计系统与可按组件反查的基础组件库：

- **设计系统（`design/design-system/`）**：编写 `设计系统.md` 明确浅色 / INVERT 反色双套色彩令牌、双字体排版阶梯、8px 基准间距、0px 锐利直角与 1px 建筑网格、Z-Index 层级、动效曲线与无障碍焦点约束，并配套产出 `color-tokens.svg` 与 `typography-grid.svg` 两张高对比视觉规范图。
- **基础组件库（`design/components/`）**：按「每个组件一个英文文件夹，内含 `设计说明.md` 与 `<component>.svg`」原则，完成全部 12 个核心组件拆分：`button`、`input`、`tag`、`tabs`、`glyph-cell`、`projection-stage`、`drawer`、`modal`、`banner`、`batch-bar`、`popover`、`toast`。全部 14 份 SVG 均已通过 XML 结构校验。
- **主文档索引同步**：在 `docs/milestones/01-init/设计规范.md` 中新增「设计系统与基础组件索引」总览表，逐条链接各组件的设计说明与 SVG 视觉稿，便于开发直接查阅实现。

### 改动文件

- `docs/milestones/01-init/设计规范.md`
- `docs/milestones/01-init/design/design-system/设计系统.md`
- `docs/milestones/01-init/design/design-system/color-tokens.svg`
- `docs/milestones/01-init/design/design-system/typography-grid.svg`
- `docs/milestones/01-init/design/components/button/{设计说明.md,button.svg}`
- `docs/milestones/01-init/design/components/input/{设计说明.md,input.svg}`
- `docs/milestones/01-init/design/components/tag/{设计说明.md,tag.svg}`
- `docs/milestones/01-init/design/components/tabs/{设计说明.md,tabs.svg}`
- `docs/milestones/01-init/design/components/glyph-cell/{设计说明.md,glyph-cell.svg}`
- `docs/milestones/01-init/design/components/projection-stage/{设计说明.md,projection-stage.svg}`
- `docs/milestones/01-init/design/components/drawer/{设计说明.md,drawer.svg}`
- `docs/milestones/01-init/design/components/modal/{设计说明.md,modal.svg}`
- `docs/milestones/01-init/design/components/banner/{设计说明.md,banner.svg}`
- `docs/milestones/01-init/design/components/batch-bar/{设计说明.md,batch-bar.svg}`
- `docs/milestones/01-init/design/components/popover/{设计说明.md,popover.svg}`
- `docs/milestones/01-init/design/components/toast/{设计说明.md,toast.svg}`
- `docs/milestones/01-init/logs/design/2026-12-17-jiuzhang-song-rina-design-system.md`
