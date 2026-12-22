# README 模板

文档根的入口文档固定叫 `README.md`，由{{owner.readme}}维护。

```markdown
# <名称>

<!-- @if has.module -->
- 位置：`<代码目录>`
- 类型：有界面 / 纯逻辑
<!-- @end -->
- 状态：进行中 / 稳定 / 维护
<!-- @if milestones -->
- 当前里程碑：<nn-topic>（没有就写「无」）
<!-- @end -->
- 更新时间：YYYY-MM-DD

## 定位

<解决什么问题、给谁用。>

## 当前形态

<读完能理解全部现状。写最终形态，不写过程。>

## 文档索引

| 文档 | 负责人 |
| --- | --- |
<!-- @if role.product -->
| `需求文档.md` | 产品 |
<!-- @end -->
<!-- @if role.design -->
| `设计规范.md` | 设计 |
<!-- @end -->
<!-- @if role.develop -->
| `接口契约.md` | 开发 |
| `架构设计.md` | 开发 |
<!-- @end -->
<!-- @if role.test -->
| `测试用例.md` | 测试 |
<!-- @end -->
<!-- @if milestones -->
| `milestones/README.md`（里程碑索引） | {{owner.readme}} |
<!-- @end -->
```

- 没有的文档不列，不建空文件占位。
<!-- @if milestones -->
- 只有文档索引可以列出 `milestones/README.md`，其他地方不链接里程碑。
<!-- @end -->
