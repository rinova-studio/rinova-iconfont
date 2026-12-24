# 01 内置头像

开发 · Rina · master · 第六期 06-planning · 2026-12-24 22:42

## 过程与改动文件

Jove 已确认需求与图集，直接开发。更新本期开发任务.md。在 apps/web/src 下添加 assets/avatar-sheet.png 原图、components/profile/AvatarPresetModal.vue、utils/avatar-presets.ts 与 utils/avatar-presets.test.ts，修改 views/ProfileView.vue。按各圆心内取半径 161 像素，预览和输出共用取景。取消不提交，保存复用已有压缩和头像上传接口，成功后更新顶栏共用的用户状态。接口契约不变。

## 开发检查结果

pnpm --filter @rinova/web typecheck 和 build 通过，Vite 提示主包超过 500 kB。保留工作区其他文档变更。

## 自检结果

pnpm test apps/web/src/utils/avatar-presets.test.ts apps/web/src/utils/avatar-crop.test.ts 通过 2 文件 6 项。离线 Chromium 用实际取景函数生成 136 和 28 像素拼图，目视未见白边或邻图。未执行 E2E。交测试核验真实账号保存、刷新持久化、顶栏同步、失败重试、取消和上传裁剪。
