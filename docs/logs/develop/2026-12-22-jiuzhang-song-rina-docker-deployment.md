# Docker 离线交付与源码部署

## 2026-12-22 12:57 · 开发 · Rina · master · 里程碑外

跳过 产品 / 设计：Jove 指定在原仓库补充内网及第三方交付与 GitHub 源码部署，两者共用安装升级流程，无业务界面或 HTTP 接口改动。

- `docker/build.sh`、`docker/Dockerfile`、`.dockerignore` 使用当前提交的构建清单，排除本机数据与配置，保留授权文件，支持 Linux amd64、arm64 单文件制包。只本机构建和导出，不推送、不自动拉取 Git。
- `docker/deploy.sh` 兼任离线包中文说明和源码入口。默认回环，保留命名卷、连接密钥和应用配置。先备份旧镜像和配置，再停机只读复制整卷并校验。备份阶段失败尝试恢复原服务，启动新版失败保留现场，显式恢复使用备份旧镜像和独立新卷。使用本机 Docker 和常用 Linux 工具，无 Python、Compose 依赖。
- `docs/README.md`、`docs/架构设计.md`、[部署与离线运行](../../部署与离线运行.md) 和本日志更新入口、代理、权限、故障恢复与验证范围。
- 两个脚本均通过 bash -n。静态核对构建清单 249 项、Dockerfile 固定输入、敏感路径过滤、配置与密钥路径、异常分支、文档链接、Git 差异。为避免本机服务热重载，使用当前提交应用源码和依赖的临时副本执行 pnpm typecheck、pnpm build，均通过，Vite 仍提示主包体积。仅查询 Docker CLI 和 Buildx 版本，未制包、未运行测试或部署，未连接公司服务器、访问真实卷或上传。

待验证｜交测试人员在独立 Docker 环境按部署文档清单复核双架构、断网、源码更新、旧部署接管、备份故障、恢复与重连，未实机签收。

## 2026-12-27 10:37 · 补齐 Docker 源码归档

- 开发 · Rina · master · 无进行中里程碑。跳过产品与设计，按 Jove 要求修复部署，不改业务交互。
- docker/build.sh 补齐头像、站点图标、字体与许可、服务商 SVG 和服务端模型规格，修复 Bash 中文标点相邻变量解析。保留 Git HEAD 白名单，核对 .dockerignore 无须调整。README.md 保留三步入口并说明 v1.5.0 限制。新增 test/unit/docker/build-context.test.ts，本日志记录验证。
- 自检：两个脚本 bash -n 通过，归档单测 1 项通过。截取 buildx 标准输入的 669 个文件，含全部 305 个 public 文件。隔离副本 pnpm typecheck、实际归档 pnpm build 通过，核对头像、模型规格、字体、站点图标和 302 个服务商标志产物。
- 同一 tar 经 Docker Buildx linux/arm64 实际构建至 runtime 最后一步，输出仅缓存。未加载镜像、部署、接触业务卷或执行 E2E。amd64、离线安装和服务启动留待独立测试。
