# Tools 受限 Admin 网关

Node 24，零依赖。183 调用方通过专用隧道访问 18912。网关只绑定 IPv4 回环，默认向 **187 上既有 HMAC 代理（备用线）** 发送本机 HTTP 请求，由代理加签。

| 环境变量 | 默认值 |
| --- | --- |
| GATE_LISTEN_HOST | 127.0.0.1（仅接受该地址） |
| GATE_LISTEN_PORT | 18912 |
| GATE_UPSTREAM | http://127.0.0.1:8911。生产 unit 固定使用此代理，其他地址启动失败。 |
| GATE_TEST_MODE | 默认关闭。仅显式设置为 1 时可在测试中用 GATE_UPSTREAM 指定其他回环 HTTP origin，生产 unit 清除此变量。 |
| GATE_CALLERS_FILE | /etc/tools-hmac-gate/callers.json |
| GATE_AUDIT_DIR | /var/log/tools-hmac-gate |

## 调用方契约

- 请求头为 X-Tools-Caller、X-Tools-Auth（64 位十六进制 token，接受 Bearer 前缀）。import 必须由调用方提供 X-Request-Id，接受 UUID 或与正文一致的合法批次号。缺失或无效直接拒绝。格式有效的 ID 原样回传并记入审计。发往上游的请求从头构建，仅含 HTTP 传输头和 JSON 所需头。
- caller 显式列出方法和精确路径。MemberCoupon 和可选 Member 要求单个精确过滤和显式 limit。支持直接键（member_id、grant_batch_no 或 id）和 Admin 的 search[0][field]、search[0][operator]=等号、search[0][val] 三件套。直接键会转换为 Admin 格式。Member 路由从示例配置省略，仅在 M0 确认需要并验证权限后加入。网关校验上游 data.list 或 data.rows 中的每条记录与指定字段精确相等，条数不得超过请求 limit。列表缺失、记录越界或超限时返回 502 并审计。
- GET /__health 也需要 caller 鉴权，检查上游 /__health（最长 3 秒，只回传健康状态）。其他请求上游总超时 95 秒，最大响应 1 MiB。import 仅接受 JSON，拒绝重复键。site_id 仅接受数值 266，266.0 等值可接受，字符串拒绝。
- read 和 import 各自计算每 caller 的令牌桶和 UTC 每日硬上限。通过守卫、进入上游转发的尝试都占额度；已持久化的日计数在重启后继续累计。该目录由一个网关进程独占。
- JSONL 审计使用 UTC 日期轮转，保留含当天在内的 90 个 UTC 日期；启动及日期切换时清理。只记录已认证 caller、已通过校验的路径和批次、格式正确的请求 ID、邮箱 SHA-256 前 16 位及结果元数据。审计文件和日计数目录都需受控。

每个 POST /admin/market.CouponGrant/import 的最终 HTTP 响应均带 X-Gate-Submission。

| 值 | 网关行为 | 调用方处理 |
| --- | --- | --- |
| `not_submitted` | 网关前置拒绝，包括鉴权、路由、方法、参数、请求体、限流、日额度或意图落盘失败，或可证明上游 TCP 连接从未建立。 | 可确认未发放，按业务流程决定重试或退款。 |
| `submitted` | 上游返回完整 HTTP 响应，原样回传状态码和响应体，涵盖 2xx、4xx、5xx 等。 | 自行解析业务回执。仅明确成功或明确未发放时按对应结果处理。无法识别时视为可能已发放，进入人工核对，禁止重发和退款。 |
| `unknown` | 上游 TCP 已连接但未取得完整 HTTP 响应，例如请求体部分写出后断开、超时、响应超限或 HTTP 解析错误。返回 502。 | 视为可能已发放，进入人工核对，禁止重发和退款。 |

调用方收到缺头、其他头值或没有收到网关响应时，同样按可能已发放处理。

### 审计对账

网关在打开上游连接前同步落盘 `phase=intent`，其中含 ts、caller、request_id、batch、coupon_id、email_sha256 前 16 位和 attempt_id。转发结束后以相同 attempt_id 追加 `phase=result`，记录提交状态、HTTP 状态和可解析的 Admin code。结果追加失败时仍保留已得到的 HTTP 响应及其提交状态。

在 UTC 轮转文件中用 caller、request_id 和 batch 找到原请求，再按 attempt_id 逐次匹配 intent 和 result，跨午夜要查相邻日志。只有 intent 的尝试进入人工核对。沿原批次查 MemberCoupon，有已保存的 job_id 时查原 jobStatus，确认明确已发放或明确未发放前保持待核对状态。

## 部署与轮换

本 PR 以人工 runbook、systemd unit 和备份脚本交付部署件。与 PLAN §8 的脚本化部署和回滚要求相比，安装、切换与回滚按 runbook 人工串行执行。

1. 在网关主机为 tools-hmac-gate 建专用系统用户。由 root 安装 Node 24 和代码，将本服务版本切换到 /opt/tools-hmac-gate/current，安装 unit。配置目录由 root 管理，网关用户仅可读 callers.json（root:tools-hmac-gate / 0640）；审计目录由 systemd LogsDirectory 创建。
2. 从 callers.example.json 复制配置。用安全随机源生成原始 32 字节；183 的 caller 密钥文件存其 64 字符十六进制编码（0600），187 配置的 keySha256 存 **原始 32 字节** 的 SHA-256 十六进制摘要。示例摘要无法启动。模板白名单初始为空，正式模板按已批准 ID 填写。新增 caller 时分别配置新密钥、所需路径、模板范围和额度。
3. systemctl daemon-reload 后启动网关，检查 systemctl status、回环监听、授权健康路径、脱敏审计和读接口。使用本地 node --test 的假上游用例验收策略；生产只读探针见部署 runbook。
4. 同一 caller 轮换密钥时，在短维护窗口暂停发券 worker，排空在途任务，再原子替换两端配置并重启网关及读取该密钥的客户端。保留 caller ID 和日计数；验证新密钥有效、旧密钥返回 401 后恢复 worker。
5. 回退时暂停发券，关闭新隧道和网关，撤销新 SSH 专用公钥。保留审计、日计数、账本和原批次回执。已知未提交的订单可等待恢复，可能已提交的订单保留待对账。
