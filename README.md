# MMOEXP Tools

MMOEXP `/tools` 工具站的 Go 后端、Vue/TypeScript 前端、静态工具和 2026-12-03 冻结运行文件。远端为 [wulv006-dot/mmoexp-tools](https://github.com/wulv006-dot/mmoexp-tools)，按维护者授权公开。

新任务从 [AGENTS.md](AGENTS.md) 开始。Codex、Claude Code、Antigravity 共用该规则；开发与客户端启动见 [协作流程](docs/collaboration/WORKFLOW.md)，同事首次接入见 [操作手册](docs/collaboration/COLLEAGUE-GUIDE.md)。生产协作见 [183 发布方式](docs/ops/SERVER183-COLLABORATION.md)。

## 目录

| 路径 | 内容 |
| --- | --- |
| `server/` | Go 网关、认证、工具路由与测试；`data/routes.json` 为交接种子 |
| `web/` | Vue/TypeScript 公共端；`management-entry/` 为管理端差异入口 |
| `static/` | City vs Paris Matchday 与 Leonida Atlas 静态工具及素材 |
| `runtime/` | 冻结 Linux amd64 程序、前端产物与 `PRODUCTION.sha256` |
| `deploy/`、`Dockerfile` | 配置模板与构建入口 |
| `tools/` | 工作区启动、协作检查和 Git hooks 支持 |
| `provenance/`、`reference/original/` | 历史观测、原始说明与参考；现行规则以根入口为准 |

## 开发

```powershell
python tools/collaboration.py bootstrap
python tools/collaboration.py doctor
./tools/Start-ToolsTask.ps1 -Client codex -Task my-change -Owner my-name
```

任务工作树中修改、提交，再运行 `python tools/collaboration.py ci --base origin/main --head HEAD`，推送任务分支并提 PR。检查按改动范围运行；通过 GitHub `pr-fast` 后合并，不自动部署。

## 构建与验收事实

原交接构建目标是 `docker build --target production .`（使用冻结产物）和 `docker build --target from-source .`（编译源码）。本机前后端编译已通过，Windows Go 测试有 7 个顶层失败；Docker、Linux 运行和完整浏览器功能尚未验收。from-source 的共享层会先复制旧前端产物，需在使用它上线前处理并验证。详情见 [接管状态](docs/HANDOVER_STATUS.md)。

`runtime/PRODUCTION.sha256` 的 8638 项已核对；源码新编译结果与冻结版本 hash 不同。清单校验只证明冻结文件未变，不证明从源码重现线上，也不包含生产数据卷或管理员状态。手工校验可用 `sha256sum --quiet -c runtime/PRODUCTION.sha256`，或跨平台运行协作 check。

生产入口与原打包说明保存在 [交接包原 README](provenance/source-package-README.md)，其中“私有仓库”“4 项失败”等描述属于原包记录。实际发布沿用现有授权通道和 [183 协作方式](docs/ops/SERVER183-COLLABORATION.md)，不照搬历史脚本覆盖当前生产。

第三方 Leaflet/OFL 等许可原样保留，未新增根级开源许可证。原包 GTA VI 素材使用声明尚无确认原件，仓库公开状态不代表已核实所有素材的再分发授权。
