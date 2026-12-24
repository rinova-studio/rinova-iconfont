# 登录页改造

- 角色：开发
- 人员：Rina
- 里程碑：06-planning
- 跳过 产品：Jove 明确先做登录页，候选清单漏记交产品补充。沿用已选设计。

## 2026-12-24 22:26 成员登录页

- 分支：detached HEAD（00eef5d）
- 状态：开发自检通过，交测试增量验证。未改产品、设计或接口契约。

### 过程

按定稿实现响应式卡片、翻牌、密码图标、错误恢复和成功过渡。沿用真实认证、共享校验、服务器错误、密码管理器、整站恢复提示、欢迎提示及重定向。界面采用“账号”“登录”和定稿校验提示，保留管理员建号与无法自助找回的说明，夜间文字使用现行令牌。

退场只复制装饰砖。尺寸改变或减弱动效时跳过，首页最多等 400ms 查找可见缩略图。非首页直接结束。字体子集取自定稿，许可来自 [Google Fonts](https://github.com/google/fonts/blob/main/ofl/bricolagegrotesque/OFL.txt)。

### 改动文件

- apps/web/src/views/LoginView.vue
- apps/web/src/views/login/ 下的 login.css、icons.ts、layout.ts、wall.ts、exit.ts、validate.ts 和 layout.test.ts、exit.test.ts、validate.test.ts
- apps/web/public/fonts/ 下的 greeting.woff2、Bricolage-OFL.txt
- 本期开发任务.md 和本日志

### 检查结果

- 修复退场副本作用域和校验结果类型后，pnpm typecheck、pnpm build 通过。Vite 提示主包超过 500 kB。已比对构建中的字体和许可。
- 开工前已有无关文档变动，未纳入提交。

### 自检结果

pnpm test apps/web/src/views/login 通过 3 个文件 11 项，覆盖四种尺寸、按位置遮罩、账号和密码校验、漫色期间 resize、减少动态效果和非首页导航。未执行 E2E。交测试核对既有“登录名”定位、真实认证和恢复通知、触屏键盘、主题、首屏缩略图落位与失败重试。未做真机或浏览器视觉验收。
