# Tools 受限 Admin 网关

Node 24，零依赖。183 调用方通过专用隧道访问 18912。网关只绑定 IPv4 回环，默认向 **187 上既有 HMAC 代理（备用线）** 发送本机 HTTP 请求，由代理加签。

| 环境变量 | 默认值 |
| --- | --- |
| GATE_LISTEN_HOST | 127.0.0.1（仅接受该地址） |
| GATE_LISTEN_PORT | 18912 |
| GATE_UPSTREAM | http://127.0.0.1:8911（仅接受回环 HTTP origin） |
| GATE_CALLERS_FILE | /etc/tools-hmac-gate/callers.json |
| GATE_AUDIT_DIR | /var/log/tools-hmac-gate |

## 调用合同

- 请求头为 X-Tools-Caller、X-Tools-Auth（64 位十六进制 token，接受 Bearer 前缀）。X-Request-Id 用 UUID，import 也可用校验通过的同批次号。发往上游的请求从头构建，仅含 HTTP 传输头和 JSON 所需头。
- caller 显式列出方法和精确路径。MemberCoupon 和可选 Member 要求单个精确过滤和显式 limit。支持直接键（member_id、grant_batch_no 或 id）和 Admin 的 search[0][field]、search[0][operator]=等号、search[0][val] 三件套。直接键会转换为 Admin 格式。Member 路由从示例配置省略，仅在 M0 确认需要并验证权限后加入。
- GET /__health 也需要 caller 鉴权，检查上游 /__health（最长 3 秒，只回传健康状态）。其他请求上游总超时 95 秒，最大响应 1 MiB。上游异常返回 502 及稳定错误码；import 通过 X-Gate-Submission 区分 not_submitted 和 unknown。建连后发生中断、重定向、5xx 或无法取得完整有效 JSON 时按 unknown 对账。客户端未收到网关响应也按可能已提交处理。
- read 和 import 各自计算每 caller 的令牌桶和 UTC 每日硬上限。通过守卫、进入上游转发的尝试都占额度；已持久化的日计数在重启后继续累计。该目录由一个网关进程独占。
- JSONL 审计使用 UTC 日期轮转，保留含当天在内的 90 个 UTC 日期；启动及日期切换时清理。只记录已认证 caller、已通过校验的路径和批次、格式正确的请求 ID、邮箱 SHA-256 前 16 位及结果元数据。审计文件和日计数目录都需受控。

## 部署与轮换

1. 在网关主机为 tools-hmac-gate 建专用系统用户。由 root 安装 Node 24 和代码，将本服务版本切换到 /opt/tools-hmac-gate/current，安装 unit。配置目录由 root 管理，网关用户仅可读 callers.json（root:tools-hmac-gate / 0640）；审计目录由 systemd LogsDirectory 创建。
2. 从 callers.example.json 复制配置。用安全随机源生成原始 32 字节；183 的 caller 密钥文件存其 64 字符十六进制编码（0600），187 配置的 keySha256 存 **原始 32 字节** 的 SHA-256 十六进制摘要。示例摘要无法启动。模板白名单初始为空，正式模板按已批准 ID 填写。新增 caller 时分别配置新密钥、所需路径、模板范围和额度。
3. systemctl daemon-reload 后启动网关，检查 systemctl status、回环监听、授权健康路径、脱敏审计和读接口。使用本地 node --test 的假上游用例验收策略；生产只读探针见部署 runbook。
4. 同一 caller 轮换密钥时，在短维护窗口暂停发券 worker，排空在途任务，再原子替换两端配置并重启网关及读取该密钥的客户端。保留 caller ID 和日计数；验证新密钥有效、旧密钥返回 401 后恢复 worker。
5. 回退时暂停发券，关闭新隧道和网关，撤销新 SSH 专用公钥。保留审计、日计数、账本和原批次回执。已知未提交的订单可等待恢复，可能已提交的订单保留待对账。
