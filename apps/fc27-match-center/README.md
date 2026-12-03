# FC27 赛事中心

来源包为 `mmoexp-match-center-20261203-r2.zip`，SHA-256 为 `7b3bd04a88fd6ea741092b34e023aeda4ba0d809978d050f5a659b7266677002`。

## 运行

Node 24，使用 `npm ci --omit=dev` 安装生产依赖。将配置注入进程环境后运行 `npm start`。公共端口默认 18787，管理端口默认 18788，两者监听回环。公共入口默认 `/tools/fc27/match-center/`，管理入口使用独立 HTTPS Origin 的 `/mc-admin/`。发布使用空的持久数据库，运行期图片由部署时从原包种入 `P2_UPLOAD_DIR`。备份任务默认每 24 小时执行。

管理员引导时，通过标准输入把初始密码交给 `node scripts/admin-password.cjs hash`，将输出填入 `MC_BOOTSTRAP_ADMIN_PASSWORD_HASH`，并设置引导用户名。已建账号时可在管理页改密，或用 `node scripts/admin-password.cjs set <username>` 从标准输入改密。改密立即撤销旧会话。配置由受限环境文件提供。

## 定向券

发券总开关默认关闭。运营绑定已创建的 scene 4 模板与规则快照，由 owner 启用。邮箱来源用 `MC_EMAIL_SOURCE` 配置为 `account`、`member` 或 `paused`。邮箱须通过网关校验才能领取签到券或兑换券。网关 caller 密钥来自权限为 0600 的文件。兑换按北京时间计算日额度，扣积分、库存、幂等记录和订单在同一 SQLite 事务中更新。

`uncertain` 订单按原任务核对，无任务证据时按原批次核对。任务不可查询时由 owner 人工处理。`hold_pending_register` 表示主站已排队，owner 须确认主站已取消队列并填入取消凭证说明才能退款。退款后的 7 天复查在后台显示迟到券、同批多条记录和期末未确认告警，相关操作写入追加审计。

## 本地检查和打包

- `npm test` 验证清单、子路径、静态脚本、业务回归和两端口的本地模拟集成。
- `npm run test:browser` 验证实际页面、CSP 和两端登录。使用已有 Chromium 时设置 `MC_BROWSER_EXECUTABLE`，测试会拦截生产接口并使用测试数据。
- 取回 PR #5 的分支后运行 `npm run test:gateway`。它用 `git show` 提取 `origin/codex/tools-hmac-gate` 的网关代码，在临时目录打开测试模式并连接回环假上游。可用 `MC_TEST_GATEWAY_REF` 指定对照提交。
- `npm run release` 重新生成源文件清单。指定空输出目录可生成发布包目录，`npm run verify:release -- <目录>` 检查其中的文件和哈希。

M0 需验证主站 `carnival/user` 的邮箱、持续可用性和服务器出站访问，187 受限网关的精确查询及回执字段，社交回跳和定向券购物车自动选中。上线前确认模板档位、日预算、管理入口及素材权利。
