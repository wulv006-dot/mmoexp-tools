# Tools 开发与多 Agent 协作

## 工作区与客户端

远端：<https://github.com/wulv006-dot/mmoexp-tools>，公开；GitHub 账号沿用现有个人账号。

管理者本机正式 clone 为 `D:/MMOEXP-Tools`。任务工作树放在相邻的 `D:/MMOEXP-Tools-worktrees/`；旧交接目录仍是历史证据，继续开发从正式 clone 开工。其他同事可选自己的磁盘路径。

根 `AGENTS.md` 是共用规则。Codex 读取该入口，Claude Code 通过 `CLAUDE.md` 导入，Antigravity 使用 `AGENTS.md` / `GEMINI.md` 及 `.agents/rules/tools-project.md`。不复制个人登录、MCP 密钥、模型参数或全局配置。

本机已装的命令是 `codex`、`claude`、`agy`。PowerShell 示例：

```powershell
cd D:/MMOEXP-Tools
./tools/Start-ToolsTask.ps1 -Client codex -Task fix-tools-header -Owner wulv
./tools/Start-ToolsTask.ps1 -Client claude -Task update-paris -Owner wulv
./tools/Start-ToolsTask.ps1 -Client antigravity -Task review-map -Owner wulv
```

启动器从最新 `origin/main` 建 `task/<owner>/<task>` 分支及独立 worktree，安装本仓库 Git hooks 后在该目录启动客户端。同一 owner/task 再运行时回到原工作树，不重置改动。`-NoLaunch` 只准备目录并输出路径；也可以在客户端选择“打开文件夹”打开该路径。

T3 的项目登记与 Git clone 是两步：添加现有项目目录 `D:/MMOEXP-Tools`，新任务选择 worktree。T3 创建的工作树由 T3 管理，在其中运行 bootstrap；不必再套启动器创建第二层 worktree。不要通过修改 T3 内部配置绕过其项目设置权限。

## 一次任务

1. 负责人写清目标、涉及目录和是否需要生产发布。两个人写不同任务就用不同分支/工作树；审查同一任务可只读共享。
2. 在任务树执行 `python tools/collaboration.py doctor`，确认 origin、分支、未提交修改；首次执行 bootstrap。保留他人及上一轮未提交改动。
3. 修改并执行 `python tools/collaboration.py check`。提交自己的相关文件，避免整盘/整机导入。
4. 提交后执行 `python tools/collaboration.py ci --base origin/main --head HEAD`。它按变更路径选择验证；缺工具时明确报告，不能把没跑写成通过。
5. 推送任务分支，提 PR 写清改了什么、验证结果、是否上线。`pr-fast` 通过后合并，不另设强制人工审批人数；需要同事帮助时直接约人看。
6. 纯文档/开发工具合并后即可同步正式 clone。业务发布按 183 文档完成真实读回后再同步。正式 clone 必须干净 main，执行 `git fetch origin`、`git merge --ff-only origin/main`；不能快进时保留现场处理，不 reset/强推。

## 约束到什么程度

| 位置 | 作用 | 边界 |
| --- | --- | --- |
| GitHub main ruleset | 要求 PR、最新基线的 `pr-fast`；禁止强推和删除 main | 管理者可以调整仓库规则；它不管理服务器登录 |
| 本地 Git hooks | 提前提醒 main 提交/直推、错误远端、误提交文件和规则入口问题 | 同事可通过本地选项绕过，不当作安全隔离 |
| CI | 执行协作工具自检、文件与冻结清单检查；根据修改跑 Go/前端/构建检查 | 不证明公网功能或生产部署成功 |
| AGENTS 与手册 | 明确责任、分工、授权和生产读回 | 依靠同事和 Agent 遵守，不假称服务器已加权限锁 |

目前只配置这几项协作约束，不增加 CODEOWNERS 强制审批、部署密钥或自动发布。凭据检查用于避免误提交，不把普通 IP、公开 URL、变量名或测试值一概拦住。

## 已知基线

后端 7 项 Windows 测试失败、Docker from-source 可能残留旧 chunk、Linux/容器和真实工具流程尚未完整验收。只改文档或开发工具时不强迫修复整个业务；改到相关模块时执行对应检查、如实修复/解释。冻结的 runtime 和静态媒体保留原哈希；需要更新冻结基线时同时记录新版本来源和校验清单。

客户端规则格式参考：[Claude Code](https://code.claude.com/docs/en/memory)、[Antigravity](https://antigravity.google/docs/rules/)。项目规则只保留一份事实来源。
