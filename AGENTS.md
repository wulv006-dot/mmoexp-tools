# MMOEXP Tools 协作规则

Codex、Claude Code、Antigravity 共用本入口。规则用于同事协作与防误操作。

## 开工

- 本项目唯一远端为 `wulv006-dot/mmoexp-tools`，公开仓库。先核对当前目录、origin、分支和未提交改动；不覆盖他人的工作。
- 一项任务指定一位负责人。新任务从最新 `origin/main` 建独立任务分支；并行写代码使用不同 worktree，续做沿用原分支和工作树。
- 正式 clone 保持干净 main，不在其中开发。任务工作树运行 `python tools/collaboration.py bootstrap` 和 `doctor`。
- 模型、推理档位与个人客户端设置沿用用户选择；项目不另设默认值。

## 实现与交付

- 复用现有源码和依赖，做满足任务的最小完整修改。保留具体失败信息，不删测试或放宽断言伪装通过。
- 本地执行 `python tools/collaboration.py check`；提交后执行 `python tools/collaboration.py ci --base origin/main --head HEAD`，按改动范围测试。
- 任务分支提交 PR，通过 `pr-fast` 后合并；不直推、强推或删除 main。不要求额外人工批准人数。相同工作树的 Git 写操作串行。
- 当前 Go 基线有 7 项已知失败，详见 [接管状态](docs/HANDOVER_STATUS.md)。文档/协作工具修改不因此阻塞；涉及后端则运行真实测试并处理受影响失败，不隐藏结果。
- 完成后分别说明实现、本地检查、CI、合并、部署、真实入口的实际状态。纯文档或开发工具任务不需要生产发布；合并后在干净正式 clone 上仅做 ff-only 同步。
- 源码和冻结产物分别取证。`runtime/PRODUCTION.sha256` 校验冻结版本，不证明源码能重现线上，也不等于完整备份。

## 183 与资料

- Tools 的维护范围以本次任务为准。183 上其他项目保留现有负责人和发布方式，不顺带调整服务、定时器或共享后台会话。
- 生产操作沿用各自已授权入口；GitHub 写权限不增加服务器权限。部署指定一位执行人串行操作，按 [183 协作方式](docs/ops/SERVER183-COLLABORATION.md) 留版本和读回结果。
- 凭据、生产运行态、数据卷、日志及整机内部盘点不入库。公开 URL、配置键名、测试假数据按实际内容判断，不泛化为秘密。
- 已授权且范围明确的实现、验证和修复连续完成，不重复询问。超出任务的生产变更、删除数据、对外发消息、费用或访问权限变化再集中确认。

## 按需入口

- 日常任务、客户端、分支和检查：[开发流程](docs/collaboration/WORKFLOW.md)。
- 陈超及其他同事首次接入：[同事操作手册](docs/collaboration/COLLEAGUE-GUIDE.md)。
- 183 项目边界、发布与读回：[183 协作方式](docs/ops/SERVER183-COLLABORATION.md)。
- 源码、目录和构建：[README](README.md)；历史验收与未决事项：[接管状态](docs/HANDOVER_STATUS.md)。
