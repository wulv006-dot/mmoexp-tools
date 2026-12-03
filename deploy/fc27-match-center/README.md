# FC27 赛事中心部署和回滚

一次发布指定一位执行人。按 [183 协作方式](../../docs/ops/SERVER183-COLLABORATION.md) 在任务或 PR 记录证据。每阶段开始前核对本次授权。

~~~text
任务与负责人：
发布人、操作时间：
PR、合并 commit、构建产物 hash：
目标目录/服务、是否涉及运行态或其他项目：
旧版本与恢复位置、必要的备份结果：
执行结果、本机/183入口/主站/具体功能读回：
失败处理或仍待验项：
~~~

## M0 只读探针

1. 183 匿名 GET https://www.mmoexp.com/ajax/carnival/user，使用短超时，拒绝跳转。记录 HTTP 状态、Cloudflare 拦截和业务响应形状。登录态由用户在自己浏览器核对 account 是否为完整邮箱，只记录结论。
2. 以 M0 获批的只读调用方，经网关或等效受限预检环境对 **187 上既有 HMAC 代理（备用线）** 读回下表。记录时间、路由、HTTP 状态、Admin code、权限结论和空结果含义，避免输出响应个人数据。
3. 核对 187→183 授权 SSH 端口可达性。确认方向、固定 host key、接收端限制及 18912 占用。确认 183 实际 ingress 和管理 TLS 域名。

| 路由 | 必要参数 |
| --- | --- |
| GET /__health | 网关健康与上游健康 |
| GET /admin/market.Coupon/edit | 已存在的只读模板 id |
| GET /admin/market.CouponGrant/jobStatus | 已知 job_id |
| GET /admin/user.MemberCoupon/index | member_id 或 grant_batch_no 精确过滤，limit≤20 |
| GET /admin/user.Member/index | id 精确过滤，limit=1；仅以获批 M0 临时 caller 探测，正式 caller 默认关闭 |

4. 对 MemberCoupon 分别按 member_id 和 grant_batch_no、对 Member 按 id，使用各自已知匹配样本及已知不匹配样本（例如已确认没有记录的 ID 或批次）。匹配样本逐条比对字段，确认目标记录出现且所有返回记录都属于请求范围。不匹配样本应返回空列表。另用已知有多条记录的会员或批次查询 MemberCoupon，设 limit=1 并确认只返回一条。记录样本类型、预期与实际条数、匹配结论及网关的 502 拒绝情况。真实回执结构、精确过滤和条数限制验证通过后，才给正式 caller 启用相应路由。

## M3 187 网关和反向 SSH

1. 在 187 按 [网关说明](../../infra/tools-hmac-gate/README.md) 安装网关。两台主机各自安装独立的 Node 24 到 `/opt/mmoexp-node24`。保留 187 原有系统 Node。部署前从 Node.js 官方发布目录取经批准的 24.x 完整版本、对应架构的 Linux 压缩包与同目录 `SHASUMS256.txt`，再校验和解包。183 按 M4 使用同样方式安装。

~~~sh
# NODE_VERSION 格式为 v24.x.y，NODE_ARCH 为 x64 或 arm64。
archive="node-${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz"
release="https://nodejs.org/dist/${NODE_VERSION}"
curl -fSLO "$release/$archive"
curl -fSLO "$release/SHASUMS256.txt"
awk -v archive="$archive" '$2 == archive { print; n++ } END { if (n != 1) exit 1 }' SHASUMS256.txt > node.sha256
sha256sum -c node.sha256
# 校验通过后再安装到一个新版本目录，并将 /opt/mmoexp-node24 指向它。
/opt/mmoexp-node24/bin/node --version
~~~

2. 只部署 [187 主动连 183 的 reverse 隧道](../../infra/tools-hmac-tunnel/README.md)。187 的 unit 转发 `-R 127.0.0.1:18912:127.0.0.1:18912`。183 对专用 SSH 用户设置 `MaxSessions 0`、`AllowTcpForwarding remote`、`PermitListen 127.0.0.1:18912`、`GatewayPorts no`，公钥行也限定 `permitlisten`。固定 SSH host key。校验 `sshd -t` 和 `sshd -T -C` 后按宿主机既有方式 reload。
3. 读回 187 网关与反向 SSH unit、两端 `ss -ltnp`、183 经隧道的网关健康、授权只读调用与未认证请求拒绝。对照 M0 读回白名单、响应边界和审计脱敏，记录相关 RPG 服务前后健康。
4. 将 [logrotate 配置](../../infra/tools-hmac-gate/logrotate.conf) 安装到 187。网关按 UTC 日写 JSONL，轮转只压缩已过至少一天的文件。网关清理 90 天前的原始与轮转审计文件。用 `logrotate -d` 检查规则，读回当天文件仍可追加、旧文件可解压。

## M4 183 灰度

1. 核对 release manifest 与产物 SHA-256。保存旧 current 指向、实际生效的 Caddyfile / imports 和可恢复备份。使用独立 Node 24，以 root 安装到 `/opt/mmoexp-match-center/releases/<tag>`，原子切换 current。保持单副本。首次生产建立新库。
2. 建立专用系统用户 `mmoexp-match-center`，给它 `/var/lib/mmoexp-match-center/{data,uploads,backups}` 写权限，父目录与应用状态限制为 0700。建立资料库目录并将所属组设为专门用于资料共享的组，模式 2750，目录所有者为服务用户。其他服务需要读取时按 [体育资料库 schema](../../docs/ops/FC27-SPORTS-LIBRARY.md) 授权。创建 root 所有、0700 的 `/srv/mmoexp-backups/fc27-match-center`。
3. 配置 root 所有、0600 的 `/etc/mmoexp-match-center/env`。应用所读的网关密钥文件归应用用户、0600。按生产预检设置至少 32 字符的随机 `MC_SESSION_PEPPER`。首次引导可在本机终端用以下方式生成哈希并保存到受限环境文件。用户名使用本次批准的配置，`example-owner` 为示例。在应用成功初始化后清除引导哈希。已有账号沿用现有本机改密命令。

~~~bash
read -rs -p 'Initial owner password: ' mc_owner_password; printf '\n'
printf '%s' "$mc_owner_password" | /opt/mmoexp-node24/bin/node scripts/admin-password.cjs hash
unset mc_owner_password
~~~

~~~text
P2_PRODUCTION=1
P2_LOGIN_MODE=mmoexp
P2_DATA_DIR=/var/lib/mmoexp-match-center/data
P2_UPLOAD_DIR=/var/lib/mmoexp-match-center/uploads
P2_BACKUP_DIR=/var/lib/mmoexp-match-center/backups
P2_AUTO_BACKUP_HOURS=24
P2_SPORTS_LIBRARY_DIR=/srv/mmoexp-sports-library
P2_ESPN_CACHE_FILE=/var/lib/mmoexp-match-center/espn-cache.gz
APP_BASE_PATH=/tools/fc27/match-center
APP_ORIGIN=https://www.mmoexp.com
MC_ADMIN_ORIGIN=https://mc-admin.example.invalid
MC_GATEWAY_CALLER=match-center
MC_GATEWAY_SECRET_FILE=/etc/mmoexp-match-center/gate-token
MC_BOOTSTRAP_ADMIN_USERNAME=example-owner
~~~

4. 安装 `egress.nft` 和专用 egress unit，先执行 `nft -c -f /etc/mmoexp-match-center/egress.nft`。用 `systemd-analyze verify` 校验服务与 timers，daemon-reload 后由应用 unit 拉起 egress unit。用 `nft list table inet mmoexp_match_center` 读回。用服务 UID 检查网关 18912、DNS、公开 HTTPS 可达及其他回环 TCP 被拒，再用原使用者读回既有服务。本机若使用仅支持回环 TCP 的 DNS resolver，先按运维授权提供 53/UDP DNS 或非回环 resolver。回滚时先停赛事中心与维护任务，再停 egress unit，读回专用表已移除。宿主机其他 nftables 表沿用原配置。
5. 在已有 Caddy **公共 HTTP 主机**的站点块内，用一个 `route` 保持顺序。先 `import /etc/caddy/fc27-match-center/public.caddy`，再放原 `@tools` 及其 handler 和余下默认分支。保留原公共站点绑定。管理 HTTPS 主机在其 `route` 内先加载 `admin.caddy`，再放原 `@tools` 及其 handler 和余下默认分支。管理主机沿用现有 TLS，现场安装独立的 `admin-allow.caddy`，把示例网段替换成获准来源。Caddy 动态用户需可读片段。用实际 unit 的二进制和配置路径执行 `caddy validate --config … --adapter caddyfile` 后 reload。
6. 在受控灰度窗口临时启用 Caddy 访问日志。用两个不同来源访问，确认管理侧 `remote_ip` 与实际来源一致，主站侧确认 Caddy 的 TCP peer 是否是边缘代理。默认应用不信任任何转发头。只有核对 Caddy 覆盖 `X-MC-Client-IP` 且它承载实际客户端后，将 `P2_TRUSTED_PROXIES=127.0.0.1/32` 与 `P2_CLIENT_IP_HEADER=X-MC-Client-IP` 写入 env。若公共 TCP peer 是上游代理，先批准并限定其来源，再按该代理的可信头配置 Caddy，覆盖发给应用的专用头，复验伪造头不能改变结果。清除临时日志配置。
7. 读回两个回环监听、公开健康、管理 TLS 与登录、公共前缀无尾斜杠 308、静态资源、`/api/board` 分段返回、公共管理路径 404 和管理白名单内外访问。复核 Go 的原 `/tools` 卡片与现役工具。真实客户登录和领券分别用获准样本核对。先绑定预建模板，确认 mode 2、折后比例、强制封顶、scene 4、site 266、14 天相对有效、不可叠加及模板总额度。月库存按 UTC+8，独立于模板总量。签到模板在第 20 次累计签到配置中单独绑定。
8. 装 backup-sync unit、timer 与脚本到约定位置。默认 root 本机 rsync，无需 SSH 文件。改本地目标时同时设置 `BACKUP_TARGET` 和 unit 的 `ReadWritePaths`。Python 3.11+ 与 rsync 必须可用。先送清单时间最新的有效包，坏包保留并报警；同名已验证本机副本保持原样。待清理旧包须超过 14 天且从目标读回校验文件大小、SHA-256 和原始 manifest。任何读回或校验问题保留旧包供检查。验收检查目标权限、manifest、哈希，并还原到隔离目录读回。两份放在同一机器同一磁盘，无法抵御磁盘和整机故障；可独立将受保护副本复制到异地。将本机目标的空间和保留需求纳入运维计划。
9. 启用 `mmoexp-match-center-maintenance@archive.timer` 和 `mmoexp-match-center-maintenance@cleanup.timer`。先以应用用户与同一环境运行 `scripts/maintenance.cjs dry-run`。读回归档日桶、队徽哈希与清理计数，再查 timers 实际触发与 journal 退出码。清理结果写入审计。审计行长期保存在 SQLite，随应用标准备份保留。

### 183/187 实测差异（2026-12-03 首次部署）

- 主站流量由 Cloudflare 直连 183:80，TCP 对端是 Cloudflare 地址。`public.caddy` 仅对 `edge-ranges.caddy`（Cloudflare 官方 IPv4/IPv6 段）内的对端采用 `CF-Connecting-IP`，其他对端用 TCP 地址；env 设 `P2_TRUSTED_PROXIES=127.0.0.1/32`、`P2_CLIENT_IP_HEADER=X-MC-Client-IP`。Cloudflare 发布新网段时更新该片段。
- 经 Cloudflare 访问时，源站对无尾斜杠入口的 308 会变成空 200。无尾斜杠入口改为返回 200 页面，用 meta refresh 跳到带尾斜杠入口，并附可点击链接。
- 183 无法访问 `site.web.api.espn.com`（403），服务端统一改写为 `site.api.espn.com`。
- 187 为 CentOS 7（glibc 2.17、systemd 219、OpenSSH 7.4、logrotate 3.8）。Node 24 使用 unofficial-builds.nodejs.org 的 `linux-x64-glibc-217` 构建，同样核对 SHASUMS256。unit 去掉 systemd 219 不支持的指令（LogsDirectory、ProtectSystem=strict 改 full、ProtectKernel*、IPAddressDeny/Allow、UnsetEnvironment），审计目录手工创建为 `tools-hmac-gate` 所有、0700。logrotate 3.8 不支持 `minage`，187 不安装该配置；网关自身清理 90 天前的审计。
- 网关 unit 用 `--preserve-symlinks-main` 从 `current` 软链启动，否则入口判断不成立，进程以 0 退出。
- 183 原 Caddyfile 的 `redir /tools 302` 会被解析成“匹配 /tools 时跳到 302”，根路径实际不跳转。已改为 `redir * /tools 302`。

## M5 上架

灰度验收后，把 routes.card.json 的 tool 对象加到实际配置的 FC-27 tools 列表。目录用无尾斜杠 path 生成同源 href /tools/fc27/match-center，由 ingress 返回 200 跳转页再进入带尾斜杠入口（见上节，边缘会吞掉该路径的 3xx）。Go 校验支持 external 并要求有效的 HTTP(S) target；落到 Go dispatcher 的请求收到 302 到主站带尾斜杠页。该前缀由 ingress 直通，因此上架前先读回这条规则。上架后读回有效目录、真实卡片和入口；正式启用前核对模板与额度，首日按批次对账。

## 回滚

1. 暂停新发券、下架运行态卡片。记录在途批次与状态；确认未提交的订单可等待恢复，可能已提交的进入对账。
2. 恢复公共和管理 Caddy 配置，validate 后 reload。恢复旧 current 软链并重启。版本与数据结构不兼容时，先停应用，按已验备份和恢复流程评估缺失的增量账本，再执行计划内恢复。首次部署回退可停新 unit 与 timers 并移除新 Caddy import。
3. 网关或隧道问题按对应说明停止新服务及撤销专用 SSH 授权。保留数据库、上传、备份和审计。
4. 读回本机、183 ingress、主站 /tools、受影响入口和订单状态，登记故障、版本及回滚结果。
