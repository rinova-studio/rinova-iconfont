![Rinova Iconfont 团队图标管理平台 · 暖色印章封面](.github/social-preview.jpg)

# Rinova Iconfont

Rinova Iconfont 是一个可自托管的开源图标管理平台。设计师和开发者可以在同一份项目草稿里整理 SVG，按版本发布图标字体。业务项目只需引入发布包里的 CSS 和字体文件，也可以直接使用单个 SVG。

## 核心功能

- **收集与创作**　导入本地 SVG、接入 Iconify 图标库，或复用其他项目的图标。配置模型后还可以用 AI 生成和调整图标。
- **整理团队图标**　按项目和分组维护图标，检查重复图形、名称冲突及多色图形。
- **按版本交付**　手动发布后生成固定的 ZIP 包。继续编辑草稿不会改变已发布版本。
- **内网使用**　单个容器提供网页和 API，使用 SQLite 和本地文件存储。断网后仍可使用本地图标和已同步的图库，编译字体并发布版本。

## 快速开始

以下步骤使用 [v1.1.0 源码](https://github.com/rinova-studio/rinova-iconfont/tree/v1.1.0) 在本机构建镜像。只想修改源码，可直接跳到[本地开发](#本地开发)。

准备一台 Linux 主机（amd64 或 arm64），安装 Git、Bash 4.4+、以 root 模式运行的 Docker Engine、Docker CLI 和 Buildx。构建时需要联网，部署需要 root 权限。运行前请核对[主机要求](docs/部署与离线运行.md#目标主机)和[部署脚本](docker/deploy.sh)。

```bash
git clone --branch v1.1.0 --single-branch https://github.com/rinova-studio/rinova-iconfont.git rinova-iconfont-1.1.0
cd rinova-iconfont-1.1.0
git describe --tags --exact-match HEAD
sudo bash docker/deploy.sh
```

首次安装后，在部署主机打开 [初始化页面](http://127.0.0.1:3000/setup)，创建首位管理员。默认只在主机回环地址发布端口。部署在远程服务器时，按[首次访问与网络](docs/部署与离线运行.md#首次访问与网络)建立 SSH 隧道。完成初始化前不要向不受信任的网络开放服务。

## 发布第一个图标包

准备一个单色 SVG，例如将下面的内容保存为 `home.svg`。这个例子无需配置 AI 或外部图库。

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <path d="M2 11 L12 2 L22 11 V22 H15 V15 H9 V22 H2 Z"/>
</svg>
```

1. 登录后进入「项目管理」，点击「新建项目」，保留默认字体配置。
2. 进入项目，选择「添加图标 → 导入 SVG」，拖入 `home.svg`。在核对清单中确认标识为 `home`，点击「确认加入草稿」。
3. 点击「发布版本」，核对版本号并确认发布。发布成功后点击「下载版本 ZIP」。
4. 解压并打开 `demo.html` 查看效果。包中包含 `iconfont.css`、`fonts/` 下的 WOFF2、WOFF 和 TTF 字体，以及 `svg/` 下的独立图标。

把 `iconfont.css` 和 `fonts/` 一起复制到网站的 `/icons/` 目录，保持相对路径不变。使用上述默认配置时，可在页面中加入以下代码。

```html
<link rel="stylesheet" href="/icons/iconfont.css">
<a href="/"><i class="iconfont icon-home" aria-hidden="true"></i> 首页</a>
```

## 本地开发

使用 Node.js 22.12.0 或更高版本和 pnpm 11.18.0。检出上面的源码后，在仓库根目录执行 `pnpm install`。开发模式无需运行 Docker 部署脚本。

在两个终端中分别从仓库根目录启动服务。

```bash
# 终端一
pnpm dev:server

# 终端二
pnpm dev:web
```

打开 [前端开发页面](http://localhost:5173)。Vite 将 `/api` 请求代理到本机 3000 端口。请为开发服务留出这两个端口，避免与 Docker 实例冲突。

## 深入阅读

- [变更日志](CHANGELOG.md)
- [部署、升级与备份](docs/部署与离线运行.md) · [离线运行](docs/部署与离线运行.md#离线运行)
- [API 接口契约](docs/接口契约.md) · [MCP 只读图标服务](docs/接口契约.md#mcp-只读图标服务)
- [系统架构](docs/架构设计.md)

## 许可

项目采用 [MIT 许可证](LICENSE)。使用第三方图标时，请同时核对发布包内的 `THIRD_PARTY_LICENSES.txt` 和对应图标库的许可条款。
