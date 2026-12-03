# MMOEXP Tools 工具站

> 接管验收更新（2026-12-03）：源码与冻结运行文件已接收；前后端编译通过，Windows Go 测试有 7 个顶层用例失败，Docker 镜像及生产替换未验收。请先看 [当前接管状态](docs/HANDOVER_STATUS.md)，以下原交接说明中的“四项测试失败”是包内原记录。

这份交接包对应 2026-12-03 核对的线上版本，包含可编辑源码和生产运行文件。网站入口为 `/tools`。将解压后的 `mmoexp-tools` 目录作为 GitHub 私有仓库根目录，根目录可直接看到本文件和 `Dockerfile`。可以使用 GitHub Desktop 提交整个目录。仓库可连接支持 Docker 的部署平台，或从自己的 Linux 服务器拉取部署。GitHub Pages 只提供静态托管，本站的 Go 后端提供工具目录、管理后台和 POE2 代理。

## 部署线上同版

以下命令适用于装有 Docker 的 Linux x86-64 服务器，在仓库根目录执行。

```sh
docker build --platform linux/amd64 --target production -t mmoexp-tools:20261203 .
docker volume create mmoexp-tools-data
docker run --rm -it --entrypoint htpasswd mmoexp-tools:20261203 -nBC 12 operator
```

按提示输入新管理员密码。最后一行格式为 `operator:<bcrypt 哈希>`。在下方 Bash 提示中粘贴冒号后的完整哈希，包含开头的美元符。输入会隐藏。部署平台也可在私密变量中设置同名的两项，并将持久卷挂载到 `/data`，容器端口为 `18888`。

```bash
export TOOLS_ADMIN_USERNAME=operator
read -rsp '管理员 bcrypt 哈希：' TOOLS_ADMIN_PASSWORD_HASH
echo
export TOOLS_ADMIN_PASSWORD_HASH
docker run -d --name mmoexp-tools --restart unless-stopped \
  -p 127.0.0.1:18888:18888 -v mmoexp-tools-data:/data \
  -e TOOLS_ADMIN_USERNAME -e TOOLS_ADMIN_PASSWORD_HASH mmoexp-tools:20261203
unset TOOLS_ADMIN_PASSWORD_HASH
curl -fsS http://127.0.0.1:18888/tools-hub/health
curl -fsS http://127.0.0.1:18888/tools/api/v1/tools/contexts
```

首次启动时，程序把路由种子和新管理员凭据写入数据卷。以后重新部署请挂回原卷。升级前备份数据卷、记下当前镜像标签。回滚时用原标签重新创建容器并挂回对应备份卷。

将网站的 HTTPS 入口按 `deploy/nginx.locations.conf` 或 `deploy/Caddyfile.example` 转发到本机 18888，保留完整的 `/tools` 路径。管理入口为 `/tools-hub/admin/login`，按正式站做法通过单独受控的 HTTPS 入口访问；管理会话使用 Secure Cookie。当前规范网址是 `https://www.mmoexp.com`，改域名时同步调整 `deploy/config.yaml` 的 `gateway.canonicalOrigin`。若访问 POE2，部署服务器需要能连接该工具的外部服务。

## 工具与源码

| 内容 | 位置及范围 |
| --- | --- |
| 工具首页、四个游戏目录、管理页面 | `web/src/` 为 Vue 源码，`web/public/` 为公共图片与字体，`package-lock.json` 位于 `web/`。原管理端入口与公众首页共用代码，管理入口的差异文件在 `web/management-entry/`。 |
| Go 网关、管理后台、认证、路由、测试和维护命令 | `server/`。当前部署用文件保存路由与管理凭据，另附可选数据库迁移 `db/migrations/`。 |
| GTA VI Leonida Atlas | `static/leonida-atlas/` 含实际首页、地图数据、全部瓦片、车辆、武器、清单和本地资源。原作者的独立版说明见 `docs/GTA6-original.md`。 |
| FC27 City vs Paris Matchday | `static/city-paris-matchday/` 含活动与素材页、脚本、样式、球员和商品图片。 |
| POE2 Gearing Exp | 本站接入和代理实现在 `server/service/gateway.go`，实际计算来自 `https://poe2builds.ai/gearing-exp`。 |
| Diablo IV | Helltide Tracker、Aspect Library、Paragon Planner 按线上状态显示 Coming Soon。三个入口随当前路由清单交付。 |
| 生产快照 | `runtime/` 附 Linux amd64 程序、线上公众首页、管理入口和静态构建文件。路由种子为 `server/data/routes.json`，当前版本 39。 |
| 历史部署工具 | `reference/original/` 收录原团队的 PowerShell 打包脚本、Dokploy 模板、systemd 与 Nginx 示例，供维护时参考。本次交付的构建入口是根目录 Dockerfile。 |
| 素材使用 | 已有 GTA VI 地图素材使用确认针对 MMOEXP 公网站点。原包说明和素材许可文件随包保留。 |

## 源码构建与核对

改动源码后使用下列目标。它从 `go.mod`、`go.sum`、`package-lock.json` 安装依赖，编译 Go 后端并分别构建公众首页和管理端。使用 ARM64 主机时也选择此目标，以本机架构生成程序。用新镜像标签替换上面的启动标签。

```sh
docker build --target from-source -t mmoexp-tools:source .
```

在 `server/` 可用 `go test ./...` 单独执行原项目测试。交接时有四项既有网关测试失败。两项仍预期旧的代理路径改写结果，另两项使用纯文本代替真实首页模板。原测试和业务源码均随包保留。

交接原件可在 Linux 或 Git Bash 的仓库根目录校验。清单覆盖从线上核对的全部页面、静态文件、当前路由种子和运行程序。自行修改及重新构建后，哈希可能变化。

```sh
sha256sum --quiet -c runtime/PRODUCTION.sha256
```

部署后打开 `/tools`，检查四个游戏入口。在 GTA VI 地图搜索 `bank` 并放大地图；从 FC27 打开活动页；在 D4 切换三个工具页签；在 POE2 打开配装工具并检查外部服务是否可用。管理员使用新环境的账号登录。
