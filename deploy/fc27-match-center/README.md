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
3. 核对 183→187 授权 SSH 端口可达性；需要时核对 187→183。确认方向、固定 host key、接收端限制及 18912 占用。确认 183 实际 ingress 和管理 TLS 域名。

| 路由 | 必要参数 |
| --- | --- |
| GET /__health | 网关健康与上游健康 |
| GET /admin/market.Coupon/edit | 已存在的只读模板 id |
| GET /admin/market.CouponGrant/jobStatus | 已知 job_id |
| GET /admin/user.MemberCoupon/index | member_id 或 grant_batch_no 精确过滤，limit≤20 |
| GET /admin/user.Member/index | id 精确过滤，limit=1；仅以获批 M0 临时 caller 探测，正式 caller 默认关闭 |

4. 对 MemberCoupon 分别按 member_id 和 grant_batch_no、对 Member 按 id，使用各自已知匹配样本及已知不匹配样本（例如已确认没有记录的 ID 或批次）。匹配样本逐条比对字段，确认目标记录出现且所有返回记录都属于请求范围。不匹配样本应返回空列表。另用已知有多条记录的会员或批次查询 MemberCoupon，设 limit=1 并确认只返回一条。记录样本类型、预期与实际条数、匹配结论及网关的 502 拒绝情况。真实回执结构、精确过滤和条数限制验证通过后，才给正式 caller 启用相应路由。

## M3 网关与 SSH

按 [网关说明](../../infra/tools-hmac-gate/README.md) 和 [SSH 说明](../../infra/tools-hmac-tunnel/README.md) 安装。读回两端监听、经隧道健康、只读白名单、未认证及未登记请求被拒绝、审计脱敏。记录相关 RPG 服务发布前后的健康状态。

## M4 183 灰度

1. 核对 PR A 的 release manifest 和产物 SHA-256。保存旧 current 指向、nginx 配置及可恢复备份。由 root 将 release 安装到 /opt/mmoexp-match-center/releases/<tag>，原子切换 current。保持单副本，首次生产建立新库。
2. 创建 mmoexp-match-center 系统用户。创建 /var/lib/mmoexp-match-center 下的 data、uploads、backups 并授予服务用户读写。用 root 所有的 0600 文件 /etc/mmoexp-match-center/env 提供环境变量。核对 PR A 最终版本的生产预检与管理员引导要求。应用所读的网关密钥文件归应用用户，权限 0600，内容为 64 字符十六进制。
3. 安装 unit，执行 systemd-analyze verify、systemctl daemon-reload 并启动。核对以下环境变量，替换管理域名占位符。

~~~text
HOST=127.0.0.1
PORT=18787
MC_ADMIN_PORT=18788
P2_PRODUCTION=1
P2_LOGIN_MODE=mmoexp
P2_TRUST_PROXY=1
P2_DATA_DIR=/var/lib/mmoexp-match-center/data
P2_UPLOAD_DIR=/var/lib/mmoexp-match-center/uploads
P2_BACKUP_DIR=/var/lib/mmoexp-match-center/backups
P2_AUTO_BACKUP_HOURS=24
APP_BASE_PATH=/tools/fc27/match-center
APP_ORIGIN=https://www.mmoexp.com
MC_ADMIN_ORIGIN=https://mc-admin.example.invalid
MC_GATEWAY_CALLER=match-center
MC_GATEWAY_SECRET_FILE=/etc/mmoexp-match-center/gate-token
~~~

4. 在公共 ingress server 加载 public.locations.conf，放在原 /tools/ 通配入口之前。根据实际链路配置 nginx real_ip 信任源，确认应用取得可信客户端地址，X-Forwarded-Proto 与用户侧 HTTPS 一致。管理入口在 nginx http 层单独加载 admin.server.conf，替换专用 DNS、证书；如启用 IP 白名单，先核对可信客户端地址和允许网段。执行 nginx -t 后 reload。
5. 先读回本机两个监听、公开 health、后台登录页；再验证 183 ingress 和主站。核对无尾斜杠入口返回 308、尾斜杠页面和静态资源可用、/api/board 逐段读取、主站登录 Cookie 或同源令牌交接有效、公共前缀的管理路径和 /mc-admin/ 均返回 404。验证管理专用证书、HSTS、登录及锁定，复核 /tools 现役卡片。获批后执行测试账号端到端和备份恢复，记录订单、批次、到账及重复操作结果。
6. 安装 backup-sync unit、timer 和 /opt/mmoexp-match-center/ops/backup-sync.sh。在 root 所有的 0600 backup-sync.env 配置 BACKUP_TARGET，示例目标为 backup@backup.example.invalid:/srv/backup/fc27-match-center。在 backup-ssh.conf 配置专用 identity、固定 known_hosts 和非交互登录。异地目标权限限于本任务所需。timer 每日同步经 manifest 校验的完整 bundle，主机需有 Python 3.11+ 与 rsync。每次保留按 manifest 创建时间最新的一份已验证本地包。其余超过 14 天的旧包须从异地独立读回，逐文件核验大小和 SHA-256，再比较两端 manifest 原始字节。可用空间需容纳一份临时读回包。核验失败时保留待清理包并使服务非零退出。首次验收检查同步退出码、异地 manifest 和哈希，再用应用工具还原到隔离目录。同步失败或未完成的备份留本地排查。

## M5 上架

灰度验收后，把 routes.card.json 的 tool 对象加到实际配置的 FC-27 tools 列表。目录用无尾斜杠 path 生成同源 href /tools/fc27/match-center，由 ingress 返回 308 到带尾斜杠入口。Go 校验支持 external 并要求有效的 HTTP(S) target；落到 Go dispatcher 的请求收到 302 到主站带尾斜杠页。该前缀由 ingress 直通，因此上架前先读回这条规则。上架后读回有效目录、真实卡片和入口；正式启用前核对模板与额度，首日按批次对账。

## 回滚

1. 暂停新发券、下架运行态卡片。记录在途批次与状态；确认未提交的订单可等待恢复，可能已提交的进入对账。
2. 恢复公共 ingress 和管理站点配置，nginx -t 后 reload。恢复旧 current 软链并重启。版本与数据结构不兼容时，先停应用，按已验备份和恢复流程评估缺失的增量账本，再执行计划内恢复。首次部署回退可停新 unit 并移除新 nginx include。
3. 网关或隧道问题按对应说明停止新服务及撤销专用 SSH 授权。保留数据库、上传、备份和审计。
4. 读回本机、183 ingress、主站 /tools、受影响入口和订单状态，登记故障、版本及回滚结果。
