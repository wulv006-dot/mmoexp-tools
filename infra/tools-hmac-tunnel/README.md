# Tools Admin 专用隧道

| 方向 | SSH 发起端和 unit | SSH 接收端及限制 |
| --- | --- | --- |
| 首选正向 | 183，tools-hmac-tunnel-forward.service | 187，forward 授权行 + sshd-forward |
| 备选反向 | 187，tools-hmac-tunnel-reverse.service | 183，reverse 授权行 + sshd-reverse |

只启用一个方向。两种方式都把 183 的回环 18912 接到 187 网关的回环 18912。

- 正向由 183 发起，187 接收端用 permitopen 和 PermitOpen 将目标限制为 127.0.0.1:18912。
- 反向以 187 为高信任侧，由 187 发起，187 的专用 systemd unit 固定转发目标为 127.0.0.1:18912。183 的 PermitListen 仅允许绑定 127.0.0.1:18912，它约束的是 183 监听端。183 被攻破时，经此反向隧道在 187 侧可达的范围仅为网关回环端口，网关仍执行 caller 鉴权及路由约束。

1. M0 先确认 TCP 可达方向、端口和 SSH 接收端管理员。接收端开独立公钥专用账户；安装对应 authorized_keys 行和 Match User 配置。此账户通过 MaxSessions=0 禁开所有 SSH 会话，转发由方向限制和授权行双重约束。接收端执行 sshd -t，并用 sshd -T -C 检查该账户的实际匹配配置，再按主机既有方式 reload。
2. 发起端为 tools-hmac-tunnel 创建独立系统用户和专用密钥。私钥保存到 /etc/tools-hmac-tunnel/id_ed25519（0600，归 service 用户）。通过可信渠道核对 SSH 公钥指纹，写入同目录的 known_hosts。替换 unit 的 SSH 目标占位 DNS，按 M0 结果补充端口。执行 systemctl daemon-reload，再启用选定 unit。
3. 读回 systemctl status 和两端 ss -ltnp。用 183 配置好的授权 caller 调网关 GET /__health，确认健康响应。核对其它现役隧道及服务的状态。
4. 回退时先停本隧道，随后从接收端撤销本钥匙授权行和专用 Match 配置，校验后 reload。更换钥匙时先安装同样受限的新公钥，验证新连接后撤销旧行。
