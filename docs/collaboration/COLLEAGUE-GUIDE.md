# 给陈超及其他同事的 Tools 操作手册

大家继续用自己的账号和习惯的 Agent。统一的是仓库、任务分支和交付结果，不需要更换模型或复制别人的登录。

## 首次配置（每台电脑一次）

1. 在 GitHub 接受 `wulv006-dot/mmoexp-tools` 的协作邀请；公开可读，推送仍需自己的 write 权限。已接受就跳过。
2. 安装或复用 Git、Python 3、自己的 Codex / Claude Code / Antigravity。开发后端需要 Go，前端需要 Node/npm，Docker 相关修改需要 Docker；普通文档任务不必装全套。
3. 克隆并安装本地提示钩子：

```powershell
git clone https://github.com/wulv006-dot/mmoexp-tools.git D:/MMOEXP-Tools
cd D:/MMOEXP-Tools
python tools/collaboration.py bootstrap
python tools/collaboration.py doctor
```

目录可换为自己电脑上的空目录。已有 clone 先核对 origin 和未提交改动，不覆盖旧工作区。账号不由脚本切换；Git 用户名和邮箱用自己的设置。

## 每次开工

下面的 `chenchao` 是任务署名，不自动映射 GitHub 或服务器账号。将任务名换成这次实际工作：

```powershell
cd D:/MMOEXP-Tools
./tools/Start-ToolsTask.ps1 -Client claude -Task fix-tools-header -Owner chenchao
```

`-Client` 可选 `codex`、`claude`、`antigravity`。启动器会输出任务目录和分支。GUI 用户加 `-NoLaunch`，再用自己的客户端打开输出的目录。继续旧任务使用相同 owner/task；另开新任务使用新名字。

给 Agent 的第一句话可以直接复制：

> 这是 MMOEXP Tools 任务。先读 AGENTS.md，核对当前目录、origin、分支和未提交改动。负责人是我，本次目标是【填写目标】。请在当前任务工作树完成实现、对应检查和 PR，报告 CI/合并状态；涉及生产发布时按本次明确范围操作并核真实入口。不要覆盖别人的改动。

多人并行时，各自分支、各自 worktree。只读审查可以共用任务树；不要让两个 Agent 同时在一个目录提交或切分支。

## 提交交付

```powershell
python tools/collaboration.py check
git add <本次修改的文件>
git commit -m "Describe the change"
python tools/collaboration.py ci --base origin/main --head HEAD
git push -u origin HEAD
```

打开 GitHub 提 PR 到 main，写三件事：修改目的、验证结果、是否需要上线。通过 `pr-fast` 后合并。没有新增“必须找吴律逐项批准”或强制同事审批人数；按已有任务授权推进。

报错就按具体错误修复。业务原有的失败看 `docs/HANDOVER_STATUS.md`，不能靠删测试或跳过断言变绿。文档/工具改动会按范围检查，不要求顺便修复整套业务。

## 要上线时

本次任务确定一位发布人，在现有获授权的 183 连接上执行。记录提交 SHA、目标目录/服务、旧版本和恢复办法；相关同事知道操作窗口，避免同时覆盖。发布后核本机 Tools、183 入口、主站 `/tools` 和此次具体功能，记录结果。规则细节见 `docs/ops/SERVER183-COLLABORATION.md`。

仓库权限不等于 SSH 权限，不共享吴律的登录或连接密钥。其他 183 项目按各自现有仓库和负责人流程执行；Tools 任务不顺带改动 RPG/FS 服务。

交付时用这一行：`任务 / 负责人 / PR / commit / 本地检查 / CI / 是否已合并 / 是否已上线 / 真实入口结果 / 剩余问题`。纯文档或协作工具任务把上线写“无需上线”即可。
